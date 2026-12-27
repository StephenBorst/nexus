// Orderly's stock, index, metal and FX perps right now: how wide the book is, what $100 and $500 cost, and how far the book sits from the
// mark, whether enough trades in a day for an agent to enter, and how many dollars rest near the middle. A live agent measures each fill against the mark, and 3 of its last 5 fills SLIP_HIGH_BPS (0.3%) or more worse pause it
// (app/lib/slippagePause.mjs, #1067). Where the book itself sits that far off, ordinary fills would do it.
//
//   node tools/rwa-book-audit.mjs            every market somebody quotes
//   node tools/rwa-book-audit.mjs XAU NVDA   only these
// Monday 2026-12-28: run it at 06:30 UTC (Asia and Europe) and 17:00 UTC (US cash hours), and compare the four summary lines.
//
// Read only: Orderly's public pages and public WebSocket, no key, no account, nothing saved. Takes about 2 seconds. Needs Node 22+.
// Cloud sessions put NODE_USE_ENV_PROXY=1 in front. The sums are the deployed ones: book walk, slippage, pause limits, entry checks.
import { pathToFileURL } from "node:url";
import { compactBook, crossBps, KEEP_USD } from "../app/lib/orderBook.mjs";
import { slippageBps } from "../app/lib/slippage.mjs";
import { SLIP_FILL_BPS, SLIP_HIGH_BPS } from "../app/lib/slippagePause.mjs";
import { MAX_COST_BPS, MIN_DAY_USD, marketRefusal } from "../workers/nexus-agent-exec/entryQuality.mjs";
import { WS_URL } from "../workers/nexus-carry-engine/carryQuotes.mjs";

const API = "https://api-evm.orderly.org";
const TIMEOUT_MS = 10_000;
export const SIZES = [100, 500];

/** "PERP_XAU_USDC" → "XAU", "PERP_SPY_USDC_mythos" → "SPY (mythos)": the same name can be listed twice. */
export function nameOf(symbol) {
  const [, coin, venue] = /^PERP_(.+?)_USDC(?:_(.+))?$/.exec(symbol) ?? [null, symbol];
  return venue ? `${coin} (${venue})` : coin;
}

/**
 * One market. `book` = compactBook's, null = nobody quoting on one side, undefined = not read. A number that can't be worked out is null.
 * bid / mid / ask = bps from the mark. deep = the dollars resting within MAX_COST_BPS of the middle on the thinner side, more: at least that
 * many (the read stops at KEEP_USD a side). floor = traded enough in 24h for an agent (null = unread). gap = the middle alone is over the cap.
 * cost[usd].buy / .sell = { bps from the middle, thin: the book ran out, so it is a minimum }.
 * trips = the sides whose fill would count against an agent, and from what size (0 = already at the best price). null = mark unread.
 */
