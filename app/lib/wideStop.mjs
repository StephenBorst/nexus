// ── The wide stop: what the signed page fixes (docs/research/exit-wide-stop-prereg.md, signed by borst 2026-12-11) ───
// One copy of the page's fixed facts, read by the Part 1 grader (workers/nexus-lab-api/wideStopPart1.mjs), the wide house
// runs and /proof. exitWideStop.test.mjs pins each one to the page; a changed number = a new page under a new name.

export const WIDE_STOP_DOC = "docs/research/exit-wide-stop-prereg.md";
// Part 1 counts from here (or from a read's own registration if later). Events before it never count.
export const WIDE_STOP_FROM = "2026-12-13T00:00:00Z";
export const WIDE_STOP_FROM_MS = Date.parse(WIDE_STOP_FROM);
// Fees on both contracts, taker, each side.
export const WIDE_STOP_FEE_BPS = 2.5;
// The 27 reads registered at signing, in the page's order. None is added later: a later read needs its own page.
export const WIDE_STOP_READS = Object.freeze([
  "rsi_reset_deep", "level_reclaim", "oi_div_reversal", "session_momentum", "confluence_follow", "oi_div_reversal_4h",
  "oi_coil_break", "session_fade", "level_reclaim_tight", "spot_absorb", "btc_lead_lag", "funding_basis_split",
  "smart_consensus_2x", "shelf_breakdown_short", "bb_rsi_momentum", "session_fade_short", "oi_div_reversal_4h_long",
  "oi_trend_confirm", "or_squeeze_break", "btc_lead_lag_short", "spot_lead_basis", "spot_buys_crowded_perp",
  "session_momentum_down_extreme", "session_fade_up_normal", "disbelief_squeeze_long", "liquidation_flush_absorb",
  "sfp_oi_trap",
]);
// Rule 4 of Part 1, said wherever the numbers are shown.
export const WIDE_PART1_LINE = "The same events measured on both stops. This decides nothing and has no bar: a difference here is not an edge.";
