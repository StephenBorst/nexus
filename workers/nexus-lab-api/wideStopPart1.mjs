// ── The wide stop, Part 1: the same events on both stops (docs/research/exit-wide-stop-prereg.md, signed 2026-12-11) ──
// Served as `wideStop` on /intel/axis-backtest. The page's rules, in order:
//   1. Each of the 27 reads' main-card events from 2026-12-13T00:00:00Z (or its own registration if later).
//   2. Each event graded twice by the scoreboard's as-traded walker (gradeEventExit → stepExit, the graded-exit line):
//      once on R_CONTRACT, once on R_CONTRACT_WIDE. 2.5 bps taker each side on both. A window not recorded yet =
//      pending on both, never 0.
//   3. Per read, per contract: events, mean R, mean net bps after fees, and the share of 300 random entries (same coins,
//      sides and window, graded on that SAME contract) its mean beats. The paired line: mean(wide − house) per event,
//      in bps and in R, with n.
//   4. It decides nothing: no bar, no verdict word, nothing licensed.
// An event counts only when BOTH contracts closed it, so both columns are the same events. One that can't be graded on
// a contract (no ATR / entry price, or a stop past the 20% bound) or whose window has a hole in the candles is left out
// of both and counted by reason. Pure; brain and exec never import it.

import { separateBets } from "../../app/lib/separateBets.mjs";
import { R_CONTRACT, R_CONTRACT_WIDE } from "../../app/lib/rContract.mjs";
import { GRADED_EXIT, GRADED_EXIT_WIDE, gradedExitLevels } from "../../app/lib/gradedExit.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { REGISTERED_READS, registeredMs } from "../../app/lib/readPipeline.mjs";
import { WIDE_STOP_DOC, WIDE_STOP_FROM, WIDE_STOP_FROM_MS, WIDE_STOP_FEE_BPS, WIDE_STOP_READS, WIDE_PART1_LINE } from "../../app/lib/wideStop.mjs";
import { AXES, buildReadEvents, gradeEventExit, atrPctH4At, randomEntryBaselineR, EXIT_GRACE_H } from "./axisbt.mjs";
import { BASELINE_RUNS, BASELINE_MIN_TRADES } from "./backtest.mjs";

export const WIDE_PART1_V = 1;
export const RANDOM_METRIC = "mean net bps after fees";
const CONTRACTS = Object.freeze({
  house: Object.freeze({ contract: R_CONTRACT, spec: Object.freeze({ exitContract: GRADED_EXIT, maxHoldHours: R_CONTRACT.maxHoldH }) }),
  wide: Object.freeze({ contract: R_CONTRACT_WIDE, spec: Object.freeze({ exitContract: GRADED_EXIT_WIDE, maxHoldHours: R_CONTRACT_WIDE.maxHoldH }) }),
});
const KINDS = Object.freeze(["house", "wide"]);

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const lastHourOf = (cbh) => { let m = -Infinity; for (const k of cbh.keys()) if (k > m) m = k; return m; };

/**
 * One event on one contract. `closed` carries net bps and R after fees (fees 2 × feeBps on the entry notional, the
 * scoreboard's own convention); `pending` = its window isn't recorded yet; `no_levels` = no entry price, no ATR or a
 * stop past the sanity bound (the agent would sit it out); `gap` = recorded past its window and still not closed.
 */
export function gradeOnContract(cbh, h0, side, entry, kind, lastH, feeBps = WIDE_STOP_FEE_BPS) {
  const { contract, spec } = CONTRACTS[kind];
  if (!cbh || !cbh.size || !(entry > 0)) return { state: "no_levels" };
  if (!gradedExitLevels(atrPctH4At(cbh, h0), contract)) return { state: "no_levels" };
  const g = gradeEventExit(cbh, h0, side, entry, spec);
  if (g) {
    const feePct = (2 * feeBps) / 100;
    return { state: "closed", bps: (g.pnlPct - feePct) * 100, r: (g.pnlPct - feePct) / g.slPercent, reason: g.reason, holdH: g.holdH };
  }
  return lastH < h0 + spec.maxHoldHours + EXIT_GRACE_H ? { state: "pending" } : { state: "gap" };
}

/** An event on both contracts: `pair` when both closed, else why it doesn't count (left out beats pending). */
export function gradeBoth(cbh, h0, side, entry, lastH, feeBps = WIDE_STOP_FEE_BPS) {
  const house = gradeOnContract(cbh, h0, side, entry, "house", lastH, feeBps);
  const wide = gradeOnContract(cbh, h0, side, entry, "wide", lastH, feeBps);
  const states = [house.state, wide.state];
  if (states.includes("no_levels")) return { state: "no_levels" };
  if (states.includes("gap")) return { state: "gap" };
  if (states.includes("pending")) return { state: "pending" };
  return { state: "pair", house, wide };
}

/**
 * The random entries for one contract, built on demand per market and shared by every read: each hour from the Part 1
 * start with an entry price, LONG and SHORT, graded by the same walker on that contract; only closed entries go in
 * (an entry still inside its window is pending, as the reads' own events are). Shape = axisbt's random pools.
 */
