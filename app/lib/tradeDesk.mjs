// ── Perps | Spot inside the Trade tab (borst 2026-12-24) ────────────────────────────────
// The phone dock's Trade tab holds both desks. A tap opens straight on the one this device chose to open first, never on a
// screen that asks. Switching desks is only navigation; what opens first changes only on its own button (TradeDeskSwitch.tsx).
// Simple | Pro (tradeMode.mjs) belongs to Perps alone. Pure, tested (tradeDesk.test.mjs).

export const TRADE_DESK_KEY = "nx_trade_desk_v1";
export const TRADE_DESKS = Object.freeze([
  Object.freeze({ id: "perps", label: "Perps", first: "Perps first" }),
  Object.freeze({ id: "spot", label: "Spot", first: "Spot first" }),
]);
export const DEFAULT_TRADE_DESK = "perps";
export const SPOT_HREF = "/token";

/** @returns {"perps" | "spot"} what this device opens first; anything else = Perps. */
export const tradeDeskOf = (stored) => (stored === "spot" || stored === "perps" ? stored : DEFAULT_TRADE_DESK);

/** @returns {"perps" | "spot"} */
export const otherDesk = (desk) => (tradeDeskOf(desk) === "spot" ? "perps" : "spot");

/** @returns {"perps" | "spot"} blocked storage = the default, never a throw. */
export function readTradeDesk(storage) {
  try { return tradeDeskOf((storage ?? globalThis.localStorage)?.getItem(TRADE_DESK_KEY)); } catch { return DEFAULT_TRADE_DESK; }
}

/** Remember what opens first. Blocked storage = it lasts for this visit only. */
export function saveTradeDesk(desk, storage) {
  try { (storage ?? globalThis.localStorage)?.setItem(TRADE_DESK_KEY, tradeDeskOf(desk)); } catch { /* storage blocked */ }
}
