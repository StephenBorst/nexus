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
//   --batch=11 counts the UNREGISTERED batch-11 drafts (explorerDrafts11.mjs: the two skipped ones since
//             basis_relative_fade registered, 2026-12-19) and prints each generator's time per pass. Their ctx adds `b11`
//             (batch11Context: the group's median 24h OI change and 72h move, main-card sets only). Every ctx but batch 6's
//             also carries ctx.basisGroup (basisRelativeFade.mjs, the nine basis coins' median basis) for the registered read.
//   --batch=12 counts range_z_fade alone (registered 2026-12-22, rangeZFade.mjs) and prints its time per pass. With
//             --overlap it prints the page's kill rule, due once more at its first 50 main-card events since 2026-12-23.
//   --batch=15 counts oi_flush_snap alone (2026-12-23, oiFlushSnap.mjs); its cost hurdle is on its own 0.75R exit.
//   --batch=14 counts xs_regime_momo alone (2026-12-23, xsRegimeMomo.mjs). Every ctx but batch 6's carries ctx.xs, the main
//             card's strength ranking, for it. With --overlap: every registered read, not only the closest eight.
//             (spot_absorb and liquidation_flush_absorb also need cvd_ / liq_<COIN>.json from /agent/flow-history/cvd|liq/<COIN>,
//             or they never fire and read 0%.)
//   Batch 13 (oi_coil_break_okx) is registered since 2026-12-22, so the default run counts it. It also needs
//             okxoi_<COIN>.json ({rows}) from /intel/okx-oi/<COIN> (OKX kept 60 days before our recorder: count over 58).
//   --overlap also prints, for each read counted, how much of it is a registered read's bet already: the share of its
//             main-card events with that read's event on the same coin and side within 24h, beside the chance rate (the
//             read's events moved 3 days either way), each half of the window, and batch 12's kill rule. Event times and sides only.
//   <dir> holds oi_<COIN>.json ({points}) and c_<COIN>.json ({candles}) from the public routes
//   /agent/oi-history/PERP_<COIN>_USDC and /agent/candle-history/PERP_<COIN>_USDC, and optionally
//   b_<COIN>.json ({points}) from /agent/basis-history/<COIN> (read only by funding_basis_split).
//   Every generator gets the scoreboard's ctx.btcCandles (BTC's hour → candle map).
//   --hurdle also prints, per side on the main card, the cost hurdle the pre-registration template asks for
//             (docs/research/prereg-template.md, "Expected after fees, each side"): the median stop distance in bps
//             (the house contract's 1.2× H4 ATR-14, read at each event's own hour from candles that end AT that hour,
//             axisbt's atrPctH4At), fees in R (2.5 bps each side, BADGE_BAR.feeBps) and the break-even win rate on the
//             1.5R contract, (1 + fees in R) ÷ 2.5, time exits ignored. Still count-only: no price after an event is read.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { EXPLORER_GENS } from "../../workers/nexus-lab-api/explorerReads.mjs";
import { DRAFT_GENS_B } from "../../workers/nexus-lab-api/explorerDraftsB.mjs";
import { DRAFT_GENS_4 } from "../../workers/nexus-lab-api/explorerDrafts4.mjs";
import { DRAFT_GENS_5 } from "../../workers/nexus-lab-api/explorerDrafts5.mjs";
import { DRAFT_GENS_6 } from "../../workers/nexus-lab-api/explorerDrafts6.mjs";
import { DRAFT_GENS_7 } from "../../workers/nexus-lab-api/explorerDrafts7.mjs";
import { DRAFT_GENS_10 } from "../../workers/nexus-lab-api/explorerDrafts10.mjs";
import { DRAFT_GENS_11, batch11Context } from "../../workers/nexus-lab-api/explorerDrafts11.mjs";
import { KILL_OVERLAP } from "../../workers/nexus-lab-api/rangeZFade.mjs";
import { basketContext } from "../../workers/nexus-lab-api/relativeReversal.mjs";
import { basisGroupContext } from "../../workers/nexus-lab-api/basisRelativeFade.mjs";
import { xsContext } from "../../workers/nexus-lab-api/xsRegimeMomo.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { RECORDED_COINS, HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { candlesByHour, atrPctH4At } from "../../workers/nexus-lab-api/axisbt.mjs";
import { R_CONTRACT } from "../../app/lib/rContract.mjs";
import { contractOfRead } from "../../app/lib/readExit.mjs";
import { BADGE_BAR } from "../../app/lib/badgeBar.mjs";

// Round-trip taker fees in bps: the judged trades' own 2.5 bps on entry + 2.5 bps on exit.
export const ROUND_TRIP_FEE_BPS = 2 * BADGE_BAR.feeBps;

// The house contract's stop distance in bps at an event's hour (1.2× H4 ATR-14 off candles ending AT that hour), or null.
export function stopBpsAt(cbh, t, contract = R_CONTRACT) {
  const atr = atrPctH4At(cbh, hourBucket(t));
  return Number.isFinite(atr) && atr > 0 ? atr * contract.atrMult * 1e4 : null;
}

