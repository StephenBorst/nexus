// Read-only order-book cost logger. Public data only: no keys, no orders.
// Needs Node 22+. Run:  node tools/book-logger/book-logger.mjs          (one round every 5 minutes)
//                       node tools/book-logger/book-logger.mjs --once   (one round, then stop)
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const WS_URL = "wss://ws-evm.orderly.org/ws/stream/OqdphuyCtYWxwzhxyLLjOWNdFP7sQt8RPWzmb5xY";
const INFO_URL = "https://api-evm.orderly.org/v1/public/rwa/info";
const SIZES = [1000, 5000, 10000];
const EVERY_MS = 5 * 60_000;
const LOG_DIR = process.env.BOOK_LOG_DIR || "book-logs";

// barBps = most the book may cost at 10% of a normal stop, after 5 bps fees.
export const MARKETS = [
  { symbol: "PERP_NAS100_USDC", barBps: 7.6 },
  { symbol: "PERP_SPX500_USDC", barBps: 4.3 },
  { symbol: "PERP_NVDA_USDC", barBps: 24.4 },
  { symbol: "PERP_TSLA_USDC", barBps: 12.5 },
  { symbol: "PERP_GOOGL_USDC", barBps: 9.9 },
  { symbol: "PERP_XAU_USDC", barBps: 4.9, maxSizeUsd: 5000, note: "Max size $5K: $10K was within 1 bps of the bar" },
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

function newYorkClock(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { day: p.weekday, mins: Number(p.hour) * 60 + Number(p.minute) };
}

// weekend  = Fri 17:00 to Sun 18:00 New York time (when index futures are shut)
// us_hours = US stock session open; overnight = everything else on weekdays.
// stockOpen comes from the exchange, so holidays and early closes are handled.
// If it is unknown (null), fall back to 9:30-16:00 New York time.
export function sessionTag(date, stockOpen = null) {
  const { day, mins } = newYorkClock(date);
  if (day === "Sat" || (day === "Fri" && mins >= 1020) || (day === "Sun" && mins < 1080)) return "weekend";
  const open = stockOpen ?? (day !== "Sun" && mins >= 570 && mins < 960);
  return open ? "us_hours" : "overnight";
}

function fillPrice(levels, usd) {
  let left = usd, qty = 0;
  for (const [price, size] of levels) {
    const take = Math.min(left, price * size);
    qty += take / price; left -= take;
    if (left <= 1e-9) return usd / qty;
  }
  return null; // book too thin
}

// In-and-out cost in bps of mid, before fees. null = too thin for that size.
export function bookCosts(data) {
  const side = (levels, dir) => (levels ?? []).map(l => l.map(Number)).sort((a, b) => dir * (a[0] - b[0]));
  const bids = side(data.bids, -1), asks = side(data.asks, 1);
  if (!bids.length || !asks.length) throw new Error("empty book");
  if (bids[0][0] >= asks[0][0]) throw new Error("crossed book");
  const mid = (bids[0][0] + asks[0][0]) / 2, costBps = {};
  for (const usd of SIZES) {
    const buy = fillPrice(asks, usd), sell = fillPrice(bids, usd);
    costBps[usd] = buy === null || sell === null ? null : Number(((buy - sell) / mid * 1e4).toFixed(2));
  }
  return { mid, costBps };
}

let ws, seq = 0;
const waiting = new Map();
function connect() {
  return new Promise((ok, no) => {
    const s = new WebSocket(WS_URL);
    const t = setTimeout(() => { s.close(); no(new Error("connect timeout")); }, 15000);
    s.onopen = () => { clearTimeout(t); ws = s; ok(); };
    s.onerror = () => { clearTimeout(t); no(new Error("connection error")); };
    s.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.event === "ping") return s.send('{"event":"pong"}');
      waiting.get(m.id)?.(m);
    };
  });
}
async function readBook(symbol) {
  if (ws?.readyState !== 1) await connect();
  const id = "r" + ++seq;
  return new Promise((ok, no) => {
    const t = setTimeout(() => { waiting.delete(id); ws.close(); no(new Error("book timeout")); }, 10000);
    waiting.set(id, m => {
      clearTimeout(t); waiting.delete(id);
      m.success && m.data?.symbol === symbol ? ok(m.data) : no(new Error("bad book reply"));
    });
    ws.send(JSON.stringify({ id, event: "request", params: { type: "orderbook", symbol } }));
  });
}

async function marketStatus() {
  const r = await fetch(INFO_URL, { signal: AbortSignal.timeout(15000) });
  const rows = (await r.json())?.data?.rows;
  if (!r.ok || !rows?.length) throw new Error("bad market status reply");
  return new Map(rows.map(x => [x.symbol, x.status === "open"]));
}

async function round() {
  let status = null;
  try { status = await marketStatus(); } catch (e) { console.error("market status failed, using the clock:", e.message); }
  const stockOpen = status?.get("PERP_NVDA_USDC") ?? null;
  let good = 0;
  for (const m of MARKETS) {
    const now = new Date();
    const entry = {
      ts: now.toISOString(), symbol: m.symbol,
      session: sessionTag(now, stockOpen), session_source: stockOpen === null ? "clock" : "exchange",
      market_open: status?.get(m.symbol) ?? null,
      bar_bps: m.barBps, max_size_usd: m.maxSizeUsd ?? null, note: m.note ?? null,
    };
    try {
      const { mid, costBps } = bookCosts(await readBook(m.symbol));
      Object.assign(entry, { ok: true, mid, cost_bps: costBps }); good++;
    } catch (e) { Object.assign(entry, { ok: false, error: e.message }); }
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(join(LOG_DIR, entry.ts.slice(0, 10) + ".jsonl"), JSON.stringify(entry) + "\n");
    await sleep(200);
  }
  console.log(new Date().toISOString(), `${good}/${MARKETS.length} books read`);
  return good;
}

async function main() {
  if (process.argv.includes("--once")) process.exit(await round() === MARKETS.length ? 0 : 1);
  for (;;) {
    const start = Date.now();
    await round();
    await sleep(Math.max(0, EVERY_MS - (Date.now() - start)));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
