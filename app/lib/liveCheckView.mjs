// The go-live check as the box shows it (POST /agent/:address/live-check), and how loud a trouble line is. Pure.
const LABELS = { settings: "Settings", key: "Trading key", funds: "Balance", market: "Markets", price: "Price gap" };
const STATUSES = ["pass", "warn", "block"];

/**
 * @typedef {{ key: string, id: string, label: string, status: "pass"|"warn"|"block", line: string }} LiveCheckRow
 * @typedef {{ rows: LiveCheckRow[], blocked: boolean }} LiveCheckView
 */

/**
 * null = not a readable answer. A status we don't know blocks, and so does a "not ready" answer.
 * @param {any} reply
 * @returns {LiveCheckView | null}
 */
export function liveCheckView(reply) {
  const items = reply?.items;
  if (!Array.isArray(items) || !items.length) return null;
  const rows = items.map((i, n) => ({
    key: `${i?.id}-${n}`,
    id: String(i?.id ?? ""),
    label: LABELS[/** @type {keyof typeof LABELS} */ (i?.id)] ?? "Check",
    status: /** @type {LiveCheckRow["status"]} */ (STATUSES.includes(i?.status) ? i.status : "block"),
    line: String(i?.line ?? ""),
  }));
  return { rows, blocked: reply.ready !== true || rows.some((r) => r.status === "block") };
}

/** Splits a sentence so the odd entries are its numbers (set in monospace). @param {string} line @returns {string[]} */
export function monoParts(line) {
  return String(line).split(/([−-]?\$?\d+(?:,\d{3})*(?:\.\d+)?(?:%| ?bps\b)?)/);
}

/** "critical" = a live trade is at risk: its key is dead, it would be liquidated before its stop, its close isn't going through, or an order
 *  nobody can account for may have opened one with no stop (under a KILL: from its first minute). @param {any} state @returns {"critical"|"watch"} */
export function troubleSeverity(state) {
  if (state?.stuck?.said || (state?.stuck && state.kill_attempts > 0)) return "critical";
  const pos = state?.current_position;
  if (!pos || pos.paper) return "watch";
  return pos.key_gone || state?.account_trouble?.kind === "key" || pos.margin_low?.kind === "liq" || pos.close_progress?.alerts > 0 ? "critical" : "watch";
}
