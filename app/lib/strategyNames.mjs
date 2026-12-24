// Short names for the registered strategies, for screens where the rule's full sentence doesn't fit (borst 2026-12-24:
// the coin drawer's PAPER RUNS and PAPER HISTORY, and the paper toasts). The board's own label stays the full name (`fullName`, a row's tooltip
// and its paper page). Display only. A new registration adds its line here (strategyNames.test.mjs).
const SHORT = Object.freeze({
  rsi_reset_deep: "RSI reset",
  level_reclaim: "Level reclaim",
  level_reclaim_tight: "Level reclaim tight",
  quiet_reclaim: "Quiet reclaim",
  oi_div_reversal: "OI divergence 24h",
  oi_div_reversal_4h: "OI divergence 4h",
  oi_div_reversal_4h_long: "OI divergence 4h long",
  session_momentum: "NY open drive",
  session_momentum_down_extreme: "NY open drive, BTC down",
  session_fade: "NY open fade",
  session_fade_short: "NY open fade short",
  session_fade_up_normal: "NY open fade, BTC up",
  confluence_follow: "Confluence follow",
  oi_coil_break: "OI coil break",
  oi_coil_break_v2: "OI coil break v2",
  oi_coil_break_okx: "OI coil break OKX",
  oi_trend_confirm: "OI trend confirm",
  oi_flush_snap: "OI flush snap",
  spot_absorb: "Spot absorb",
  spot_lead_basis: "Spot leads perp",
  spot_buys_crowded_perp: "Spot vs crowded perp",
  btc_lead_lag: "BTC lead-lag",
  btc_lead_lag_short: "BTC lead-lag short",
  funding_basis_split: "Funding vs basis",
  basis_relative_fade: "Relative basis fade",
  smart_consensus_2x: "Smart money 2x",
  shelf_breakdown_short: "Shelf breakdown",
  bb_rsi_momentum: "BB + RSI momentum",
  or_squeeze_break: "Opening range break",
  disbelief_squeeze_long: "Disbelief squeeze",
  liquidation_flush_absorb: "Liquidation flush",
  sfp_oi_trap: "Failed sweep trap",
  relative_reversal: "Relative reversal",
  range_z_fade: "Range fade",
  xs_regime_momo: "Relative momentum",
});

/** The longest a short name may be: it shares one 360 px row with a W-L count and a net R. */
export const SHORT_NAME_MAX = 24;

/** A strategy's short name; one with none keeps the name it came with. */
export const shortName = (axis, name = "") => (Object.hasOwn(SHORT, axis) ? SHORT[axis] : name || axis);
