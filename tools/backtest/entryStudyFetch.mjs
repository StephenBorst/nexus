// Downloads what the entry-filter study needs on top of exitStudyFetch.mjs (docs/research/entry-filters-2026-12-27.md): public reads of
// Orderly only. Every listed market's hourly bars and settled funding, so the Market Tape label can be rebuilt for any past hour.
//   node tools/backtest/entryStudyFetch.mjs <dir> tape 2026-10-15      one file, tape.json
//   node tools/backtest/entryStudyFetch.mjs <dir> live                 one more live reading of the label, to check the rebuilt one against
// Cloud sessions need NODE_USE_ENV_PROXY=1. A failed read throws: a hole is never written as if it were data.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { computeRegime } from "../../workers/nexus-agent-brain/logic.mjs";

const API = "https://api-evm.orderly.org";
const [dir, what, day] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let next = 0;
async function get(path) {
  for (let i = 1; ; i++) {
    const at = Math.max(Date.now(), next); next = at + 250; await sleep(at - Date.now()); // Orderly: 10 requests a second an address
    try {
      const r = await fetch(API + path, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i >= 6) throw new Error(`${path}: ${e.message}`); await sleep(1500 * i); }
  }
}

async function tape() {
  const from = Date.parse(`${day}T00:00:00Z`), to = Math.floor(Date.now() / 3_600_000) * 3_600_000, out = {};
  const listed = (await get("/v1/public/futures")).data.rows.map((r) => r.symbol);
  const lanes = [...new Set([...listed, "PERP_WLD_USDC"])]; // WLD left Orderly on 2026-12-23, after the last trade studied
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (lanes.length) {
      const symbol = lanes.shift(), b = await get(`/tv/history?symbol=${symbol}&resolution=60&from=${from / 1000}&to=${to / 1000}`);
      if (b.s !== "ok") { console.log(symbol, "no bars:", b.s); continue; }
      const funding = [];
      for (let page = 1; ; page++) {
        const f = (await get(`/v1/public/funding_rate_history?symbol=${symbol}&start_t=${from - 86_400_000}&end_t=${to}&page=${page}&size=500`)).data;
        for (const r of f.rows) funding.push([Number(r.funding_rate_timestamp), Number(r.funding_rate)]);
        if (page * 500 >= f.meta.total) break;
      }
      out[symbol] = { t: b.t.map((t) => t * 1000), o: b.o, h: b.h, l: b.l, c: b.c, a: b.a, funding: funding.sort((x, y) => x[0] - y[0]) };
    }
  }));
  writeFileSync(join(dir, "tape.json"), JSON.stringify(out));
  console.log(Object.keys(out).length, "markets, bars", Math.min(...Object.values(out).map((m) => m.t.length)), "to", Math.max(...Object.values(out).map((m) => m.t.length)));
}

async function live() {
  const file = join(dir, "tapeLive.json"), all = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const rows = (await get("/v1/public/futures")).data.rows;
  all.push({ at: Date.now(), ...computeRegime(rows), rows: rows.map((r) => [r.symbol, r["24h_open"], r["24h_close"], r.last_funding_rate, r["24h_amount"]]) });
  writeFileSync(file, JSON.stringify(all));
  console.log(new Date(all.at(-1).at).toISOString(), all.at(-1).label, all.at(-1).score);
}

if (process.argv[1]?.endsWith("entryStudyFetch.mjs")) {
  const run = { tape, live }[what];
  if (!dir || !run || (what === "tape" && !day)) { console.error("usage: entryStudyFetch.mjs <dir> tape <from-day> | live"); process.exit(1); }
  mkdirSync(dir, { recursive: true });
  await run();
}
