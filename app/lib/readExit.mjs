// ── Which exit each registered read trades (2026-12-23) ────────────────────────────────────────────────────────────────
// Every read trades and is graded on the house contract (R_CONTRACT: stop 1.2× H4 ATR-14, target 1.5R, 168h) unless it is
// named here. The exit is part of the rule: it is fixed on the read's own page before its first event counts, and a read
// already registered never moves to another one. A read's R, its random entries, its paper run and its 30-trade random check
// all take their exit from here, so no read is compared with random trades on an exit it doesn't trade.
// Pure; tested: readExit.test.mjs.
import { GRADED_EXIT, GRADED_EXIT_SNAP, GRADED_EXIT_RUNNER, GRADED_EXIT_TREND, GRADED_CONTRACTS } from "./gradedExit.mjs";
import { fullWinR, leastWinR } from "./rContract.mjs";

export const READ_EXITS = Object.freeze({
  oi_flush_snap: GRADED_EXIT_SNAP,
  quiet_runner_btc: GRADED_EXIT_RUNNER, quiet_runner_eth: GRADED_EXIT_RUNNER, quiet_runner_sol: GRADED_EXIT_RUNNER,
  slow_trend_btc: GRADED_EXIT_TREND, slow_trend_eth: GRADED_EXIT_TREND, slow_trend_sol: GRADED_EXIT_TREND,
});

/** The read's `exitContract` key. Anything not listed (an older read, a preset, a yardstick bot) = the house contract. */
export const exitKeyOfRead = (read) => (typeof read === "string" && Object.hasOwn(READ_EXITS, read) ? READ_EXITS[read] : GRADED_EXIT);
/** Its numbers: { atrMult, rMultiple, maxHoldH }. */
export const contractOfRead = (read) => GRADED_CONTRACTS[exitKeyOfRead(read)];
/** Does it trade an exit of its own? */
export const hasOwnExit = (read) => exitKeyOfRead(read) !== GRADED_EXIT;
/** The win rate that breaks even on a contract, before costs and time stops: 1.5R → 40, 0.75R → 57. On the runner exit a win
 *  pays 1R to 3.5R, so this is the rate its SMALLEST win needs (50): the most it can ever need. null = no target, no such rate. */
export const breakEvenPctOf = (contract) => (leastWinR(contract) === null ? null : Math.round(100 / (1 + leastWinR(contract))));
/** "stop 1.2× the 4h ATR, target 0.75R, time stop 24h" */
export const contractWords = (c) => `stop ${c.atrMult}× the 4h ATR, ${c.turn ? "no target, out when the daily trend turns" : c.halfAtR > 0
  ? `half off at ${c.halfAtR}R with the stop then at break-even, the rest at ${c.rMultiple}R` : `target ${c.rMultiple}R`}, time stop ${c.maxHoldH}h`;
/** One plain line for a read on an exit of its own, else null (the screens already state the house contract). */
export const ownExitLine = (read) => {
  if (!hasOwnExit(read)) return null;
  const c = contractOfRead(read);
  if (c.turn) return `Trades its own exit: ${contractWords(c)}. A win has no fixed size, so no one win rate breaks even.`;
  return `Trades its own exit: ${contractWords(c)}. ${c.halfAtR > 0
    ? `A win pays ${leastWinR(c)}R to ${fullWinR(c)}R, so the wins it needs depend on how far the second half runs.`
    : `A win pays ${c.rMultiple}R, so it needs about ${breakEvenPctOf(c)}% wins to break even.`}`;
};
