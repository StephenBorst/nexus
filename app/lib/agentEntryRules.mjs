// Which entries an agent may open, whoever asked for them (borst 2026-12-26, Tier 1 PR A). ONE set of rules for
// lab-api (before anything is stored) and exec (before anything is sent):
//   1. Your direct order comes first. While it waits, nothing else opens. When it ends without filling (expired, refused,
//      cancelled, not filled) the agent stops, unless you asked it to carry on with its strategy (`resumeSignals`).
//   2. Only the markets on the agent's own list, for every source: its strategy, a webhook, a direct order, a copy.
//   3. A direct order fits inside the agent's own margin and leverage, and its stop inside the live range.
// House paper runs never reach these rules: exec asks isHousePaper first (their records are frozen).
// Pure: no fetch, no storage. Tests: agentEntryRules.test.mjs; on a stand-in Orderly in nexus-agent-exec/liveExecution.test.mjs.
import { CAP_LIMITS } from "./liveArming.mjs";

const coinOf = (s) => String(s || "").replace(/^PERP_/, "").replace(/_USDC$/, "");
const list = (config) => (Array.isArray(config?.symbols) ? config.symbols.map(String).filter(Boolean) : []);

/**
 * May this agent trade this market? An empty list means none, as it does for the brain. The one exception is an Arena
 * agent: paper only, on its builder's own signals, registered without a list on purpose (lab-api arenaAgentConfig).
 */
export function marketApproved(config, symbol) {
  const approved = list(config);
  if (!approved.length) return config?.mode === "PAPER" && config?.signalMode === "EXTERNAL";
  return approved.includes(String(symbol));
}

/** Why not, in plain words; null when it may. */
export function marketRefusal(config, symbol) {
  if (marketApproved(config, symbol)) return null;
  const approved = list(config).map(coinOf);
  const has = approved.length ? `It can trade ${approved.length <= 6 ? approved.join(", ") : `${approved.slice(0, 6).join(", ")} and ${approved.length - 6} more`}.` : "Its list is empty.";
  return `${coinOf(symbol)} isn’t in this agent’s markets. ${has} Add ${coinOf(symbol)} to its markets first.`;
}

const sent = (v) => v !== undefined && v !== null && v !== "" && Number(v) !== 0;

/**
 * Why a direct order can't run on this agent, or null. `slPercent` = its stop distance from the price it is measured at:
 * the planned entry in lab-api, the live price in exec.
 * `config` null = no agent saved yet: the order's own size becomes the agent's, so only the fixed ranges apply.
 * `atFill`: the price may have moved since the plan was checked, so the widest stop gets a little room (never the size).
 * @param {{ directive: object, config: object|null, slPercent: number, atFill?: boolean }} p
 */
export function directOrderRefusal({ directive, config, slPercent, atFill = false }) {
  const d = directive || {}, L = CAP_LIMITS;
  if (config) { const why = marketRefusal(config, d.symbol); if (why) return why; }
  for (const [key, own, unit] of [["leverage", config?.leverage, (n) => `${n}×`], ["capitalPerTrade", config?.capitalPerTrade, (n) => `$${n}`]]) {
    if (!sent(d[key])) continue; // unset = the agent's own
    const n = Number(d[key]), word = key === "leverage" ? "leverage" : "margin";
    if (!Number.isFinite(n) || n < L[key].min || n > L[key].max) return `This order’s ${word} is out of range. Set it between ${unit(L[key].min)} and ${unit(L[key].max)}.`;
    if (config && !(Number(own) > 0)) return `The agent has no ${word} limit saved. Set one first.`;
    if (config && n > Number(own)) return `This order asks for ${unit(n)} ${word} and the agent’s own limit is ${unit(own)}. Lower the order, or raise the agent’s limit first.`;
  }
  const s = Number(slPercent), top = L.slPercent.max * (atFill ? 1.1 : 1);
  if (!Number.isFinite(s) || s < L.slPercent.min) return `This order’s stop is too close to the price. It needs at least ${L.slPercent.min}%.`;
  if (s > top) return `This order’s stop is ${Math.round(s * 100) / 100}% away. The most a stop can be is ${L.slPercent.max}%.`;
  return null;
}

/** Where a direct order stands for a FLAT agent: "waiting" (nothing else opens) · "expired" · "cancelled" · null (none, or over). */
export function directOrderState(directive, now) {
  if (directive?.status === "CANCELLED") return "cancelled"; // lab-api marks it; exec ends it (endDirectOrder)
  if (directive?.status !== "ARMED") return null;
  return directive.validUntil && now > Number(directive.validUntil) ? "expired" : "waiting";
}

/**
 * Did this order end before its agent was last switched on (state.activated_at, stamped by lab-api)? Then its end is no reason
 * to stop: the owner has decided since. Matters because storage can serve a copy up to a minute old, and a cancelled or
 * expired order can still be on record when the agent comes back on. No stamp (an agent from before it) = false.
 */
export function orderEndedBefore(directive, activatedAt) {
  const end = Number(directive?.status === "CANCELLED" ? directive.cancelledAt : directive?.validUntil);
  return Number(activatedAt) > 0 && end > 0 && end < Number(activatedAt);
}

const ENDED = {
  expired: (o) => `Your ${o} order expired without filling`,
  cancelled: (o) => `You cancelled your ${o} order`,
  "not filled": (o) => `Your ${o} order went in and nothing filled`,
};

/** What exec keeps when a direct order ends unfilled (state.direct_order): the coin, the side and why, in words. */
export function directOrderEnd(directive, result, now) {
  const name = `${directive?.direction === "SHORT" ? "short" : "long"} ${coinOf(directive?.symbol)}`;
  const why = ENDED[result] ? ENDED[result](name) : `Your ${name} order wasn’t placed: ${String(result).replace(/\.$/, "")}`;
  return { at: now, line: directive?.resumeSignals ? `${why}. The agent carries on with its strategy, as you asked.` : `${why}. The agent stopped and opens nothing else until you turn it on again.` };
}

/** The Agent tab's line while the agent is off because its direct order ended. null = it isn't. */
export const directOrderLine = (state) => (state?.active !== true && state?.direct_order?.line && !state.current_position ? String(state.direct_order.line) : null);