// The template's cost hurdle from a list of stop distances (bps): median stop, fees in R, break-even win rate on the
// contract's target (a win pays rMultiple R, a loss 1 R; time exits ignored). null with no usable stop.
export function costHurdle(stops, { feeBps = ROUND_TRIP_FEE_BPS, contract = R_CONTRACT } = {}) {
  const xs = (stops || []).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = xs.length >> 1;
  const medianStopBps = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  const feesR = feeBps / medianStopBps;
  return { n: xs.length, medianStopBps, feesR, breakEvenWin: (1 + feesR) / (1 + contract.rMultiple) };
}

const MAIN = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "SUI", "WLD"];
// The reads to count. A new explorer is counted here BEFORE it is registered (add its generator
// to a list like this one; never to the scoreboard's AXES until its registration is signed).
const READS = { ...EXPLORER_GENS };
// Batch 12 is registered but still counted alone: its page checks the overlap once more at its first 50 new events.
const BATCH_12 = { range_z_fade: EXPLORER_GENS.range_z_fade };
const BATCH_15 = { oi_flush_snap: EXPLORER_GENS.oi_flush_snap }; // on its own exit: the hurdle reads contractOfRead
const BATCH_14 = { xs_regime_momo: EXPLORER_GENS.xs_regime_momo };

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

export function powerCheck(sets, { days = 60, now = Date.now(), reads = READS, ctx = btcCtx(sets), hurdle = false } = {}) {
  const from = now - days * 86400000;
  const out = {};
  const cbhOf = new Map();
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
      if (hurdle) {
        if (!cbhOf.has(cs)) cbhOf.set(cs, candlesByHour(cs.candleHist));
        const cbh = cbhOf.get(cs);
        const stops = { LONG: [], SHORT: [] };
        for (const e of evs) { const b = stopBpsAt(cbh, e.t); if (b != null && stops[e.side]) stops[e.side].push(b); }
        per[cs.coin].stopBps = stops;
      }
    }
    out[name] = per;
  }
  return out;
}

const DAY = 86400000;
/** Share of A's events with an event of B on the same coin and side within 24h; `chance` = the same with B moved ±3 days. */
export function overlapShare(A, B) {
  const at = new Map();
  for (const b of B) { const k = `${b.coin}|${b.side}`; if (!at.has(k)) at.set(k, []); at.get(k).push(b.t); }
  const share = (shift) => (A.length ? A.filter((a) => (at.get(`${a.coin}|${a.side}`) || []).some((t) => Math.abs(t + shift - a.t) <= DAY)).length / A.length : null);
  return { n: A.length, share: share(0), chance: A.length ? (share(3 * DAY) + share(-3 * DAY)) / 2 : null };
}
// The kill rule reads the share as counted, never rounded: past the limit = killed, exactly at it = not.
export const killed = (share, rule = KILL_OVERLAP) => share > rule.over;

