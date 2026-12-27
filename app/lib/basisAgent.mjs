// Basis fade in the fork sheet and in Ask Nexus (borst 2026-12-27). It isn't a registered strategy: it is one of the agent's own
// modes, so it has no public run to compare with, its exits are fixed % ones, and only its coins and size can be picked.
// The numbers are the Agent tab's own two presets (config/strategyPresets.ts, pinned equal by agentDraft.test.mjs).
import { HOLDOUT_COINS, RECORDED_COINS } from "./recordedUniverse.mjs";

const SHARED = {
  signalMode: "BASIS_FADE", mode: "PAPER", symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"],
  leverage: 5, capitalPerTrade: 50, tpPercent: 2.5, slPercent: 2, maxHoldHours: 12, maxTradesPerDay: 3, maxDailyLossUsdc: 10,
  // loaded over another agent's settings: none of its exits or filters may stay behind
  takeProfits: [], trailingStopPct: 0, breakevenTriggerPct: 0, volTargetPct: 0, dcaEnabled: false, volScaledStops: false,
  invertSignal: false, respectRegime: false, respectSmartMoney: false, maxSignalAgeSec: 0,
};
export const BASIS_STRATEGIES = Object.freeze({
  basis_fade: Object.freeze({ name: "Basis fade", preset: "basis-extreme-fade", config: Object.freeze({ ...SHARED }) }),
  basis_cvd: Object.freeze({ name: "Basis fade + CVD", preset: "basis-cvd-stack", config: Object.freeze({ ...SHARED, basisConfirm: "CVD" }) }),
});
/** Its three, then every other coin whose basis is recorded: it can't fire on a coin without one. */
export const BASIS_COINS = Object.freeze({
  own: Object.freeze(["BTC", "ETH", "SOL"]),
  more: Object.freeze([...RECORDED_COINS, ...HOLDOUT_COINS].filter((c) => !["BTC", "ETH", "SOL"].includes(c))),
});

export const isBasisId = (id) => typeof id === "string" && Object.hasOwn(BASIS_STRATEGIES, id);
/** Which of the two an agent runs, or null. */
export const basisIdOf = (config) => (config?.signalMode !== "BASIS_FADE" || config.basisAnchor ? null : !config.basisConfirm ? "basis_fade" : config.basisConfirm === "CVD" ? "basis_cvd" : null);
/** The day's loss limit grows with the size picked: the preset's $10 is about two losing trades at its own size, and left alone
 *  it would cut a bigger trade down to almost nothing. */
export const basisDayLimit = (margin, leverage) => Math.max(10, Math.min(10_000, Math.round((SHARED.maxDailyLossUsdc * margin * leverage) / (SHARED.capitalPerTrade * SHARED.leverage))));
export const BASIS_EXIT_WORDS = `Stop ${SHARED.slPercent}%, target ${SHARED.tpPercent}%, closed after ${SHARED.maxHoldHours}h at the latest.`;
