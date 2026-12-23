// ── Simple | Pro on the Trade page (borst 2026-12-23, PR 1 of the /perp redesign) ───────────────────────────────────
// Pro = Orderly's whole trading page, exactly as it was. Simple = one header row, our own candle chart, your positions.
// This PR: Pro stays what everyone opens on; Simple is a tap, remembered on this device. Pure, tested (tradeMode.test.mjs).

export const TRADE_MODE_KEY = "nx_trade_mode_v1";
export const TRADE_MODES = Object.freeze([{ id: "simple", label: "Simple" }, { id: "pro", label: "Pro" }]);
export const DEFAULT_TRADE_MODE = "pro";

/** @returns {"simple" | "pro"} what this device last picked; anything else = the default. */
export const tradeModeOf = (stored) => (stored === "simple" || stored === "pro" ? stored : DEFAULT_TRADE_MODE);

/** @returns {"simple" | "pro"} blocked storage = the default, never a throw. */
export function readTradeMode(storage) {
  try { return tradeModeOf((storage ?? globalThis.localStorage)?.getItem(TRADE_MODE_KEY)); } catch { return DEFAULT_TRADE_MODE; }
}
