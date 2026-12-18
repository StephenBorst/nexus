// COUNT-ONLY power check for the explorer reads (docs/research/read-pipeline.md: "Event counts may be
// looked at before registering. Outcomes may not."). For each read it counts how often the rule
// would have fired over the last N days, per coin, and how many of those land on an hour the
// scoreboard can grade (an oi:hist price at that hour — the grader's price spine). It never reads a
// price AFTER an event and never computes a return, a hit rate or an R.
//
// Usage: node tools/explorers/powerCheck.mjs <dir> [days=60] [--batch=b|--batch=4|--batch=5]
//   --batch=b counts the UNREGISTERED batch-2 drafts (explorerDraftsB.mjs) instead of the registered reads.
//   --batch=4 counts the UNREGISTERED batch-4 drafts (explorerDrafts4.mjs).
//   --batch=5 counts the UNREGISTERED batch-5 drafts (explorerDrafts5.mjs, the Bankr scanners).
//   --batch=6 counts the UNREGISTERED batch-6 drafts (explorerDrafts6.mjs); they also get ctx.ethCandles (eth_lead_lag).
//   --batch=7 counts the UNREGISTERED batch-7 drafts (explorerDrafts7.mjs). They also read sm_<COIN>.json and
//             spotcvd_<COIN>.json ({points}) from /agent/flow-history/sm|spotcvd/<COIN> when present, and print each
//             generator's time per pass (the scoreboard's CPU rule).
//   --batch=10 counts the UNREGISTERED batch-10 drafts (explorerDrafts10.mjs; empty since relative_reversal registered
//             2026-12-18) and prints each generator's time per pass. Every ctx but batch 6's carries ctx.basket24, the
//             11 main-card coins' median 24h move (relativeReversal.mjs basketContext: built from the main-card sets only,
//             so a holdout coin is measured against it and never joins it).
//   <dir> holds oi_<COIN>.json ({points}) and c_<COIN>.json ({candles}) from the public routes
//   /agent/oi-history/PERP_<COIN>_USDC and /agent/candle-history/PERP_<COIN>_USDC, and optionally
//   b_<COIN>.json ({points}) from /agent/basis-history/<COIN> (read only by funding_basis_split).
//   Every generator gets the scoreboard's ctx.btcCandles (BTC's hour → candle map).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { EXPLORER_GENS } from "../../workers/nexus-lab-api/explorerReads.mjs";
import { DRAFT_GENS_B } from "../../workers/nexus-lab-api/explorerDraftsB.mjs";
import { DRAFT_GENS_4 } from "../../workers/nexus-lab-api/explorerDrafts4.mjs";
import { DRAFT_GENS_5 } from "../../workers/nexus-lab-api/explorerDrafts5.mjs";
import { DRAFT_GENS_6 } from "../../workers/nexus-lab-api/explorerDrafts6.mjs";
import { DRAFT_GENS_7 } from "../../workers/nexus-lab-api/explorerDrafts7.mjs";
import { DRAFT_GENS_10 } from "../../workers/nexus-lab-api/explorerDrafts10.mjs";
import { basketContext } from "../../workers/nexus-lab-api/relativeReversal.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { RECORDED_COINS, HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";

const MAIN = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "SUI", "WLD"];
// The reads to count. A new explorer is counted here BEFORE it is registered (add its generator
// to a list like this one; never to the scoreboard's AXES until its registration is signed).
const READS = { ...EXPLORER_GENS };

// BTC's hour → candle map, keyed like axisbt's candlesByHour (the ctx every generator gets there).
const candlesOf = (sets, coin) => {
  const m = new Map();
  for (const c of (sets || []).find((s) => s.coin === coin)?.candleHist || []) if (c && Number.isFinite(c.c) && c.c > 0) m.set(hourBucket(c.t), c);
  return m;
};
export function btcCtx(sets) {
  return { btcCandles: candlesOf(sets, "BTC") };
}
// Batch 6's eth_lead_lag reads ETH's tape too (count only; the scoreboard passes BTC's alone today).
export const ethCtx = (sets) => ({ ...btcCtx(sets), ethCandles: candlesOf(sets, "ETH") });

