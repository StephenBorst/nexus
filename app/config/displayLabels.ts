/**
 * Shared plain-English display-label dictionary & formatting helpers.
 * Single source of truth for UI display labels across Lab, Proof, and Intel.
 */

/** Known catalyst & event slug display names */
export const EVENT_SLUG_LABELS: Record<string, string> = {
  macro_window: "Macro window",
  weekend_drift: "Weekend drift",
  session_open: "Session open",  session_fade: "Session fade",  vol_expansion: "Volatility expansion",  liquidity_sweep: "Liquidity sweep",  basis_dislocation: "Basis dislocation",  funding_extreme: "Funding extreme",};

/**
 * Format a catalyst or event slug into clean plain-English display text.
 * Falls back to replacing underscores with spaces and capitalizing the first character.
 */
export function cleanEventSlug(s?: string | null): string {
  if (!s) return "";
  return EVENT_SLUG_LABELS[s] || s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Known agent signal modes to human-readable title-cased labels */
export const SIGNAL_MODE_LABELS: Record<string, string> = {
  MOMENTUM: "Momentum",
  MEAN_REVERSION: "Mean Reversion",
  BREAKOUT: "Breakout",
  TREND_FOLLOWING: "Trend Following",
  CROSSOVER: "Crossover",
  VOLATILITY: "Volatility",
};

/**
 * Format an agent signal mode (e.g. MOMENTUM, MEAN_REVERSION) into human-readable display title.
 * Falls back to title-casing the lowercased, space-separated string.
 */
export function humanSignalMode(mode?: string | null): string {
  if (!mode) return "";
  return SIGNAL_MODE_LABELS[mode] || mode.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
