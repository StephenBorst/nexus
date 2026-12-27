// ── Dry run (borst 2026-12-26, Agent Tier 2 #2): the live path, with nothing sent ─────────────────────────────────────────
// A dry run agent goes through every check a live one does (its markets, the waiting order, the daily limits, the size that fits
// the day, the real order book, the stop against liquidation) and stops right before the first thing exec would send to Orderly.
// What it would have opened and closed goes in the skip log (skipLog.mjs). It isn't Paper: paper skips the live checks, and its
// trades are a record. A dry run has no record, and no trading key is ever opened for it.
//
// Where it can't match live, it says so: with no key it can't see the wallet's balance or what is open there, so the liquidation
// check assumes the account holds only that trade's margin.
// Pure; shared by exec, lab-api and the Lab. Tests: dryRun.test.mjs; on the deployed worker in nexus-agent-exec/dryRun.test.mjs.

export const DRY_RUN = "dry_run";
export const DRY_RUN_LABEL = "Dry run";

/** Any spelling of it counts: a mistyped "DRY_RUN" must never be taken for a live mode. */
export const isDryRunMode = (mode) => typeof mode === "string" && /^\s*dry[\s_-]?run\s*$/i.test(mode);
export const isDryRun = (config) => isDryRunMode(config?.mode);
/** No order ever leaves for these two, so no trading key and no go-live confirmation. A missing mode is not one of them. */
export const placesNoOrders = (mode) => mode === "PAPER" || isDryRunMode(mode);
/** The mode as stored: one spelling. Anything else is left exactly as it came. */
export const storedMode = (mode) => (isDryRunMode(mode) ? DRY_RUN : mode);

const LABELS = { PAPER: "Paper", ASSISTED: "Assisted", AUTONOMOUS: "Autonomous" };
/** For a screen: never the stored word. */
export const modeLabel = (mode) => (isDryRunMode(mode) ? DRY_RUN_LABEL : LABELS[mode] ?? LABELS.PAPER);

export const DRY_RUN_DESC = "Every live check on real prices. No orders. No key.";
export const DRY_RUN_LINE = "Dry run: it makes every live check on real prices and places no orders.";
export const DRY_RUN_NOTE = "Your settings run through the same checks a live agent does, on the real order book. Nothing is sent to Orderly and no trading key is used. What it would have opened, closed or skipped is in the log.";
/** Under a strategy, exit or size rule that isn't open for real money (liveArming.mjs paperAndDryOnly): it runs here all the same. */
export const PAPER_AND_DRY_NOTE = "Paper & Dry run only. Live not enabled yet.";
export const DRY_RUN_LIMITS = "It can’t see your balance or other open positions, so each trade is checked as if the account held only its margin.";

// ── The day's counts ──────────────────────────────────────────────────────────────────────────────────────────────────────
// The daily limits count what the agent closed. A dry run's made-up profit must never give a live agent more room, nor its losses
// less, so the real counts are set aside while it runs and put back when it ends.
const DAY_KEYS = ["daily_pnl", "daily_r", "trades_today", "last_reset", "loss_streak", "cooldown_from", "cooldown_until", "cooldown_losses", "last_trade_time", "last_signal_key", "last_copy_key"];

export const dryRunStarted = (state) => !!state?.before_dry;

/** Set the real day aside and start a clean one. Changes `state`. */
export function startDryRun(state, now) {
  state.before_dry = { at: now, day: Object.fromEntries(DAY_KEYS.filter((k) => state[k] !== undefined).map((k) => [k, state[k]])) };
  for (const k of DAY_KEYS) delete state[k];
  Object.assign(state, { daily_pnl: 0, daily_r: 0, trades_today: 0, last_reset: now, last_skip: null });
}

/** The real day comes back, and a dry position still open goes (it never existed anywhere else). Changes `state`; returns that position or null. */
export function endDryRun(state) {
  const pos = state.current_position?.dry ? state.current_position : null;
  if (pos) state.current_position = null;
  if (state.before_dry) {
    for (const k of DAY_KEYS) delete state[k];
    Object.assign(state, state.before_dry.day, { last_skip: null });
    delete state.before_dry;
  }
  return pos;
}
