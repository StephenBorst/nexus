// DEACTIVATE as a request, not an edit (borst 2026-12-26, Tier 1 PR C). Pure, tested; shared by lab-api, exec and the Lab.
//
// It used to delete the key and clear the open position from the agent's record while the worker could be placing an order
// that very second: the trade stayed open with nobody managing it. Now lab-api only writes `agent:stop:{addr}` and exec, the
// one writer of the agent's record, does the rest:
//   - from the next minute it opens nothing new (no strategy, webhook, copy or direct order);
//   - a trade that is open keeps its stop, targets and time limit, run by the agent, until it closes;
//   - then the agent switches off and its key goes.
// KILL is still the button that closes at once, and wins over this one. Switching the agent on again takes the request back.
// House paper runs are never asked: exec doesn't even read the key for them.

export const stopKey = (address) => `agent:stop:${address}`;

/**
 * The request in force, or null. One written before the agent was last switched on is an old copy (KV can be a minute
 * behind) and doesn't count. One that can't be read still stops the agent.
 * @param {string|null|undefined} raw   the stored value
 * @param {{ activated_at?: number }|null} state
 * @returns {{ at: number } | null}
 */
export function stopAsked(raw, state = null) {
  if (!raw) return null;
  let at = NaN;
  try { at = Number(JSON.parse(raw)?.at); } catch { /* unreadable: still a stop */ }
  if (!(at > 0)) return { at: 1 };
  return Number(state?.activated_at) > at ? null : { at };
}

const coin = (symbol) => String(symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "");
const what = (p) => `${p.dry ? "dry run " : p.paper ? "paper " : ""}${coin(p.symbol)} ${p.direction === "SHORT" ? "SHORT" : "LONG"}`;

/** The confirm() prompt before DEACTIVATE; null when no live trade is open. */
export function deactivateWarning(position) {
  if (!position || position.paper) return null;
  return `Your agent has a live ${what(position)} open.\n\nDEACTIVATE opens nothing new and lets the agent finish this trade: its stop, targets and time limit keep working${position.dca ? ", and so do its planned safety orders" : ""}. When it closes, the agent switches off and its key is removed.\n\nTo close it now, cancel and press KILL.\n\nDeactivate?`;
}

/** What DEACTIVATE did, in words (the server's reply and the Lab's message are this one copy). */
export function deactivatedMessage(position) {
  if (!position) return "Deactivating. The agent opens nothing new and switches off within about a minute.";
  return `Deactivating. The agent opens nothing new. It manages your ${what(position)} until it closes, then switches off. To close it now, press KILL.`;
}

/** The agent's status line while it switches off or a KILL is still closing its trade; null otherwise. */
export function stoppingLine(state) {
  if (!state?.active) return null;
  const p = state.current_position, tries = Number(state.kill_attempts) || 0;
  if (tries > 0) return p ? `KILL is closing the ${what(p)}. Orderly hasn’t confirmed it after ${tries} ${tries === 1 ? "try" : "tries"}; it tries again every minute.` : "KILL is waiting for Orderly to say what became of the last order. It asks again every minute.";
  if (!state.stopping) return null;
  return p ? `Switching off: it opens nothing new, and manages the ${what(p)} until it closes.` : "Switching off: it opens nothing new. This takes about a minute.";
}
