// ── The read pipeline: how a hypothesis earns its way from the scoreboard to a paper wallet ───
// borst, 2026-10-16: "scoreboard first, wallets only for reads that pass; the 5-stage pipeline with
// kill rules and the backfill marked in-sample; holdout replication as the bar for testing 10 at
// once." Rules + registrations live HERE, once; docs/research/read-pipeline.md says the same in
// words and readPipeline.test.mjs pins the two together. The scoreboard (axisbt.mjs) computes
// each registered read's OUT-OF-SAMPLE grade (events after its registration) and this module
// turns that into a stage. Display + bookkeeping only: nothing here trades.
//
// The stages (every bar is out-of-sample, i.e. events after `registeredAt`):
//   REGISTERED  rule frozen, accruing. The scoreboard's back-graded history is IN-SAMPLE and never
//               counts toward a stage.
//   LEAD        ≥ minEvents R-graded events, mean R > 0, first half and second half agree in sign.
//   EDGE        LEAD + beats ≥ edgePct of random entries on its own side (main card; a two-sided read,
//               side "BOTH", on the pooled result, AND each of its sides with ≥ sideMinEvents events beats
//               ≥ sidePct of that side's own random replays: borst 2026-11-16, pipeline-if-then.md
//               "Each side on its own", so one strong side can't carry a side that trails the tide)
//               + REPLICATES on the holdout coins: ≥ holdoutMinEvents, mean R > 0, beats ≥
//               holdoutPct of random entries on the same side. Replication is the multiple-testing
//               guard (borst's pick): a read that only works on the coins it was found on stops here.
//   TRADEABLE   EDGE + the graded exit, as the agent trades it (fees, market close at 168h, one
//               position per market), nets > 0 over ≥ exitMinTrades out-of-sample trades.
//   PAPER       TRADEABLE + a paper wallet set up for it (its own record + parity). Live money is a
//               separate review, always.
//   failing     NOT a stage (borst 2026-11-20, pipeline-if-then.md "Reads no longer retire"; it was RETIRED,
//               final, until then). At ≥ failEvents out-of-sample events on the main card OR the holdout:
//               mean R ≤ 0, or worse than random (BELOW_RANDOM) on its side. A label the numbers set on
//               every build: it can come and go, the read keeps running on paper, its stage is the ladder's
//               as for any read, and a failing read never wears the CLEARED badge (signalCard isCleared).
//               Never re-tuned: a changed rule = a NEW registration with a new date and a new name.

import { PAPER_WALLET_RECORDS } from "./pipelineRecords.mjs";
export const PIPELINE_RULES = Object.freeze({
  minEvents: 30,
  edgePct: 95,
  holdoutMinEvents: 30,
  holdoutPct: 80,
  exitMinTrades: 30,
  failEvents: 100, // the 100-event check: a label since 2026-11-20 (was killEvents, the RETIRED stage)
  // borst 2026-11-16: a two-sided read reaches EDGE only if neither side trails its own random entry.
  sideMinEvents: 20,
  sidePct: 50,
});

// RETIRED left the ladder on 2026-11-20 (pipeline-if-then.md "Reads no longer retire"): a read is never final.
export const STAGES = Object.freeze(["REGISTERED", "LEAD", "EDGE", "TRADEABLE", "PAPER"]);
/**
 * The ONE set of stage names every surface prints (borst 2026-11-29, the congruency pass): /proof's board and lead cards,
 * the Shelf, the read block and its one-liner, the graveyard and the timeline. Never a second copy (congruency.test.mjs).
 */
export const STAGE_NAME = Object.freeze({ REGISTERED: "Still testing", LEAD: "Lead", EDGE: "Edge", TRADEABLE: "Tradeable", PAPER: "Paper" });
/** Whether a served row carries the 100-event `failing` label. The only thing any surface calls "failing" (2026-11-29). */
export const hasFailingLabel = (reg) => Array.isArray(reg?.failing) && reg.failing.some((x) => typeof x === "string" && x);
/** A read's stage word: CLEARED, else its stage name; a labelled read adds " · failing". Null for a stage off the ladder. */
export function stageWordOf(reg, cleared = false) {
  if (!reg || !STAGES.includes(reg.stage)) return null;
  if (cleared) return "CLEARED";
  return hasFailingLabel(reg) ? `${STAGE_NAME[reg.stage]} · failing` : STAGE_NAME[reg.stage];
}