export function auditOf({ symbol, hours, row, book }) {
  const mark = Number(row?.mark_price) > 0 ? Number(row.mark_price) : null;
  const day = row?.["24h_amount"] == null ? null : Number(row["24h_amount"]);
  const base = { symbol, name: nameOf(symbol), open: hours?.status == null ? null : /^open/i.test(hours.status), next: Number(hours?.next_open) || null, day, mark };
  if (!book) return { ...base, state: book === null ? "empty" : "unread" };
  const bid = book.b[0][0], ask = book.a[0][0], mid = (bid + ask) / 2;
  const off = (price) => (mark ? slippageBps("BUY", mark, price) : null);
  const cost = Object.fromEntries(SIZES.map((usd) => [usd, { buy: crossBps(book, true, usd), sell: crossBps(book, false, usd) }]));
  const firstBad = (side) => {
    const buy = side === "BUY";
    const fills = [[0, buy ? ask : bid], ...SIZES.map((usd) => [usd, mid * (1 + ((buy ? 1 : -1) * cost[usd][buy ? "buy" : "sell"].bps) / 1e4)])];
    return fills.map(([usd, price]) => ({ side, usd, bps: slippageBps(side, mark, price) })).find((x) => x.bps >= SLIP_HIGH_BPS);
  };
  const trips = mark ? ["BUY", "SELL"].map(firstBad).filter(Boolean) : null;
  const no = marketRefusal({ coin: base.name, mark, notional: SIZES.at(-1), row, book });
  const near = (levels) => { const usd = levels.reduce((n, [p, q]) => n + (Math.abs(p / mid - 1) * 1e4 <= MAX_COST_BPS + 1e-6 ? p * q : 0), 0); return { usd, more: usd >= KEEP_USD }; };
  const deep = [near(book.b), near(book.a)].sort((x, y) => x.usd - y.usd)[0];
  const gap = mark ? Math.abs(off(mid)) >= SLIP_HIGH_BPS : null, floor = Number.isFinite(day ?? NaN) ? day >= MIN_DAY_USD : null;
  return { ...base, state: "book", deep, gap, floor, spread: Math.round(((ask - bid) / mid) * 1e5) / 10, bid: off(bid), mid: off(mid), ask: off(ask), cost, trips, entry: no ? no.by : "ok" };
}

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const signed = (x) => (x == null ? "?" : `${x > 0 ? "+" : ""}${x.toFixed(1)}`);
const costs = (c) => [c.buy, c.sell].map((x) => `${x.thin ? ">" : ""}${x.bps.toFixed(1)}`).join(" / ");
const dollars = (v) => (v == null || !Number.isFinite(v) ? "unread" : `$${Math.round(v).toLocaleString("en-US")}`);
const stamp = (ms) => new Date(ms).toISOString().replace("T", " ");
const floorText = (a) => (a.floor === null ? "unread" : a.floor ? "ok" : "under");
const hoursText = (a) => {
  if (a.open == null) return "unread";
  return a.open ? "open" : `shut to ${a.next ? stamp(a.next).slice(5, 16) : "?"}`;
};
const tripText = (a) => {
  if (!a.trips) return "mark unread";
  const said = a.trips.map((t) => `${t.side.toLowerCase()}${t.usd ? ` from $${t.usd}` : ""}${t.bps >= SLIP_FILL_BPS ? " (1 fill)" : ""}`);
  return said.length ? `YES ${said.join(", ")}` : "";
};
const HEAD = ["Market", "Hours (UTC)", "24h volume", "Floor", "Spread", "Depth", "$100 buy / sell", "$500 buy / sell", "Bid", "Mid", "Ask", "Trips the pause?", "Agent entry"];
const LEFT = [0, 1, 3, 11, 12]; // the columns of words

