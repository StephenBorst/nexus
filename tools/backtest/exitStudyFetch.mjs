// Downloads what the exit study replays (docs/research/exit-benchmarks-2026-12-27.md): public reads only, nothing is sent anywhere.
//   node tools/backtest/exitStudyFetch.mjs <dir> series             our recorded hourly series (og.nexustradinglabs.com)
//   node tools/backtest/exitStudyFetch.mjs <dir> minutes 2026-10-15 [to]  OKX 1-minute bars of the same coins (www.okx.com), one file a coin
//   node tools/backtest/exitStudyFetch.mjs <dir> papers             every strategy's real paper trades, to check the replay against
//   node tools/backtest/exitStudyFetch.mjs <dir> books [times] [gapSec]   Orderly's order books now (public WebSocket), for the slippage assumption
// Cloud sessions need NODE_USE_ENV_PROXY=1. A failed read throws: a hole is never written as if it were data.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RECORDED_COINS, HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { BASKET_COINS } from "../../workers/nexus-lab-api/relativeReversal.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { compactBook, crossBps } from "../../app/lib/orderBook.mjs";

const OG = "https://og.nexustradinglabs.com", OKX = "https://www.okx.com/api/v5/market/history-candles";
export const COINS = Object.freeze([...new Set([...BASKET_COINS, ...RECORDED_COINS, ...HOLDOUT_COINS])]);
const [dir, what, a1, a2] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(url, tries = 5) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (r.ok) return await r.json();
      if (r.status === 404) return null;
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await sleep(800 * i);
    }
  }
}

async function series() {
  const jobs = COINS.flatMap((c) => [
    [`oi_${c}`, `/agent/oi-history/PERP_${c}_USDC`, "points"], [`c_${c}`, `/agent/candle-history/PERP_${c}_USDC`, "candles"],
    [`b_${c}`, `/agent/basis-history/${c}`, "points"], [`okxoi_${c}`, `/intel/okx-oi/${c}`, "rows"],
    ...["cvd", "sm", "liq", "spotcvd"].map((s) => [`${s}_${c}`, `/agent/flow-history/${s}/${c}`, "points"]),
  ]);
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(jobs.slice(i, i + 4).map(async ([name, path, key]) => {
      const b = await json(OG + path);
      writeFileSync(join(dir, `${name}.json`), JSON.stringify(Array.isArray(b?.[key]) ? b[key] : []));
    }));
  }
  console.log(`${jobs.length} series saved`);
}

async function papers() {
  const out = [];
  for (const { axis } of REGISTERED_READS) for (const t of (await json(`${OG}/signals/paper-run/${axis}`))?.trades || []) out.push({ axis, ...t, tape: undefined });
  writeFileSync(join(dir, "papers.json"), JSON.stringify(out));
  console.log(`${out.length} paper trades`);
}

// One coin = a flat Float64Array file: t (ms), open, high, low, close per minute, oldest first.
async function minutes() {
  const from = Date.parse(`${a1}T00:00:00Z`), to = a2 ? Date.parse(a2) : Math.floor(Date.now() / 60_000) * 60_000;
  const lanes = [...COINS];
  let next = 0;
  const slot = async () => { const at = Math.max(Date.now(), next); next = at + 115; await sleep(at - Date.now()); }; // OKX: 20 requests / 2 s
  const one = async (coin) => {
    const file = join(dir, `m1_${coin}.bin`);
    if (existsSync(file)) return;
    const rows = [];
    for (let end = to; end > from; end -= 300 * 60_000) {
      let b;
      for (let i = 1; ; i++) {
        await slot();
        b = await json(`${OKX}?instId=${coin}-USDT-SWAP&bar=1m&after=${end}&limit=300`);
        if (b?.code === "0") break;
        if (i >= 6) throw new Error(`${coin}: OKX says ${b?.code} ${b?.msg}`);
        await sleep(2000 * i);
      }
      for (const r of b.data) { const t = Number(r[0]); if (t >= from && t < end) rows.push([t, +r[1], +r[2], +r[3], +r[4]]); }
    }
    rows.sort((x, y) => x[0] - y[0]);
    writeFileSync(file, Buffer.from(Float64Array.from(rows.flat()).buffer));
    console.log(coin, rows.length, "minutes, expected", (to - from) / 60_000);
  };
  await Promise.all(Array.from({ length: 6 }, async () => { while (lanes.length) await one(lanes.shift()); }));
}

async function books() {
  const file = join(dir, "books.json"), all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  for (let k = 0; k < Number(a1 || 1); k++) {
    if (k) await sleep(Number(a2 || 60) * 1000);
    await new Promise((done, fail) => {
      const ws = new WebSocket("wss://ws-evm.orderly.org/ws/stream/OqdphuyCtYWxwzhxyLLjOWNdFP7sQt8RPWzmb5xY");
      const row = { at: Date.now(), bps: {} };
      const end = () => { clearTimeout(timer); try { ws.close(); } catch { /* closed already */ } all.push(row); done(); };
      const timer = setTimeout(end, 15_000);
      ws.onerror = (e) => { clearTimeout(timer); fail(new Error(e.message || "socket")); };
      ws.onopen = () => COINS.forEach((c) => ws.send(JSON.stringify({ id: c, event: "request", params: { type: "orderbook", symbol: `PERP_${c}_USDC` } })));
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (d.event === "ping") return ws.send(JSON.stringify({ event: "pong", ts: Date.now() }));
        const book = compactBook(d.data);
        if (d.id && book) row.bps[d.id] = [2000, 5000, 10000].map((usd) => (crossBps(book, true, usd).bps + crossBps(book, false, usd).bps) / 2);
        if (Object.keys(row.bps).length === COINS.length) end();
      };
    });
    writeFileSync(file, JSON.stringify(all));
    console.log(new Date(all.at(-1).at).toISOString(), Object.keys(all.at(-1).bps).length, "books", JSON.stringify(all.at(-1).bps));
  }
}

if (process.argv[1]?.endsWith("exitStudyFetch.mjs")) {
  const run = { series, minutes, papers, books }[what];
  if (!dir || !run || (what === "minutes" && !a1)) { console.error("usage: exitStudyFetch.mjs <dir> series|minutes <from-day>|papers|books [times] [gapSec]"); process.exit(1); }
  mkdirSync(dir, { recursive: true });
  await run();
}
