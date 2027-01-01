// ── The read registry: every strategy we test in public (open testing, 2026-12-23) ───────────────
// One entry per read: the scoreboard axis that IS the rule (frozen in code), the side it trades, the moment its events
// count from, the page that registered it, its own paper wallet if it has one, and two switches set BY HAND:
//   status  "running" | "stopped". Stopped = the owner stopped it: shown as Stopped, never live. No job sets it. The switch
//           also ends its paper trading: the brain opens nothing new for it (registeredReadLive.mjs) and the hourly setup job
//           takes its house run off the run list once it is flat (housePaperSetup.mjs). Its record stays.
//   live    false until the owner turns it on in a reviewed PR. The ONE switch the paid feed, the house caller and
//           live-plan signing open on (`isLive`). Nothing measured here can turn it on, and turning it on places no order.
// There is no stage, lock, verdict or badge (docs/research/open-testing-2026-12-23.md): screens print the raw record.
// `readStats` is that record as the scoreboard serves it. Display + bookkeeping only: nothing here trades.

import { PAPER_WALLET_RECORDS } from "./pipelineRecords.mjs";

export const READ_STATUSES = Object.freeze(["running", "stopped"]);

// The size of the first sample a paper agent is read against (a user's own paper card, the execution gap's medians, the
// signed paper pages). Not a gate on any registered read.
export const PAPER_MIN_TRADES = 30;

// level_reclaim's paper wallet: set up by borst 2026-11-05 via the hidden link (/lab?tab=agent&deploy=level-reclaim-paper,
// LEVEL_RECLAIM_PAPER_CONFIG, a fresh wallet). Its record is the read's own.
const LEVEL_RECLAIM_PAPER_WALLET = "0x95e26E980e300C34360933b849457F42c6Bd7622";
// oi_div_reversal_4h's paper wallet: set up by borst 2026-11-13 (19:35 UTC) via the hidden link
// (/lab?tab=agent&deploy=oi-div-4h-paper, OI_DIV_4H_PAPER_CONFIG, a fresh wallet; app/lib/oiDivReversal.mjs).
const OI_DIV_4H_PAPER_WALLET = "0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD";

