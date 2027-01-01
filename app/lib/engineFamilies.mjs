// ── Which kind of bot each read is (open observatory, step 2, 2026-12-22) ───────────────────────────────────────────
// Every registered read sits in exactly ONE family (test-pinned: a new registration fails until it is placed here). A
// family is a style of trade, so the market can be read by style: which one is it paying right now? A label only: it
// changes no rule, no stage and no trade. Agreement is counted in families, never in bots (docs/research/open-observatory.md).
//
// session_momentum and session_fade take the same moment on opposite sides: one family (that page says so).

export const FAMILIES = Object.freeze([
  Object.freeze({ key: "momentum", name: "Momentum", what: "Goes with a move, a leader coin or the tracked wallets.",
    reads: Object.freeze(["confluence_follow", "bb_rsi_momentum", "oi_trend_confirm", "btc_lead_lag", "btc_lead_lag_short", "smart_consensus_2x", "xs_regime_momo", "slow_trend_btc", "slow_trend_eth", "slow_trend_sol"]) }),
  Object.freeze({ key: "breakout", name: "Breakout", what: "Trades the break out of a coil, a shelf or a 24h high.",
    reads: Object.freeze(["oi_coil_break", "oi_coil_break_v2", "oi_coil_break_okx", "shelf_breakdown_short", "disbelief_squeeze_long"]) }),
  Object.freeze({ key: "bounce", name: "Bounce", what: "Fades a stretched move back toward normal.",
    reads: Object.freeze(["rsi_reset_deep", "level_reclaim", "level_reclaim_tight", "quiet_reclaim", "quiet_runner_btc", "quiet_runner_eth", "quiet_runner_sol", "oi_div_reversal", "oi_div_reversal_4h", "oi_div_reversal_4h_long", "relative_reversal", "range_z_fade"]) }),
  Object.freeze({ key: "washout", name: "Washout", what: "Trades the snap back after forced selling or a swept high or low.",
    reads: Object.freeze(["liquidation_flush_absorb", "sfp_oi_trap", "oi_flush_snap"]) }),
  Object.freeze({ key: "funding", name: "Funding & basis", what: "Trades spot against perps: funding, the price gap, who is buying where.",
    reads: Object.freeze(["funding_basis_split", "spot_lead_basis", "spot_absorb", "spot_buys_crowded_perp", "basis_relative_fade"]) }),
  Object.freeze({ key: "session", name: "Session", what: "Trades a set hour of the day, with the opening move or against it.",
    reads: Object.freeze(["session_momentum", "session_momentum_down_extreme", "session_fade", "session_fade_short", "session_fade_up_normal", "or_squeeze_break"]) }),
]);

const BY_READ = new Map(FAMILIES.flatMap((f) => f.reads.map((r) => [r, f.key])));
/** Strategies that are in a trade nearly all the time. Agreement is about families that moved on the same coin and side together; one
 *  that always holds a side would make almost any other strategy's trade an "agreement". So they are never counted in it: not on
 *  /proof, and not by the family-agreement strategy, whose record would change with them (docs/research/slow-trend.md). */
export const NEVER_AGREES = Object.freeze(["slow_trend_btc", "slow_trend_eth", "slow_trend_sol"]);
/** The family key of a read, or null for one not placed. */
export const familyOf = (axis) => BY_READ.get(axis) ?? null;
