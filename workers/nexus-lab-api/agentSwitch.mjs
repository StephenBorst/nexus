// ── Switching an agent on and off, lab-api's half (borst 2026-12-26, Tier 1 PR C) ────────────────────────────────────
// exec is the one writer of a running agent's record. lab-api used to edit it here too (DEACTIVATE cleared the position and
// deleted the key; every "on" rewrote the whole record), so a write that crossed an order being placed could lose the
// position. Off is now a request (app/lib/agentStop.mjs), and "on" leaves the record of an agent that holds a trade alone.
import { stopKey, stopAsked, deactivatedMessage } from "../../app/lib/agentStop.mjs";

const parse = (raw) => { try { return JSON.parse(raw || "null"); } catch { return null; } };

export async function onUserList(kv, address) {
  let users = parse(await kv.get("agent:users"));
  if (!Array.isArray(users)) users = [];
  if (!users.includes(address)) { users.push(address); await kv.put("agent:users", JSON.stringify(users)); }
}

/**
 * DELETE /agent/:address, after the owner check. Writes the request and nothing exec owns: the key and the record stay,
 * because exec needs both to finish an open trade. No record at all = nothing ever ran: only a stored key can be left.
 */
export async function handleAgentStop({ kv, address, now = Date.now() }) {
  const raw = await kv.get(`agent:state:${address}`);
  if (!raw) {
    await kv.delete(`agent:key:${address}`);
    return { body: { ok: true, message: "There was no agent running. Nothing is left on." } };
  }
  await kv.put(stopKey(address), JSON.stringify({ at: now }));
  await onUserList(kv, address); // exec only looks at wallets on it
  const p = parse(raw)?.current_position ?? null;
  const message = deactivatedMessage(p);
  // `warning`: what callers from before this change print. Only a live trade needs one.
  return { body: { ok: true, stopping: true, message, ...(p ? { managing: { symbol: p.symbol, direction: p.direction, paper: !!p.paper } } : {}), ...(p && !p.paper ? { warning: message } : {}) } };
}

/** The stop still in force for this wallet, or null. A read that fails throws: the caller says so. */
export async function stopPending(kv, address, state) {
  return stopAsked(await kv.get(stopKey(address)), state);
}

/**
 * Switch an agent on: takes a waiting stop back, and marks the record active. An agent that is already on and holds a trade
 * keeps its record exactly as exec last wrote it: this copy can be a minute old.
 */
export async function switchOn({ kv, address, now = Date.now() }) {
  await kv.delete(stopKey(address));
  const raw = await kv.get(`agent:state:${address}`);
  const state = raw ? JSON.parse(raw) : { active: true, daily_pnl: 0, trades_today: 0, last_reset: now, started_at: now, current_position: null, last_signal: null };
  if (!(raw && state.active === true && state.current_position)) {
    state.active = true;
    state.activated_at = now; // a direct order (orderEndedBefore) or a stop (stopAsked) from before this never switches it off again
    delete state.stopping;
    await kv.put(`agent:state:${address}`, JSON.stringify(state));
  }
  await onUserList(kv, address);
  return state;
}

export const PRUNE_AFTER_MS = 24 * 3600_000;

/**
 * Hourly: wallets whose agent has been off for a day leave the list exec and the brain walk every tick. Only one exec itself
 * switched off (`off_at`), flat, with no closed trade still to save, no old stop to cancel and nothing asked of it.
 */
export async function pruneOffAgents(kv, { now = Date.now(), max = 200 } = {}) {
  const users = parse(await kv.get("agent:users"));
  if (!Array.isArray(users)) return { gone: 0 };
  const gone = [];
  for (const a of users.slice(0, max)) {
    const s = parse(await kv.get(`agent:state:${a}`));
    if (!s || s.active !== false || !(now - Number(s.off_at) >= PRUNE_AFTER_MS)) continue;
    if (s.current_position || s.unsaved_trades?.length || s.backstop_cleanup?.length || s.kill_requested) continue;
    if ((await kv.get(`agent:kill:${a}`)) || (await kv.get(stopKey(a))) || (await kv.get(`agent:entry:${a}`))) continue;
    gone.push(a);
  }
  if (!gone.length) return { gone: 0 };
  const again = parse(await kv.get("agent:users")); // the list as it is now: someone may have joined meanwhile
  if (Array.isArray(again)) await kv.put("agent:users", JSON.stringify(again.filter((u) => !gone.includes(u))));
  return { gone: gone.length };
}