// One printed line per side: the numbers the template's "Cost hurdle (count-only)" line asks for.
export function hurdleLine(side, stops, contract = R_CONTRACT) {
  const h = costHurdle(stops, { contract });
  if (!h) return `${side.toLowerCase()}: no event with a readable stop (cost hurdle unread)`;
  return `${side.toLowerCase()}: cost hurdle · median stop ${Math.round(h.medianStopBps)} bps over ${h.n} event${h.n === 1 ? "" : "s"} · fees ${h.feesR.toFixed(3)} R · break-even win rate ${(h.breakEvenWin * 100).toFixed(1)}% on the ${contract.rMultiple}R contract (time exits ignored)`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const batchB = process.argv.includes("--batch=b");
  const batch4 = process.argv.includes("--batch=4");
  const batch5 = process.argv.includes("--batch=5");
  const batch6 = process.argv.includes("--batch=6");
  const batch7 = process.argv.includes("--batch=7");
  const batch10 = process.argv.includes("--batch=10");
  const batch11 = process.argv.includes("--batch=11");
  const batch12 = process.argv.includes("--batch=12");
  const batch14 = process.argv.includes("--batch=14"), batch15 = process.argv.includes("--batch=15");
  const hurdle = process.argv.includes("--hurdle");
  const dir = args[0];
  const days = Number(args[1] || 60);
  const load = (f, k) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8"))[k] || [] : []);
  const coins = [...new Set([...MAIN, ...RECORDED_COINS, ...HOLDOUT_COINS])];
  const sets = coins.map((coin) => ({ coin, oiHist: load(`oi_${coin}.json`, "points"), candleHist: load(`c_${coin}.json`, "candles"), basisHist: load(`b_${coin}.json`, "points"),
    smHist: load(`sm_${coin}.json`, "points"), spotCvdHist: load(`spotcvd_${coin}.json`, "points"), okxOiHist: load(`okxoi_${coin}.json`, "rows"),
    cvdHist: load(`cvd_${coin}.json`, "points"), liqHist: load(`liq_${coin}.json`, "points") }));
  const now = Math.max(...sets.flatMap((s) => s.candleHist.map((c) => Number(c.t) + 3600000)));
  const reads = batch15 ? BATCH_15 : batch14 ? BATCH_14 : batch12 ? BATCH_12 : batch11 ? DRAFT_GENS_11 : batch10 ? DRAFT_GENS_10 : batch7 ? DRAFT_GENS_7 : batch6 ? DRAFT_GENS_6 : batch5 ? DRAFT_GENS_5 : batch4 ? DRAFT_GENS_4 : batchB ? DRAFT_GENS_B : READS;
  // the 11-coin basket rides in every ctx but batch 6's (relative_reversal is registered, 2026-12-18; basketContext reads
  // the main-card sets only, so the holdout coins in `sets` never join it)
  const ctx = batch6 ? ethCtx(sets) : { ...btcCtx(sets), ...basketContext(sets), ...basisGroupContext(sets), ...xsContext(sets), ...(batch11 ? { b11: batch11Context(sets) } : {}) };
  const res = powerCheck(sets, { days, now, reads, ctx, hurdle });
  const ms = {};
  if (batch7 || batch10 || batch11 || batch12 || batch14 || batch15) for (const [name, gen] of Object.entries(reads)) { const t0 = performance.now(); for (const cs of sets) gen(cs, null, ctx); ms[name] = Math.round(performance.now() - t0); }
  const group = (names) => names.filter((c) => !HOLDOUT_COINS.includes(c)); // SUI is holdout-only now
  for (const [name, per] of Object.entries(res)) {
    const sum = (cs, k) => cs.reduce((s, c) => s + (per[c]?.[k] || 0), 0);
    const main = group(MAIN), hold = [...HOLDOUT_COINS];
    const rateMain = main.length ? sum(main, "events") / main.length : 0; // per coin over the window
    console.log(`\n${name}${ms[name] != null ? ` · ${ms[name]} ms a pass over ${sets.length} coins` : ""}`);
    console.log(`  main ${main.length} · fired ${sum(main, "events")} (longs ${sum(main, "longs")}) · gradeable today ${sum(main, "gradeable")} · avg ${rateMain.toFixed(1)}/coin/${days}d`);
    console.log(`  holdout ${hold.length} · fired ${sum(hold, "events")} over recorded history (holdout counts only from registration)`);
    console.log(`  per coin: ${main.map((c) => `${c} ${per[c].events}/${per[c].gradeable}`).join(" · ")}`);
    if (hurdle) for (const side of ["LONG", "SHORT"]) console.log(`  ${hurdleLine(side, main.flatMap((c) => per[c]?.stopBps?.[side] || []), contractOfRead(name))}`);
  }
  if (process.argv.includes("--overlap") && reads !== READS) {
    const from = now - days * DAY, mid = now - (days * DAY) / 2;
    const mains = sets.filter((s) => group(MAIN).includes(s.coin));
    const events = (gen) => mains.flatMap((cs) => (gen(cs, null, ctx) || []).filter((e) => e.t >= from - 4 * DAY && e.t <= now).map((e) => ({ coin: cs.coin, side: e.side, t: e.t })));
    const registered = Object.entries(READS).filter(([n]) => !reads[n]).map(([n, gen]) => [n, events(gen)]);
    const pct = (x) => `${(x * 100).toFixed(1)}%`;
    for (const [name, gen] of Object.entries(reads)) {
      const E = events(gen).filter((e) => e.t >= from);
      if (!E.length) continue;
      const rows = registered.map(([read, B]) => ({ read, ...overlapShare(E, B) })).sort((a, b) => (b.share - b.chance) - (a.share - a.chance));
      console.log(`\n${name} · overlap with registered reads, same coin + side within 24h (chance)`);
      console.log(`  ${rows.slice(0, batch14 || batch15 ? rows.length : 8).map((r) => `${r.read} ${pct(r.share)} (${pct(r.chance)})`).join(" · ")}`);
      const halves = [E.filter((e) => e.t < mid), E.filter((e) => e.t >= mid)];
      console.log(`  halves: ${halves.map((h) => `${h.length}, longs ${h.filter((e) => e.side === "LONG").length}`).join(" / ")} · distinct hours ${new Set(E.map((e) => hourBucket(e.t))).size}`);
      if (batch12) {
        const B = registered.find(([n]) => n === KILL_OVERLAP.with)[1], all = overlapShare(E, B);
        console.log(`  kill rule (over ${pct(KILL_OVERLAP.over)} with ${KILL_OVERLAP.with}): ${pct(all.share)} → ${killed(all.share) ? "KILLED" : "stands"} · halves ${halves.map((h) => (h.length ? pct(overlapShare(h, B).share) : "none")).join(" / ")}`);
      }
    }
  }
}
