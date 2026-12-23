// ── Simple | Pro on the Trade page (borst 2026-12-23) ───────────────────────────────────
// Simple = one header row, our own candle chart, the ticket, your positions and open orders. Pro = Orderly's whole trading page.
// Simple is what a device opens on until it picks Pro with the switch; the pick is remembered. Pure, tested (tradeMode.test.mjs).

export const TRADE_MODE_KEY = "nx_trade_mode_v1";
export const TRADE_MODES = Object.freeze([{ id: "simple", label: "Simple" }, { id: "pro", label: "Pro" }]);
export const DEFAULT_TRADE_MODE = "simple";

/** @returns {"simple" | "pro"} what this device last picked; anything else = the default. */
export const tradeModeOf = (stored) => (stored === "simple" || stored === "pro" ? stored : DEFAULT_TRADE_MODE);

/** @returns {"simple" | "pro"} blocked storage = the default, never a throw. */
export function readTradeMode(storage) {
  try { return tradeModeOf((storage ?? globalThis.localStorage)?.getItem(TRADE_MODE_KEY)); } catch { return DEFAULT_TRADE_MODE; }
}
