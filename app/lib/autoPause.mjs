// The agent pauses itself after 2 forced closes in 24 hours (borst 2026-12-24). A forced close = a live position exec closed
// because no stop would rest on Orderly (reason NO_STOP). One can be bad luck; two means something is wrong with the account,
// the market or Orderly, and every new entry would pay fees to find out again. exec switches the agent off the moment the
// second one is flat (never while a position is open), and only its owner turns it back on, through the same go-live
// confirmation as any stopped agent. The count is kept, so a third inside the same 24 hours pauses it again at once.
// Pure; exec applies it (closePosition), the Agent tab reads the words (agentStory.mjs). Tests: autoPause.test.mjs.

export const FORCED_CLOSE_REASON = "NO_STOP";
export const FORCED_CLOSE_LIMIT = 2;
export const FORCED_CLOSE_WINDOW_MS = 24 * 3600_000;

/** The state after a forced close that is confirmed flat: the times still inside the window, and the pause if it's due. */
export function afterForcedClose(state, at) {
  const kept = (Array.isArray(state?.forced_closes) ? state.forced_closes : []).filter((t) => Number.isFinite(t) && t <= at && at - t < FORCED_CLOSE_WINDOW_MS);
  const forced_closes = [...kept, at].slice(-10);
  return forced_closes.length >= FORCED_CLOSE_LIMIT
    ? { forced_closes, active: false, auto_pause: { at, reason: "forced_closes", count: forced_closes.length } }
    : { forced_closes };
}

/** What the Agent tab says about an agent that paused itself, else null (a running agent is never "paused"). */
export function autoPauseLine(state) {
  const p = state?.auto_pause;
  if (state?.active || !(Number(p?.at) > 0)) return null;
  const when = new Date(p.at).toISOString();
  return `Paused itself ${when.slice(0, 10)} at ${when.slice(11, 16)} UTC: ${p.count} positions in 24 hours had to be closed because no stop would rest on Orderly. Nothing opens until you activate it again.`;
}