// Each registration: the scoreboard axis that IS the rule (frozen in code), the side it trades,
// the moment from which its events count (always in the future when written, so nothing counted
// was seen first), the doc that registered it, whether it gets a holdout line and a graded-exit
// line, its own paper wallet if it has one, and its two hand-set switches (status, live).
const CODED_READS = Object.freeze([
  Object.freeze({
    axis: "rsi_reset_deep",
    side: "LONG",
    registeredAt: "2026-10-17T00:00:00Z",
    doc: "docs/research/rsi-reset-deep-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "level_reclaim_tight",
    side: "BOTH",
    registeredAt: "2026-11-08T00:00:00Z",
    doc: "docs/research/level-reclaim-tight-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "bb_rsi_momentum",
    side: "BOTH",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/scanner-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "oi_div_reversal_4h_long",
    side: "LONG",
    registeredAt: "2026-11-17T00:00:00Z",
    doc: "docs/research/one-sided-reads-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "or_squeeze_break",
    side: "BOTH",
    registeredAt: "2026-12-01T00:00:00Z",
    doc: "docs/research/batch6-or-squeeze-break-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "spot_buys_crowded_perp",
    side: "BOTH",
    registeredAt: "2026-12-08T00:00:00Z",
    doc: "docs/research/batch7-spot-buys-crowded-perp-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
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
    status: "running",
    live: false,
  }),
  // Batch 14 (batch14-xs-regime-momo-prereg.md, borst's go 2026-12-23, paper only, no signature needed: open-observatory.md):
  // with BTC's 4h trend up, the strongest coins vs BTC bought on a dip; with it down, the weakest sold on a bounce.
  // STOPPED 2026-12-24 (borst): it ranks all ten coins against BTC or nothing, and Orderly delisted WLD on 2026-12-23 08:00
  // UTC, so it can never fire again. Not replaced by a 10-coin version.
  Object.freeze({
    axis: "xs_regime_momo",
    side: "BOTH",
    registeredAt: "2026-12-24T00:00:00Z",
    doc: "docs/research/batch14-xs-regime-momo-prereg.md",
    holdout: true,
    gradedExit: true,
    paperWallet: null,
    status: "stopped",
    live: false,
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
    status: "running",
    live: false,
  }),
  // borst 2026-12-23 (quiet-reclaim.md): level_reclaim_tight's rule and the house exit, both unchanged, on BTC, ETH and SOL
  // only (readCoins.mjs). Paper only. No holdout line: none of its three coins is a holdout coin.
  Object.freeze({
    axis: "quiet_reclaim",
    side: "BOTH",
    registeredAt: "2026-12-25T00:00:00Z",
    doc: "docs/research/quiet-reclaim.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  // borst 2027-01-01 (quiet-runner.md): quiet_reclaim's signals on the runner exit (half off at 2R, the stop to break-even, the
  // rest to 5R), one strategy per coin so each has its own record. Paper and Dry run only. quiet_reclaim itself is unchanged.
  Object.freeze({
    axis: "quiet_runner_btc",
    side: "BOTH",
    registeredAt: "2027-01-03T00:00:00Z",
    doc: "docs/research/quiet-runner.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "quiet_runner_eth",
    side: "BOTH",
    registeredAt: "2027-01-03T00:00:00Z",
    doc: "docs/research/quiet-runner.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "quiet_runner_sol",
    side: "BOTH",
    registeredAt: "2027-01-03T00:00:00Z",
    doc: "docs/research/quiet-runner.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  // borst 2027-01-01 (slow-trend.md): the daily majority of 28, 60 and 120 days on raw 00:00 UTC closes, a 5× ATR stop, no
  // target, closed when the vote changes or after 7 days. One strategy per coin. Paper and Dry run only. It starts flat and at
  // zero on `registeredAt` (slowTrend.mjs TREND_START_MS, pinned equal).
  Object.freeze({
    axis: "slow_trend_btc",
    side: "BOTH",
    registeredAt: "2027-01-04T00:00:00Z",
    doc: "docs/research/slow-trend.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "slow_trend_eth",
    side: "BOTH",
    registeredAt: "2027-01-04T00:00:00Z",
    doc: "docs/research/slow-trend.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
  Object.freeze({
    axis: "slow_trend_sol",
    side: "BOTH",
    registeredAt: "2027-01-04T00:00:00Z",
    doc: "docs/research/slow-trend.md",
    holdout: false,
    gradedExit: true,
    paperWallet: null,
    status: "running",
    live: false,
  }),
]);

// A paper wallet the owner registered with a signature (paperClaim.mjs), written into git by the watcher
// (pipelineRecords.mjs). A wallet named in the code above always wins.
export const REGISTERED_READS = Object.freeze(CODED_READS.map((r) => (r.paperWallet || !PAPER_WALLET_RECORDS[r.axis]?.wallet
  ? r : Object.freeze({ ...r, paperWallet: PAPER_WALLET_RECORDS[r.axis].wallet }))));

export const registeredMs = (reg) => Date.parse(reg.registeredAt);
export const registrationFor = (axis) => REGISTERED_READS.find((r) => r.axis === axis) || null;
/** Did the owner stop this strategy? */
export const isStopped = (axis) => registrationFor(axis)?.status === "stopped";

/**
 * Whether a read may be sold, posted by its house caller or signed for a live plan: registered, running, and switched
 * live by hand. Everything else is false, an unknown name included. Fails closed.
 * @param {string} axis
 * @param {ReadonlyArray<{ axis: string, status?: string, live?: boolean }>} [reads] tests only
 */
export function isLive(axis, reads = REGISTERED_READS) {
  const r = reads.find((x) => x.axis === axis);
  return !!r && r.status === "running" && r.live === true;
}

// A one-sided read is compared with random entries on its side; a two-sided read ("BOTH") on the pooled result (longs and
// shorts together, each still re-drawn on its own side), with the per-side split shown beside it.
const sideOf = (random, side) => (side === "BOTH" ? random?.pooled : random?.bySide?.[side]) || null;
const pct = (b) => (b && Number.isFinite(b.pctBeaten) ? b.pctBeaten : null);

/**
 * A read's record on new data (events after `registeredAt`), as plain numbers. No bar, no verdict.
 * @param reg      a REGISTERED_READS entry
 * @param oos      the scoreboard row for this axis graded on out-of-sample events only (main card)
 * @param holdout  the holdout line's row for this axis, out-of-sample events only (or null)
 */
export function readStats(reg, oos, holdout) {
  const r = oos?.r || { samples: 0, meanR: 0 };
  const hr = holdout?.r || { samples: 0, meanR: 0 };
  const ex = oos?.exitGraded || null;
  return {
    events: r.samples, meanR: r.meanR, hitRate: r.samples && Number.isFinite(r.hitRate) ? r.hitRate : null, beatsRandomPct: pct(sideOf(oos?.random, reg.side)),
    holdoutEvents: hr.samples, holdoutMeanR: hr.meanR, holdoutBeatsRandomPct: pct(sideOf(holdout?.random, reg.side)),
    exitTrades: ex ? ex.samples : 0, exitNetBps: ex ? ex.netBps : null,
    bets: oos?.bets ? { days: oos.bets.days, pct: oos.bets.pct } : null, // /proof's Vs random: separate bets + % of random tries beaten (separateBets.mjs); a one-sided read fires on its side only
  };
}