// The Paper gate (pipeline-if-then.md, signed 2026-10-23): 30+ paper trades, parity CLEAN, net positive after fees,
// before a written live plan. /proof and the landing count toward it (signalProgress.mjs).
export const PAPER_MIN_TRADES = 30;

// level_reclaim's paper wallet: set up by borst 2026-11-05 via the hidden link (/lab?tab=agent&deploy=level-reclaim-paper,
// LEVEL_RECLAIM_PAPER_CONFIG, a fresh wallet). Recording it moves the served stage TRADEABLE → PAPER, as the signed
// Tradeable rule says ("borst sets up one paper wallet"); the daily watcher records that change in its own PR.
const LEVEL_RECLAIM_PAPER_WALLET = "0x95e26E980e300C34360933b849457F42c6Bd7622";
// oi_div_reversal_4h's paper wallet: set up by borst 2026-11-13 (19:35 UTC) via the hidden link
// (/lab?tab=agent&deploy=oi-div-4h-paper, OI_DIV_4H_PAPER_CONFIG, a fresh wallet; app/lib/oiDivReversal.mjs).
// Recording it moves the served stage TRADEABLE → PAPER; the daily watcher records that change in its own PR.
const OI_DIV_4H_PAPER_WALLET = "0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD";

// Each registration: the scoreboard axis that IS the rule (frozen in code), the side it trades,
// the moment from which its events count (always in the future when written, so nothing counted
// was seen first), the doc that registered it, whether it gets a holdout line and a graded-exit
// line, and a paper wallet once it has earned one.
const CODED_READS = Object.freeze([
  Object.freeze({
    axis: "rsi_reset_deep",
    side: "LONG",
    registeredAt: "2026-10-17T00:00:00Z",
    doc: "docs/research/rsi-reset-deep-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // The four explorer reads borst froze and signed off 2026-10-16 (docs/research/explorers-prereg.md).
  // Two-sided reads: judged on the pooled random result. vol_breakout was dropped (power check: 33/60d).
  ...["level_reclaim", "oi_div_reversal", "session_momentum", "confluence_follow"].map((axis) => Object.freeze({
    axis,
    side: "BOTH",
    registeredAt: "2026-10-17T00:00:00Z",
    doc: "docs/research/explorers-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: axis === "level_reclaim" ? LEVEL_RECLAIM_PAPER_WALLET : null,
  })),
  // Batch 2, signed by borst 2026-10-27 (docs/research/oi-div-reversal-4h-prereg.md): the 24h
  // oi_div_reversal rule on a 4h window, OI −2%, 12h cooldown. Out-of-sample from 2026-10-28T00:00Z.
  Object.freeze({
    axis: "oi_div_reversal_4h",
    side: "BOTH",
    registeredAt: "2026-10-28T00:00:00Z",
    doc: "docs/research/oi-div-reversal-4h-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: OI_DIV_4H_PAPER_WALLET,
  }),
  // Batch 2, signed by borst 2026-10-27 (docs/research/oi-coil-break-prereg.md): OI builds into a flat
  // tape, the range break is followed; OI +3%. Out-of-sample from 2026-10-28T00:00Z.
  Object.freeze({
    axis: "oi_coil_break",
    side: "BOTH",
    registeredAt: "2026-10-28T00:00:00Z",
    doc: "docs/research/oi-coil-break-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 3, borst's go 2026-11-06 ("make it all happen"): session_momentum's event traded the other way
  // (an inverted rule is a NEW read, never a licence from the old one's grade), and level_reclaim taken
  // only when the coin is quiet for itself. Out-of-sample from 2026-11-08T00:00Z.
  Object.freeze({
    axis: "session_fade",
    side: "BOTH",
    registeredAt: "2026-11-08T00:00:00Z",
    doc: "docs/research/session-fade-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  Object.freeze({
    axis: "level_reclaim_tight",
    side: "BOTH",
    registeredAt: "2026-11-08T00:00:00Z",
    doc: "docs/research/level-reclaim-tight-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 3: the spot vs perp CVD split (spot-perp-cvd-draft.md). spotcvd:hist records from 2026-11-05 and
  // the rule needs 14 days of it, so it counts from 2026-11-20T00:00Z.
  Object.freeze({
    axis: "spot_absorb",
    side: "BOTH",
    registeredAt: "2026-11-20T00:00:00Z",
    doc: "docs/research/spot-absorb-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 4, borst 2026-11-07 ("register lead-lag at p90 / 0.75"): BTC leads, a lagging alt follows. The first
  // read that uses another coin's tape: on the holdout line BTC's candles ride along as context, never graded.
  Object.freeze({
    axis: "btc_lead_lag",
    side: "BOTH",
    registeredAt: "2026-11-08T00:00:00Z",
    doc: "docs/research/btc-lead-lag-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 4 D, borst 2026-11-07 ("register funding-basis at the drafted setting"): funding and the spot-perp
  // basis disagree; follow the basis. Basis is recorded on 9 of the 11 main-card coins (not ARB, WLD).
  Object.freeze({
    axis: "funding_basis_split",
    side: "BOTH",
    registeredAt: "2026-11-08T00:00:00Z",
    doc: "docs/research/funding-basis-split-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Lens read A, signed by borst 2026-11-14 in session ("sign it for me"): the market drawer's smart-money lens at
  // its exact rule (lead ≥ 2, > the other side, ≥ 2× it), followed. A filtered read of smart_follow: one bet.
  Object.freeze({
    axis: "smart_consensus_2x",
    side: "BOTH",
    registeredAt: "2026-11-15T00:00:00Z",
    doc: "docs/research/lens-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Scanner reads, signed by borst 2026-11-16 in session ("sign both"): the two Bankr scanners' entry rules, so the
  // scoreboard runs them itself from public price. Their calls are graded apart, from a dedicated engine wallet.
  Object.freeze({
    axis: "shelf_breakdown_short",
    side: "SHORT",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/scanner-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  Object.freeze({
    axis: "bb_rsi_momentum",
    side: "BOTH",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/scanner-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // One-sided reads, signed by borst 2026-11-16 in session ("yes do 1 and 2, write the rules pages and sign"): a
  // parent's exact event on one side. Found by reading the parents' per-side splits (closed data), so they count only
  // from their own date. One bet with their parents (OVERLAP_PAIRS), never stacked.
  Object.freeze({
    axis: "session_fade_short",
    side: "SHORT",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/one-sided-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  Object.freeze({
    axis: "oi_div_reversal_4h_long",
    side: "LONG",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/one-sided-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Batch 6, signed by borst 2026-11-30 in session ("Register the two signed reads"): fresh money into a strong move without
  // a crowd paying for it (follow), and a tight UTC opening range that breaks later that day (follow). Both sit in
  // OVERLAP_PAIRS beside oi_coil_break.
  Object.freeze({
    axis: "oi_trend_confirm",
    side: "BOTH",
    registeredAt: "2026-12-01T00:00:00Z",
    doc: "docs/research/batch6-oi-trend-confirm-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  Object.freeze({
    axis: "or_squeeze_break",
    side: "BOTH",
    registeredAt: "2026-12-01T00:00:00Z",
    doc: "docs/research/batch6-or-squeeze-break-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // One-sided read, signed by borst in session 2026-12-06 (btc-lead-lag-short-prereg.md): btc_lead_lag's exact event
  // when BTC's impulse was DOWN, short only. Picked by reading the parent's side split (closed data), so it counts only
  // from its own date and is judged against random SHORTS. One bet with its parent (OVERLAP_PAIRS), never stacked.
  Object.freeze({
    axis: "btc_lead_lag_short",
    side: "SHORT",
    registeredAt: "2026-12-07T00:00:00Z",
    doc: "docs/research/btc-lead-lag-short-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Batch 7, signed by borst in session 2026-12-07 (batch7-*-prereg.md): spot leads a flat perp on the basis,
  // and spot CVD buying into a crowded perp. Both count only from their own date, each side against its own random
  // entries. One bet with funding_basis_split (spot_lead_basis) and with spot_absorb + funding_basis_split
  // (spot_buys_crowded_perp) through OVERLAP_PAIRS, never stacked.
  Object.freeze({
    axis: "spot_lead_basis",
    side: "BOTH",
    registeredAt: "2026-12-08T00:00:00Z",
    doc: "docs/research/batch7-spot-lead-basis-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  Object.freeze({
    axis: "spot_buys_crowded_perp",
    side: "BOTH",
    registeredAt: "2026-12-08T00:00:00Z",
    doc: "docs/research/batch7-spot-buys-crowded-perp-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Batch 8, signed by borst in session 2026-12-07 (batch8-session-momentum-down-extreme-prereg.md): the parent
  // session_momentum rule, gated to fire only when BTC's 4h trend is DOWN and BTC's 4h ATR-14 vol bucket is EXTREME
  // at the event's own time. Counts only from its own date, each side against its own random entries. One bet with
  // the parent (OVERLAP_PAIRS), never stacked, and never with session_fade (the opposite side of the same window).
  Object.freeze({
    axis: "session_momentum_down_extreme",
    side: "BOTH",
    registeredAt: "2026-12-09T00:00:00Z",
    doc: "docs/research/batch8-session-momentum-down-extreme-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Batch 9, signed by borst in session 2026-12-08 (batch9-session-fade-up-normal-prereg.md): the parent
  // session_fade rule, gated to fire only when BTC's 4h trend is UP and BTC's 4h ATR-14 vol bucket is NORMAL
  // at the event's own time. Counts only from its own date, each side against its own random entries. One bet with
  // the parent (OVERLAP_PAIRS), never stacked, and never with session_momentum (the opposite side of the same window).
  Object.freeze({
    axis: "session_fade_up_normal",
    side: "BOTH",
    registeredAt: "2026-12-09T00:00:00Z",
    doc: "docs/research/batch9-session-fade-up-normal-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Wave 1, signed by borst in session 2026-12-08 (wave1-disbelief-squeeze-long-prereg.md): a 24h-high
  // breakout that fires only while funding sits at or below the coin's own 30-day median. LONG only. Counts only
  // from its own date, each side against its own random entries. Partial overlap with oi_trend_confirm and
  // oi_coil_break (OVERLAP_PAIRS), never stacked with either.
  Object.freeze({
    axis: "disbelief_squeeze_long",
    side: "LONG",
    registeredAt: "2026-12-09T00:00:00Z",
    doc: "docs/research/wave1-disbelief-squeeze-long-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),  // Wave 1, signed by borst in session 2026-12-08 (wave1-liquidation-flush-absorb-prereg.md, main-card-only):
  // a liquidation flush that gets absorbed — spot CVD on the flush side, funding reset to its 30-day middle,
  // and a 0.5× 4h ATR move. Two-sided. Counts only from its own date, each side against its own random entries.
  // NO holdout line: no holdout coin has a liq:hist series (the holdout line is absent by data, not by design).
  // Partial overlap with basis_x_liqflush (OVERLAP_PAIRS), never stacked with it.
  Object.freeze({
    axis: "liquidation_flush_absorb",
    side: "BOTH",
    registeredAt: "2026-12-09T00:00:00Z",
    doc: "docs/research/wave1-liquidation-flush-absorb-prereg.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
  }),  // Wave 1, signed by borst in session 2026-12-09 (wave1-sfp-oi-trap-prereg.md):
  // a 24h extreme swept on an OI jump, close back inside within 2 bars — the breakout failed, fade it.
  // Two-sided. Counts only from its own date, each side against its own random entries. Holdout line included
  // (every holdout coin has the oi + candle series). Partial overlap with level_reclaim (OVERLAP_PAIRS).
  Object.freeze({
    axis: "sfp_oi_trap",
    side: "BOTH",
    registeredAt: "2026-12-10T00:00:00Z",
    doc: "docs/research/wave1-sfp-oi-trap-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // oi_coil_break_v2 (oi-coil-break-v2-prereg.md): oi_coil_break's coil, break, stamp and cooldown with the
  // cooldown applied in break order, so a coil still waiting to break can't erase an event that already fired (the
  // v1 defect found 2026-12-12 on the house run's parity). Two-sided, holdout line included. A new read counted from
  // its own date; v1 is untouched. Same bet as v1 (OVERLAP_PAIRS), never stacked with it.
  Object.freeze({
    axis: "oi_coil_break_v2",
    side: "BOTH",
    registeredAt: "2026-12-13T00:00:00Z",
    doc: "docs/research/oi-coil-break-v2-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 10, signed by borst in session 2026-12-18 (batch10-relative-reversal-prereg.md, "Signed as written"): a coin's
  // 24h move minus the 11 main-card coins' median 24h move, at its own 3rd / 97th percentile of 30 days, faded. Two-sided,
  // each side against its own random entries. Traded OUTRIGHT on the frozen contract (the page's beta caveat). Holdout
  // line included: each holdout coin is measured against the main card's 11-coin median and never joins it.
  // Overlaps oi_div_reversal and oi_div_reversal_4h (OVERLAP_PAIRS): one bet with each, never stacked.
  Object.freeze({
    axis: "relative_reversal",
    side: "BOTH",
    registeredAt: "2026-12-19T00:00:00Z",
    doc: "docs/research/batch10-relative-reversal-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 11, signed by borst 2026-12-18 (batch11-basis-relative-fade-prereg.md, PR #764): a coin's OKX spot-perp basis
  // minus the median basis of the nine main-card coins that carry one (at least 7 of them), at its own 3rd / 97th
  // percentile of 30 days, faded. Two-sided, each side against its own random entries; traded OUTRIGHT on the frozen
  // contract. Holdout line included: each holdout coin is measured against the main card's median, never joins it.
  // No overlap pair (borst: not paired with funding_basis_split).
  Object.freeze({
    axis: "basis_relative_fade",
    side: "BOTH",
    registeredAt: "2026-12-19T00:00:00Z",
    doc: "docs/research/batch11-basis-relative-fade-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 13, signed by borst 2026-12-22 (batch13-oi-coil-break-okx-prereg.md): oi_coil_break_v2's exact rule with OKX's
  // open interest, in coins, deciding that positions built up. Two-sided, holdout line included. ONE idea with
  // oi_coil_break and oi_coil_break_v2: both passing is one idea passing. The last coil variant.
  Object.freeze({
    axis: "oi_coil_break_okx",
    side: "BOTH",
    registeredAt: "2026-12-23T00:00:00Z",
    doc: "docs/research/batch13-oi-coil-break-okx-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 12, signed by borst 2026-12-22 (batch12-range-z-fade-prereg.md): a coin flat for three days and stretched 1.75
  // deviations from its own three-day average, faded. Two-sided, holdout line included. Paper only. One family with
  // level_reclaim (42.3% of its events are that read's too), so the two never count as two.
  Object.freeze({
    axis: "range_z_fade",
    side: "BOTH",
    registeredAt: "2026-12-23T00:00:00Z",
    doc: "docs/research/batch12-range-z-fade-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 14 (batch14-xs-regime-momo-prereg.md, borst's go 2026-12-23, paper only, no signature needed: open-observatory.md):
  // with BTC's 4h trend up, the strongest coins vs BTC bought on a dip; with it down, the weakest sold on a bounce.
  Object.freeze({
    axis: "xs_regime_momo",
    side: "BOTH",
    registeredAt: "2026-12-24T00:00:00Z",
    doc: "docs/research/batch14-xs-regime-momo-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
  // Batch 15 (batch15-oi-flush-snap-prereg.md, borst's go 2026-12-23, paper only, no signature needed): price and OKX's open
  // interest both dropped hard, then price took back 38% of it. The first read on an exit of its own: 0.75R, 24h (readExit.mjs).
  Object.freeze({
    axis: "oi_flush_snap",
    side: "BOTH",
    registeredAt: "2026-12-24T00:00:00Z",
    doc: "docs/research/batch15-oi-flush-snap-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
  }),
]);

// A paper wallet the owner registered with a signature (paperClaim.mjs), written into git by the watcher
// (pipelineRecords.mjs). A wallet named in the code above always wins.
export const REGISTERED_READS = Object.freeze(CODED_READS.map((r) => (r.paperWallet || !PAPER_WALLET_RECORDS[r.axis]?.wallet
  ? r : Object.freeze({ ...r, paperWallet: PAPER_WALLET_RECORDS[r.axis].wallet }))));

// Reads borst archived BY HAND (pipeline-if-then.md "Reads no longer retire", 2026-11-20): never automatic, never set by a
// worker, a job or the watcher (readPipeline.test.mjs greps for that). Shape: axis → { on: "YYYY-MM-DD", why, numbers }
// (the served numbers that day, frozen). The board shows an archived read last with that record. Making it stop being
// computed (scoreboard, brain, house run) is wired in the PR that archives the first read. Empty: nothing is archived.
export const ARCHIVED_READS = Object.freeze({});

export const registeredMs = (reg) => Date.parse(reg.registeredAt);
export const registrationFor = (axis) => REGISTERED_READS.find((r) => r.axis === axis) || null;

// A one-sided read is judged on its side; a two-sided read ("BOTH") on the pooled result (longs and
// shorts together, each still re-drawn on its own side), with the per-side split shown beside it.
const sideOf = (random, side) => (side === "BOTH" ? random?.pooled : random?.bySide?.[side]) || null;
const sideWord = (side) => (side === "BOTH" ? "entries" : `${side.toLowerCase()}s`);
const pct = (b) => (b && Number.isFinite(b.pctBeaten) ? b.pctBeaten : null);

/**
 * @param reg      a REGISTERED_READS entry
 * @param oos      the scoreboard row for this axis graded on out-of-sample events only (main card)
 * @param holdout  the holdout line's row for this axis, out-of-sample events only (or null)
 * @returns {{ stage, reasons: string[], next: string|null, gates: Gate[], numbers, failing: string[]|null }}
 *          `failing` = the 100-event check's reasons (main card and/or holdout), or null. A label only.
 *          `gates` = the same bars as `next`, as data (one entry per bar still in the way, same numbers), so a
 *          page can draw each one as a track instead of parsing the sentence. Display only: the stage decides.
 */
export function pipelineStage(reg, oos, holdout, rules = PIPELINE_RULES) {
  const side = reg.side;
  const r = oos?.r || { samples: 0, meanR: 0, stable: false };
  const rnd = sideOf(oos?.random, side);
  const hr = holdout?.r || { samples: 0, meanR: 0 };
  const hRnd = sideOf(holdout?.random, side);
  const ex = oos?.exitGraded || null;
  const numbers = {
    events: r.samples, meanR: r.meanR, stable: !!r.stable, beatsRandomPct: pct(rnd),
    holdoutEvents: hr.samples, holdoutMeanR: hr.meanR, holdoutBeatsRandomPct: pct(hRnd),
    exitTrades: ex ? ex.samples : 0, exitNetBps: ex ? ex.netBps : null,
  };
  // The 100-event check: a label set from today's numbers, never a stage and never final (2026-11-20).
  const bad = (n, meanR, b) => n >= rules.failEvents && (meanR <= 0 || (b && b.verdict === "BELOW_RANDOM"));
  const failing = [];
  if (bad(r.samples, r.meanR, rnd)) failing.push(`main card: ${r.samples} events, mean R ${r.meanR}${rnd?.verdict === "BELOW_RANDOM" ? ", worse than random" : ""}`);
  if (reg.holdout && bad(hr.samples, hr.meanR, hRnd)) failing.push(`holdout: ${hr.samples} events, mean R ${hr.meanR}${hRnd?.verdict === "BELOW_RANDOM" ? ", worse than random" : ""}`);
  return { ...ladderStage(reg, r, rnd, hr, hRnd, ex, oos, numbers, rules), failing: failing.length ? failing : null };
}

/**
 * @typedef {{ key: string, label: string, now: number|null, bar: number|null, unit: "events"|"R"|"%"|"bps"|null, met: boolean }} Gate
 * One bar from `next`: where the read is now and the value it has to reach. unit null = a step with no number
 * ("a holdout line", "a paper wallet"). `met` is true only for the half of a two-part bar that already passes.
 */
const gate = (key, label, now, bar, unit, met = false) => ({ key, label, now: now ?? null, bar: bar ?? null, unit, met });

function ladderStage(reg, r, rnd, hr, hRnd, ex, oos, numbers, rules) {
  const side = reg.side;
  const reasons = [];

  if (r.samples < rules.minEvents) {
    return { stage: "REGISTERED", reasons, next: `${rules.minEvents - r.samples} more out-of-sample events`, numbers,
      gates: [gate("events", "out-of-sample events", r.samples, rules.minEvents, "events")] };
  }
  if (!(r.meanR > 0 && r.stable)) {
    return { stage: "REGISTERED", reasons: [`mean R ${r.meanR}${r.stable ? "" : ", halves disagree"}`], next: "mean R > 0 with both halves agreeing", numbers,
      gates: [gate("mean_r", "mean R > 0", r.meanR, 0, "R", r.meanR > 0), gate("halves", "both halves agreeing", null, null, null, !!r.stable)] };
  }

  // LEAD reached. EDGE needs both the main-card random test and the holdout replication.
  // A two-sided read: each side with enough events must also beat at least sidePct of its own random replays.
  const trailing = side !== "BOTH" ? [] : ["LONG", "SHORT"].filter((sd) => {
    const b = oos?.random?.bySide?.[sd];
    return b && Number(b.n) >= rules.sideMinEvents && !(pct(b) != null && pct(b) >= rules.sidePct);
  });
  const mainOk = pct(rnd) != null && pct(rnd) >= rules.edgePct && !trailing.length;
  const holdOk = reg.holdout && hr.samples >= rules.holdoutMinEvents && hr.meanR > 0 && pct(hRnd) != null && pct(hRnd) >= rules.holdoutPct;
  if (!mainOk || !holdOk) {
    const need = [];
    const gates = [];
    if (!(pct(rnd) != null && pct(rnd) >= rules.edgePct)) {
      need.push(`beat ${rules.edgePct}% of random ${sideWord(side)} (now ${pct(rnd) ?? "—"}%)`);
      gates.push(gate("random", `beats random ${sideWord(side)}`, pct(rnd), rules.edgePct, "%"));
    }
    for (const sd of trailing) {
      need.push(`${sd.toLowerCase()}s beat ≥ ${rules.sidePct}% of random ${sd.toLowerCase()}s (now ${pct(oos.random.bySide[sd]) ?? "—"}%)`);
      gates.push(gate(`random_${sd.toLowerCase()}`, `${sd.toLowerCase()}s vs random ${sd.toLowerCase()}s`, pct(oos.random.bySide[sd]), rules.sidePct, "%"));
    }
    if (!reg.holdout) { need.push("a holdout line"); gates.push(gate("holdout_line", "a holdout line", null, null, null)); }
    else if (hr.samples < rules.holdoutMinEvents) {
      need.push(`${rules.holdoutMinEvents - hr.samples} more holdout events`);
      gates.push(gate("holdout_events", "holdout events", hr.samples, rules.holdoutMinEvents, "events"));
    } else if (!holdOk) {
      need.push(`holdout mean R > 0 and ≥ ${rules.holdoutPct}% vs random (now ${hr.meanR}R, ${pct(hRnd) ?? "—"}%)`);
      gates.push(gate("holdout_r", "holdout mean R > 0", hr.meanR, 0, "R", hr.meanR > 0));
      gates.push(gate("holdout_random", "holdout vs random", pct(hRnd), rules.holdoutPct, "%", pct(hRnd) != null && pct(hRnd) >= rules.holdoutPct));
    }
    return { stage: "LEAD", reasons, next: need.join(" · "), gates, numbers };
  }

  const exitOk = reg.gradedExit && ex && ex.samples >= rules.exitMinTrades && ex.netBps > 0;
  if (!exitOk) {
    const next = !reg.gradedExit ? "a graded-exit line" : !ex || ex.samples < rules.exitMinTrades ? `${rules.exitMinTrades - (ex?.samples || 0)} more graded-exit trades` : `graded exit net > 0 (now ${ex.netBps} bps)`;
    const gates = [!reg.gradedExit ? gate("exit_line", "a graded-exit line", null, null, null)
      : !ex || ex.samples < rules.exitMinTrades ? gate("exit_trades", "graded-exit trades", ex?.samples || 0, rules.exitMinTrades, "events")
      : gate("exit_net", "graded exit net", ex.netBps, 0, "bps")];
    return { stage: "EDGE", reasons, next, gates, numbers };
  }
  if (!reg.paperWallet) return { stage: "TRADEABLE", reasons, next: "a paper wallet (borst sets it up)", gates: [gate("paper_wallet", "a paper wallet", null, null, null)], numbers };
  return { stage: "PAPER", reasons, next: "its own paper record + parity CLEAN; live money is a separate review", gates: [gate("paper_record", "its own paper record + parity clean", null, null, null)], numbers };
}
