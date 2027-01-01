// ── Strategy identity + what a BACKTEST can actually simulate ─────────────────
// A preset is a COMPOSITION, not just a signalMode: "Regime-Gated Invert" is
// signalMode CONFLUENCE + invertSignal + vol/session conditioning. Naming a run by
// signalMode alone is worse than vague — an INVERTED config takes the OPPOSITE trade,
// so labelling it "CONFLUENCE" describes the trade we are not making. One helper,
// imported by BOTH the worker (backtest/validate notes) and the Lab card, so the label
// can never drift between server and UI.
//
// ⚠️ Pure + dependency-free (app/lib is the shared home workers already import from).

// True when a config layers conditioning gates on top of its raw signal.
function hasGates(config) {
  return !!(config.respectRegime || config.respectSmartMoney
    || (config.minVolAtrPct ?? 0) > 0 || (config.maxVolAtrPct ?? 0) > 0
    || (Array.isArray(config.tradeSessions) && config.tradeSessions.length > 0));
}

// The human name for what this config actually trades.
export function strategyLabel(config = {}) {
  // The graded exit (app/lib/gradedExit.mjs) is a different trade on the same entries — say so.
  const entry = entryLabel(config || {});
  if (config?.exitContract === "R_CONTRACT_WIDE") return `${entry} · wide stop (paper test)`;
  if (config?.exitContract === "R_CONTRACT_SNAP") return `${entry} · snap exit${config.signalMode === "REGISTERED_READ" ? "" : " (paper only)"}`;
  if (config?.exitContract === "R_CONTRACT_RUNNER") return `${entry} · runner exit (paper only)`;
  if (config?.exitContract === "R_CONTRACT_TREND") return `${entry} · trend exit (paper only)`;
  return config?.exitContract === "R_CONTRACT" ? `${entry} · house exit` : entry;
}
function entryLabel(config) {
  const mode = config.signalMode || "CONFLUENCE";
  // The basis stack reads by what it trades, matching the presets + the scoreboard rows —
  // and a filtered/inverted variant SAYS so, so a result can't be mistaken for the preset.
  if (mode === "BASIS_FADE") {
    const oneSided = config.basisConfirm === "CVD" ? "Basis × CVD Stack" : config.basisConfirm === "SMART" ? "Basis × Smart Stack" : config.basisConfirm === "LIQ" ? "Basis × Liq-Flush Stack" : "Basis Extreme Fade";
    // basisAnchor "MEAN" = the two-sided read (scoreboard basis_dev / basis_dev_x_cvd) — a different rule, named so.
    const base = config.basisAnchor === "MEAN" ? (config.basisConfirm === "CVD" ? "Two-Sided Basis × CVD Stack" : config.basisConfirm ? `Two-Sided Basis × ${config.basisConfirm} (not measured)` : "Two-Sided Basis Fade") : oneSided;
    if (config.invertSignal) return `Inverted ${base}`;
    return hasGates(config) ? `Gated ${base}` : base;
  }
  if (config.invertSignal) return hasGates(config) ? "Regime-Gated Invert" : `Inverted ${mode}`;
  return hasGates(config) ? `Gated ${mode}` : mode;
}

// Which conditioning gates the SIM honours, and which it silently ignores.
// runBacktest supplies raw.hourUtc + raw.atrPct, so SESSION and VOLATILITY gates run
// exactly as they do live. It does NOT supply a regime or a smart-money consensus
// (we have no historical series for either) and deriveSignal skips those gates when the
// argument is absent — so backtesting a respectRegime config silently tests the
// UN-gated version. maxSignalAgeSec is an exec-latency guard with no meaning in a sim.
// Surface this instead of letting a green number imply a gate that never ran.
export function backtestGateSupport(config = {}) {
  const applied = [], skipped = [];
  if (config.invertSignal) applied.push("invert");
  if (Array.isArray(config.tradeSessions) && config.tradeSessions.length > 0) applied.push("session");
  if ((config.minVolAtrPct ?? 0) > 0 || (config.maxVolAtrPct ?? 0) > 0) applied.push("volatility");
  if ((config.fundingPercentileMin ?? 0) > 0) applied.push("funding-percentile");
  // The basis confirms replay off recorded cvd:hist / sm:hist, bar by bar — simulated.
  if (config.signalMode === "BASIS_FADE" && config.basisConfirm === "CVD") applied.push("CVD confirm");
  if (config.signalMode === "BASIS_FADE" && config.basisConfirm === "SMART") applied.push("smart-money confirm");
  if (config.signalMode === "BASIS_FADE" && config.basisConfirm === "LIQ") applied.push("liq-flush confirm");
  if (config.signalMode === "BASIS_FADE" && config.basisAnchor === "MEAN") applied.push("two-sided basis");
  if (config.exitContract === "R_CONTRACT") applied.push("house exit (H4 ATR stop, 168h)");
  if (config.exitContract === "R_CONTRACT_WIDE") applied.push("wide stop (2.0× H4 ATR stop, 168h)");
  if (config.exitContract === "R_CONTRACT_SNAP") applied.push("snap exit (H4 ATR stop, 0.75R, 24h)");
  if (config.exitContract === "R_CONTRACT_RUNNER") applied.push("runner exit (H4 ATR stop, half at 2R, rest at 5R, 168h)");
  if (config.exitContract === "R_CONTRACT_TREND") applied.push("trend exit (5× H4 ATR stop, no target, 168h)");
  if (config.respectRegime) skipped.push("regime (RISK_ON/RISK_OFF tape)");
  if (config.respectSmartMoney) skipped.push("smart-money consensus");
  if ((config.maxSignalAgeSec ?? 0) > 0) skipped.push("signal-age (live latency guard)");
  return { applied, skipped };
}
