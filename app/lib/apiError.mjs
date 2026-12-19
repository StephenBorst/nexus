// Plain-English copy for the worker's catch-all error token (follow-up to #812).
// Since #812 the lab-api answers a caught error with the fixed token "internal_error" (workers/nexus-lab-api/safeError.mjs
// INTERNAL_ERROR; the wargame reply is "simulation error: internal_error"). That token is for logs and code, not for a person:
// a client that prints it says "internal_error" to a trader. This maps exactly those two and leaves every other string
// (daily_limit, below_min, a route's own hint ...) as the server sent it.
// Pure, tested (apiError.test.mjs). The Simulate wargame path keeps its own simOutcome.mjs wording.

export const INTERNAL_ERROR_COPY = "Something went wrong. Please try again.";

const INTERNAL_TOKEN = "internal_error";
const SIM_INTERNAL_PREFIX = "simulation error: internal_error";

const isInternal = (s) => s === INTERNAL_TOKEN || s.startsWith(SIM_INTERNAL_PREFIX);

/**
 * One error string, as a person should read it.
 * With a string fallback the result is always a string: raw (mapped) when it is a non-empty string, else the fallback.
 * @overload
 * @param {unknown} raw the winning string (an error code or a hint)
 * @param {string} fallback shown when raw is not a non-empty string
 * @returns {string}
 */
/**
 * Without a fallback, a non-string or empty raw comes back as it was.
 * @overload
 * @param {unknown} raw
 * @returns {unknown}
 */
/**
 * @param {unknown} raw
 * @param {string} [fallback]
 * @returns {unknown}
 */
export function friendlyError(raw, fallback) {
  if (typeof raw !== "string" || !raw.trim()) return fallback === undefined ? raw : fallback;
  return isInternal(raw.trim()) ? INTERNAL_ERROR_COPY : raw;
}

/**
 * The line for a reply body { error?, hint? }.
 * Default order is error then hint. A route that already leads with its hint passes { hintFirst: true }.
 * When the error is the internal token and a plain-English hint came with it, the hint is the better line.
 * Always a string: every result is either a string from the body or the fallback.
 * @param {{ error?: unknown, hint?: unknown } | null | undefined} d
 * @param {string} fallback shown when the body carries no usable error or hint
 * @param {{ hintFirst?: boolean }} [opts]
 * @returns {string}
 */
export function apiErrorText(d, fallback, opts = {}) {
  const err = d && typeof d.error === "string" ? d.error : "";
  const hint = d && typeof d.hint === "string" ? d.hint : "";
  let winner;
  if (opts.hintFirst) winner = hint || err;
  else winner = err && isInternal(err.trim()) && hint ? hint : err || hint;
  return friendlyError(winner, fallback);
}
