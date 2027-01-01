// Short names for the registered strategies, for screens where the rule's full sentence doesn't fit (borst 2026-12-24:
// the coin drawer's PAPER RUNS and PAPER HISTORY, and the paper toasts). The board's own label stays the full name (`fullName`, a row's tooltip
// and its paper page). Display only. A new registration adds its line here (strategyNames.test.mjs).
const SHORT = Object.freeze({
  rsi_reset_deep: "RSI reset",
  level_reclaim: "Level reclaim",
  level_reclaim_tight: "Level reclaim tight",
  quiet_reclaim: "Quiet reclaim",
  quiet_runner_btc: "Quiet runner BTC",
  quiet_runner_eth: "Quiet runner ETH",
  quiet_runner_sol: "Quiet runner SOL",
  slow_trend_btc: "Slow trend BTC",
  slow_trend_eth: "Slow trend ETH",
  slow_trend_sol: "Slow trend SOL",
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

const MODE_LABELS = Object.freeze({
  PAPER: "Paper",
  ASSISTED: "Assisted",
  AUTONOMOUS: "Autonomous",
});

const SIGNAL_LABELS = Object.freeze({
  CONFLUENCE: "Confluence",
  FUNDING_ONLY: "Funding",
  OI_ONLY: "OI divergence",
  MOMENTUM: "Momentum",
  MEAN_REVERSION: "Mean reversion",
  BASIS_FADE: "Basis fade",
  LEVEL_RECLAIM: "Level reclaim",
  OI_DIV_4H: "OI divergence 4h",
  REGISTERED_READ: "Registered read",
  "regime-gated": "Regime filter",
});

/** Plain-English execution mode label (display only). */
export const modeLabel = (mode) => (mode && Object.hasOwn(MODE_LABELS, mode) ? MODE_LABELS[mode] : "Paper");

/** Plain-English signal mode / read label (display only). Formats registered read ids via shortName(). */
export function signalModeLabel(signalMode, read = "") {
  if (signalMode === "REGISTERED_READ" && read) return shortName(String(read));
  if (signalMode && Object.hasOwn(SIGNAL_LABELS, signalMode)) return SIGNAL_LABELS[signalMode];
  if (signalMode) return shortName(String(signalMode));
  return "—";
}

const STYLE_LABELS = Object.freeze({
  DAY: "Day",
  SWING: "Swing",
  DCA: "DCA",
  WEBHOOK: "Webhook",
  DIRECTIVE: "Directive",
  MANUAL: "Manual",
  COPY: "Copy",
  AUTOCOPY: "Autocopy",
});

/** Plain-English trade-row strategy tag (e.g. "SWING · BASIS_FADE" → "Swing · Basis fade"). */
export function formatTradeStrategy(raw) {
  if (raw == null || String(raw).trim() === "") return "—";
  return String(raw)
    .split(/\s*·\s*/)
    .map((part) => {
      const p = part.trim();
      if (!p) return "";
      const upper = p.toUpperCase();
      if (Object.hasOwn(STYLE_LABELS, upper)) return STYLE_LABELS[upper];
      if (Object.hasOwn(SIGNAL_LABELS, upper)) return SIGNAL_LABELS[upper];
      if (Object.hasOwn(SIGNAL_LABELS, p)) return SIGNAL_LABELS[p];
      if (Object.hasOwn(SHORT, p)) return SHORT[p];
      return p;
    })
    .filter(Boolean)
    .join(" · ") || "—";
}
