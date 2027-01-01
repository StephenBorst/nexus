// ── What each read is, in one plain sentence, and its label split for display (signalCard.test.mjs) ───────────────────

// What each read IS — a plain description of the rule, never how good it is (the grade says
// that, and the grade moves; a sentence praising a read would go stale the day it slips).
export const AXIS_BLURB = {
  basis_x_cvd: "Buys the widest perp discount only when aggressor flow agrees in the same hour.",
  basis_extreme: "Fades an extreme perp premium or discount to spot.",
  basis_dev: "Fades basis when it strays far from its own usual level, on either side.",
  basis_dev_x_cvd: "The two-sided basis read, taken only when aggressor flow agrees.",
  basis_x_smart: "Basis extreme, taken only when smart-money positioning agrees.",
  basis_x_liqflush: "Basis extreme, timed to a liquidation flush.",
  rsi_reset_deep: "Buys an RSI pullback under 45 while the broader trend stays up.",
  rsi_reset_trend: "An RSI reset that holds, taken only in an up-trend regime.",
  rsi_reset_held: "Buys an RSI reset that holds above 45 in an uptrend.",
  smart_follow: "Takes the side the most profitable accounts are positioned on.",
  smart_fade: "Funding fade, taken only when smart money agrees.",
  funding_fade: "Fades extreme funding. The old flagship, kept as the baseline.",
  cvd_divergence: "Price and aggressor flow disagree; takes the flow's side.",
  liq_flush: "Fades the move after a burst of liquidations.",
  rs_value_pullback: "Relative-strength leaders pulling back to value. Proxy inputs.",
  rs_value_pullback_rsi: "The value pullback, with RSI at 45 or higher. Proxy inputs.",
  rs_value_pullback_candle: "Relative-strength leaders pulling back to weekly VWAP. Real candles.",
  rs_value_pullback_candle_rsi: "The VWAP pullback, with RSI at 45 or higher. Real candles.",
  rs_value_pullback_rotation: "The VWAP pullback, vetoed unless volume rotates in.",
  level_reclaim: "Price sweeps the prior day's high or low, then closes back inside. Fades the sweep.",
  oi_div_reversal: "A big 24h move while open interest falls. Fades it.",
  oi_div_reversal_4h: "A big 4h move while open interest falls. Fades it.",
  oi_coil_break: "Open interest builds while price goes nowhere. Follows the break out of the range.",
  session_momentum: "A bigger-than-usual NY open move (13–15 UTC). Goes with it.",
  session_fade: "The same bigger-than-usual NY open move (13–15 UTC). Bets against it.",
  level_reclaim_tight: "The prior-day sweep and reclaim, taken only when the coin is calmer than usual.",
  quiet_reclaim: "Price breaks yesterday’s high or low, then closes back inside while the coin is calm. Fades the break.",
  quiet_runner_btc: "Quiet reclaim on BTC only. Half off at 2R with the stop to break-even, the rest runs to 5R.",
  quiet_runner_eth: "Quiet reclaim on ETH only. Half off at 2R with the stop to break-even, the rest runs to 5R.",
  quiet_runner_sol: "Quiet reclaim on SOL only. Half off at 2R with the stop to break-even, the rest runs to 5R.",
  slow_trend_btc: "BTC’s daily close against 28, 60 and 120 days ago. Two of three set the side, a week at a time.",
  slow_trend_eth: "ETH’s daily close against 28, 60 and 120 days ago. Two of three set the side, a week at a time.",
  slow_trend_sol: "SOL’s daily close against 28, 60 and 120 days ago. Two of three set the side, a week at a time.",
  spot_absorb: "Perps push price one way while spot trades the other and open interest is flat. Goes with spot.",
  confluence_follow: "Funding and OI agree on a fade. Goes the other way, with the crowd.",
};

// "RSI reset <45 (uptrend)" → { main: "RSI reset <45", aside: "(uptrend)" }. Only a trailing
// parenthetical is split off; a label with none (or with text after it) stays whole.
export function splitLabel(label) {
  const s = String(label || "");
  const m = s.match(/^(.*\S)\s+(\([^()]*\))$/);
  return m ? { main: m[1], aside: m[2] } : { main: s, aside: "" };
}