export function powerCheck(sets, { days = 60, now = Date.now(), reads = READS, ctx = btcCtx(sets) } = {}) {
  const from = now - days * 86400000;
  const out = {};
  for (const [name, gen] of Object.entries(reads)) {
    const per = {};
    for (const cs of sets) {
      const oiHours = new Set((cs.oiHist || []).map((p) => hourBucket(p.t)));
      const evs = (gen(cs, null, ctx) || []).filter((e) => e.t >= from && e.t <= now);
      // the span this coin's inputs actually cover inside the window, in days (for a per-coin-day rate)
      const ts = [...(cs.candleHist || []), ...(cs.oiHist || [])].map((x) => Number(x.t)).filter((t) => t >= from && t <= now);
      per[cs.coin] = {
        events: evs.length,
        gradeable: evs.filter((e) => oiHours.has(hourBucket(e.t))).length,
        longs: evs.filter((e) => e.side === "LONG").length,
      };
      if (ts.length) per[cs.coin].coveredDays = Math.round((Math.max(...ts) - Math.min(...ts)) / 864e5);
    }
    out[name] = per;
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const batchB = process.argv.includes("--batch=b");
  const batch4 = process.argv.includes("--batch=4");
  const batch5 = process.argv.includes("--batch=5");
  const batch6 = process.argv.includes("--batch=6");
  const batch7 = process.argv.includes("--batch=7");
  const batch10 = process.argv.includes("--batch=10");
  const dir = args[0];
  const days = Number(args[1] || 60);
  const load = (f, k) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8"))[k] || [] : []);
  const coins = [...new Set([...MAIN, ...RECORDED_COINS, ...HOLDOUT_COINS])];
  const sets = coins.map((coin) => ({ coin, oiHist: load(`oi_${coin}.json`, "points"), candleHist: load(`c_${coin}.json`, "candles"), basisHist: load(`b_${coin}.json`, "points"),
    smHist: load(`sm_${coin}.json`, "points"), spotCvdHist: load(`spotcvd_${coin}.json`, "points") }));
  const now = Math.max(...sets.flatMap((s) => s.candleHist.map((c) => Number(c.t) + 3600000)));
  const reads = batch10 ? DRAFT_GENS_10 : batch7 ? DRAFT_GENS_7 : batch6 ? DRAFT_GENS_6 : batch5 ? DRAFT_GENS_5 : batch4 ? DRAFT_GENS_4 : batchB ? DRAFT_GENS_B : READS;
  // the 11-coin basket rides in every ctx but batch 6's (relative_reversal is registered, 2026-12-18; basketContext reads
  // the main-card sets only, so the holdout coins in `sets` never join it)
  const ctx = batch6 ? ethCtx(sets) : { ...btcCtx(sets), ...basketContext(sets) };
  const res = powerCheck(sets, { days, now, reads, ctx });
  const ms = {};
  if (batch7 || batch10) for (const [name, gen] of Object.entries(reads)) { const t0 = performance.now(); for (const cs of sets) gen(cs, null, ctx); ms[name] = Math.round(performance.now() - t0); }
  const group = (names) => names.filter((c) => !HOLDOUT_COINS.includes(c)); // SUI is holdout-only now
  for (const [name, per] of Object.entries(res)) {
    const sum = (cs, k) => cs.reduce((s, c) => s + (per[c]?.[k] || 0), 0);
    const main = group(MAIN), hold = [...HOLDOUT_COINS];
    const rateMain = main.length ? sum(main, "events") / main.length : 0; // per coin over the window
    console.log(`\n${name}${ms[name] != null ? ` · ${ms[name]} ms a pass over ${sets.length} coins` : ""}`);
    console.log(`  main ${main.length} · fired ${sum(main, "events")} (longs ${sum(main, "longs")}) · gradeable today ${sum(main, "gradeable")} · avg ${rateMain.toFixed(1)}/coin/${days}d`);
    console.log(`  holdout ${hold.length} · fired ${sum(hold, "events")} over recorded history (holdout counts only from registration)`);
    console.log(`  per coin: ${main.map((c) => `${c} ${per[c].events}/${per[c].gradeable}`).join(" · ")}`);
  }
}