function contractPools(kind, feeBps, startH) {
  const pools = new Map();
  return {
    get: (mkt) => pools.get(mkt),
    ensure(mkt, cbh, pmap, lastH) {
      if (pools.has(mkt)) return;
      const out = { LONG: { hs: [], rs: [] }, SHORT: { hs: [], rs: [] } };
      for (let h = startH; h <= lastH; h++) {
        const px = pmap.get(h);
        if (!(px > 0)) continue;
        for (const side of ["LONG", "SHORT"]) {
          const g = gradeOnContract(cbh, h, side, px, kind, lastH, feeBps);
          if (g.state === "closed") { out[side].hs.push(h); out[side].rs.push(g.bps); }
        }
      }
      pools.set(mkt, out);
    },
  };
}

function contractLine(pairs, kind, pools) {
  const xs = pairs.map((p) => p[kind]);
  const exits = { TP: 0, SL: 0, TIMEOUT: 0 };
  for (const x of xs) exits[x.reason] = (exits[x.reason] || 0) + 1;
  const base = xs.length ? randomEntryBaselineR(pairs.map((p) => ({ t: p.t, side: p.side, mkt: p.mkt, _r: p[kind].bps })), pools) : null;
  const pooled = base?.pooled;
  const pct = pooled && pooled.verdict !== "TOO_FEW" && Number.isFinite(pooled.pctBeaten) ? pooled.pctBeaten : null;
  return {
    n: xs.length,
    meanR: xs.length ? r2(mean(xs.map((x) => x.r))) : null,
    meanNetBps: xs.length ? r1(mean(xs.map((x) => x.bps))) : null,
    exits,
    random: { runs: pooled?.runs || 0, beatPct: pct, minEvents: BASELINE_MIN_TRADES },
    // What /proof prints: the same events and the same random entries, counted in separate bets (separateBets.mjs).
    bets: separateBets(pairs.map((p) => ({ h: hourBucket(p.t), mkt: p.mkt, side: p.side, r: p[kind].bps })), pools),
  };
}

/**
 * The `wideStop` block. Pure.
 * @param {{ mainSets: object[], reads?: string[], fromMs?: number, feeBps?: number, resolve?: Function }} o mainSets =
 *   the main card without holdout coins (the coin sets the scoreboard builds; BTC among them is the reads' context too).
 *   `resolve(axis)` → { gen, registeredAt } (the scoreboard's own generator and registration; tests pass a made-up one).
 */
const readOf = (axis) => {
  const gen = AXES.find((a) => a.name === axis)?.gen;
  const reg = REGISTERED_READS.find((r) => r.axis === axis);
  return gen && reg ? { gen, registeredAt: reg.registeredAt } : null;
};
export function wideStopPart1({ mainSets, reads = WIDE_STOP_READS, fromMs = WIDE_STOP_FROM_MS, feeBps = WIDE_STOP_FEE_BPS, resolve = readOf } = {}) {
  const sets = mainSets || [];
  const startH = Math.ceil(fromMs / 3600000);
  const pools = { house: contractPools("house", feeBps, startH), wide: contractPools("wide", feeBps, startH) };
  const lastOf = new Map();
  const lastH = (cbh) => { if (!lastOf.has(cbh)) lastOf.set(cbh, lastHourOf(cbh)); return lastOf.get(cbh); };
  const rows = reads.map((axis) => {
    const read = resolve(axis);
    if (!read) return { axis, error: "not_on_scoreboard" };
    const since = Math.max(fromMs, registeredMs(read));
    const events = buildReadEvents(sets, read.gen, null, since);
    const pairs = [];
    let pending = 0, noLevels = 0, gap = 0;
    for (const e of events) {
      const h0 = hourBucket(e.t);
      if (!e.cbh || !e.cbh.size) { noLevels++; continue; }
      const g = gradeBoth(e.cbh, h0, e.side, e.pmap.get(h0), lastH(e.cbh), feeBps);
      if (g.state === "pending") pending++;
      else if (g.state === "no_levels") noLevels++;
      else if (g.state === "gap") gap++;
      else {
        for (const k of KINDS) pools[k].ensure(e.mkt, e.cbh, e.pmap, lastH(e.cbh));
        pairs.push({ t: e.t, side: e.side, mkt: e.mkt, coin: e.coin, house: g.house, wide: g.wide });
      }
    }
    const diffBps = pairs.map((p) => p.wide.bps - p.house.bps), diffR = pairs.map((p) => p.wide.r - p.house.r);
    return {
      axis, since: new Date(since).toISOString(), fired: events.length, scored: pairs.length, pending,
      leftOut: { noLevels, gap },
      house: contractLine(pairs, "house", pools.house),
      wide: contractLine(pairs, "wide", pools.wide),
      paired: { n: pairs.length, meanDiffBps: pairs.length ? r1(mean(diffBps)) : null, meanDiffR: pairs.length ? r2(mean(diffR)) : null },
    };
  });
  return {
    v: WIDE_PART1_V, doc: WIDE_STOP_DOC, since: WIDE_STOP_FROM, feeBps,
    contracts: { house: { ...R_CONTRACT }, wide: { ...R_CONTRACT_WIDE } },
    randomRuns: BASELINE_RUNS, randomMetric: RANDOM_METRIC,
    coins: sets.map((c) => c.coin),
    line: WIDE_PART1_LINE,
    reads: rows,
  };
}
