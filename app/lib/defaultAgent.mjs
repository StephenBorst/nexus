// ── What a new agent starts on (borst 2027-01-01) ────────────────────────────────────────────────────────────────────
// Quiet reclaim on paper, at the exact config its own public run trades (BTC, ETH, SOL; the house exit). Before: the Basis ×
// CVD Stack, whose order-flow feed is the last 100 trades once an hour. Only an agent with nothing saved starts here: a
// saved agent loads its own config, whole, and is never touched.
//
// The old default did a second job: it filled the fields that a style, a preset, a sweep row, a copied or saved strategy or
// a hand-off from another screen leaves out. Those fields must not come from a registered strategy: its exit contract holds
// 168h and refuses any other hold, it fires on three coins only, and its caps are wide on purpose ($1,000 and 24 trades a day,
// so the record is never cut short). So the gaps are still filled from the plain config (types.ts PLAIN_CONFIG, the old
// default, unchanged), and a tap that picks another strategy steps off this one first (`stepOff`).
// Pure; tested: defaultAgent.test.mjs.
import { shelfConfig } from "./strategyShelf.mjs";

export const DEFAULT_STRATEGY = "quiet_reclaim";

/** Its exact paper config, or null if the owner has stopped it (then a new agent starts on the plain config). */
export const defaultStrategyConfig = () => shelfConfig({ kind: "read", id: DEFAULT_STRATEGY });

/** Is this config the default strategy as registered (not a fork of it, not another exit)? */
export const onDefaultStrategy = (c) =>
  c?.signalMode === "REGISTERED_READ" && c.read === DEFAULT_STRATEGY && c.exitContract === defaultStrategyConfig()?.exitContract && !c.fork && !c.forkExit;

// What the owner picked stays; everything that belongs to the strategy comes from the plain config.
const KEPT = Object.freeze(["mode", "symbols", "capitalPerTrade"]);

/**
 * The config a tap that picks something else starts from. On the default strategy: the plain config, with the owner's own
 * mode, coins and margin. On anything else: the same object, untouched.
 */
export function stepOff(config, plain) {
  if (!onDefaultStrategy(config)) return config;
  const { read: _read, exitContract: _exit, riskPerTradeUsd: _risk, maxDailyLossR: _stopR, ...rest } = config;
  return { ...rest, ...plain, ...Object.fromEntries(KEPT.filter((k) => config[k] !== undefined).map((k) => [k, config[k]])) };
}