/** The whole printout, one string. `at` = when the marks were read, `gapMs` after the books. */
export function report(audits, { at, gapMs = 0, gone = 0 }) {
  const names = (list) => list.map((a) => a.name).join(", ");
  const rows = audits.filter((a) => a.state === "book").sort((x, y) => (y.day ?? -1) - (x.day ?? -1));
  const table = [HEAD, ...rows.map((a) => [a.name, hoursText(a), dollars(a.day), floorText(a), a.spread.toFixed(1), `${a.deep.more ? ">" : ""}${dollars(a.deep.usd)}`, costs(a.cost[100]), costs(a.cost[500]), signed(a.bid), signed(a.mid), signed(a.ask), tripText(a), a.entry])];
  const wide = HEAD.map((_, i) => Math.max(...table.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (LEFT.includes(i) ? c.padEnd(wide[i]) : c.padStart(wide[i]))).join("  ").trimEnd();
  const off = rows.filter((a) => a.trips?.length), canEnter = rows.filter((a) => a.entry === "ok"), both = off.filter((a) => a.entry === "ok");
  const over = rows.filter((a) => a.floor), far = rows.filter((a) => a.gap);
  const empty = audits.filter((a) => a.state === "empty"), unread = audits.filter((a) => a.state === "unread"), noMark = rows.filter((a) => !a.trips);
  const out = [
    `Orderly RWA books · ${stamp(at).slice(0, 19)} UTC · ${audits.length} markets, ${audits.filter((a) => a.open).length} in trading hours · marks read ${(gapMs / 1000).toFixed(1)}s after the books`,
    "", line(HEAD), wide.map((w) => "-".repeat(w)).join("  "), ...table.slice(1).map(line), "",
    `Traded $${MIN_DAY_USD.toLocaleString("en-US")}+ in 24h, the least an agent enters on: ${over.length} of ${rows.length}${over.length ? `: ${names(over)}` : ""}`,
    `Middle of the book ${SLIP_HIGH_BPS}+ bps from the mark, the pause's own line: ${far.length ? names(far) : "none"}`,
    `Trips the pause (a fill ${SLIP_HIGH_BPS}+ bps worse than the mark, up to $${SIZES.at(-1)}): ${off.length} of ${rows.length}${off.length ? `: ${names(off)}` : ""}`,
    `An agent could enter now with $${SIZES.at(-1)}: ${canEnter.length}${canEnter.length ? `: ${names(canEnter)}` : ""}`,
    `Both, so the pause would misfire: ${both.length ? names(both) : "none"}`,
  ];
  if (gone) out.push(`Left out: ${gone} on Orderly's trading-hours list that it no longer lists for trading.`);
  if (empty.length) out.push(`Nobody quoting on one side or both: ${empty.length}: ${names(empty)}`);
  if (unread.length) out.push(`BOOK NOT READ, run it again: ${unread.length}: ${names(unread)}`);
  if (noMark.length) out.push(`MARK NOT READ, so not checked: ${names(noMark)}`);
  out.push(
    "", "All in bps (100 = 1%). Spread and $ costs are against the middle of the book; > before a cost = the book ran out. Bid, Mid, Ask are against the mark.",
    `YES = that side, at the best price or from the size shown. (1 fill) = ${SLIP_FILL_BPS}+ bps, where one fill pauses it.`,
    `Floor = $${MIN_DAY_USD.toLocaleString("en-US")} traded in 24h. Depth = dollars resting within ${MAX_COST_BPS} bps of the middle, on the thinner side (> = at least that much).`,
    "Hours = when the stock, index or metal itself trades, from Orderly's list. The books are read live either way.",
    `Agent entry = the live entry check at $${SIZES.at(-1)}: ok, or what stops it.`,
  );
  return out.join("\n");
}

// ── Reading ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function rowsOf(path) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(API + path, { signal: AbortSignal.timeout(TIMEOUT_MS) }), j = await r.json();
      if (!r.ok || j?.success !== true || !Array.isArray(j.data?.rows)) throw new Error(`HTTP ${r.status}`);
      return j.data.rows;
    } catch (e) {
      if (i >= 3) throw new Error(`${path}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 500 * i));
    }
  }
}

/** Every book on one public socket → Map. Missing = refused, no answer in time, or a crossed book; null = answered, and one side has nobody on it. */
export function readBooks(symbols, { open = () => new WebSocket(WS_URL), timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((done) => {
    const out = new Map(), waiting = new Set(symbols), ws = open();
    let timer = null;
    const end = () => {
      clearTimeout(timer);
      try { ws.close(); } catch { /* already gone */ }
      done(out);
    };
    timer = setTimeout(end, timeoutMs);
    ws.onclose = end;
    ws.onerror = end;
    ws.onopen = () => {
      for (const symbol of symbols) ws.send(JSON.stringify({ id: `${symbol}@orderbook`, event: "request", params: { type: "orderbook", symbol } }));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m?.event === "ping") { ws.send(JSON.stringify({ event: "pong", ts: Date.now() })); return; }
      const d = m?.event === "request" ? m.data : null, symbol = m?.success === false ? String(m.id).split("@")[0] : d?.symbol;
      if (!waiting.delete(symbol)) return;
      const book = compactBook(d);
      if (book || (Array.isArray(d?.bids) && Array.isArray(d.asks) && !(d.bids.length && d.asks.length))) out.set(symbol, book);
      if (!waiting.size) end();
    };
  });
}

async function main(only) {
  const want = only.map((x) => x.toUpperCase());
  const [hours, now] = await Promise.all([rowsOf("/v1/public/rwa/info"), rowsOf("/v1/public/futures")]), trading = new Set(now.map((r) => r.symbol));
  const asked = hours.filter((h) => !want.length || want.includes(nameOf(h.symbol).split(" ")[0].toUpperCase())), listed = asked.filter((h) => trading.has(h.symbol));
  if (!listed.length) throw new Error("no RWA market by that name trades on Orderly");
  const books = await readBooks(listed.map((h) => h.symbol)), read = Date.now();
  const market = new Map((await rowsOf("/v1/public/futures")).map((r) => [r.symbol, r])), at = Date.now();
  console.log(report(listed.map((h) => auditOf({ symbol: h.symbol, hours: h, row: market.get(h.symbol), book: books.get(h.symbol) })), { at, gapMs: at - read, gone: asked.length - listed.length }));
  if (!books.size) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(`RWA books not read: ${e.message}`); process.exitCode = 1; });
}
