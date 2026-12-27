// The agent on a 24h trading session (borst 2026-12-20, auth v2 PR 4a; spec docs/auth-v2-spec.md §B).
//
// Every agent button used to send walletSig = personal_sign("nexus-trading-key-v1"): a fixed message, so the
// signature never changes or expires, and a copy of it controls the agent forever. lab-api already accepts a
// 24h trading session on every agent mutation (agentAuth.mjs agentOwnerRefusal, AUTH_V2_KEYS = "true"); nothing
// in the app sent one. Now the Lab signs ONE session per wallet a day (stored on this device until it expires)
// and sends it as `session` for the actions that place no live order of their own.
//
// 4b-3 (borst 2026-12-20): going live moves onto the session too. A live request (ASSISTED / AUTONOMOUS
// activation, an AUTONOMOUS config save, a live directive) goes through sendAgentLive: the session, and when the
// server asks for it (arming or restarting AUTONOMOUS, raising its size, leverage or daily limits: lab-api configChallengeNeeded) one fresh
// confirmation signature (§C challenge, GET /auth/challenge). The live agent then trades with the wallet's Nexus
// trading key (Settings → Trading key, tradingKey.mjs) through a pointer; the browser's Orderly key is no longer sent.
// 4c (borst 2026-12-23): the Lab never asks for the permanent signature, not even when sessions are switched off
// on the server (v2_keys_off, a rollback): the action stops with SESSIONS_OFF_LINE. KILL, DEACTIVATE and
// TWAP cancel keep working then: the server takes a valid session for those three whatever the switch says.
//
// Pure: storage, signing and the clock come in. Browser wrapper: app/pages/lab/agentKeys.ts.

import { newTradingSession } from "./tradingSession.mjs";
import { placesNoOrders } from "./dryRun.mjs";

export const SESSION_STORE_PREFIX = "nx_trading_session_v1:";
export const sessionStoreKey = (address) => SESSION_STORE_PREFIX + String(address || "").toLowerCase();

// A stored session is reused until this close to its expiry, so a request never lands on an expired one.
export const SESSION_REUSE_MARGIN_MS = 10 * 60 * 1000;

export const SESSION_ENDED_LINE = "Every older trading session for this wallet is ended. This device signed a fresh one.";

/**
 * The stored session for `address`, if it is whole, for that wallet and not near expiry. Else null.
 * @param {{ getItem: (k: string) => string | null } | null | undefined} store
 * @param {string} address
 * @param {number} now
 * @returns {{ session: string, issued: number, expires: number, sig: string } | null}
 */
export function readStoredSession(store, address, now) {
  if (!store || !address) return null;
  let rec;
  try { rec = JSON.parse(store.getItem(sessionStoreKey(address)) || "null"); } catch { return null; }
  if (!rec || typeof rec !== "object") return null;
  if (String(rec.wallet || "").toLowerCase() !== String(address).toLowerCase()) return null;
  const issued = Number(rec.issued), expires = Number(rec.expires);
  if (typeof rec.session !== "string" || typeof rec.sig !== "string") return null;
  if (!Number.isSafeInteger(issued) || !Number.isSafeInteger(expires)) return null;
  if (expires - now <= SESSION_REUSE_MARGIN_MS) return null;
  return { session: rec.session, issued, expires, sig: rec.sig };
}

/** @param {{ removeItem: (k: string) => void } | null | undefined} store */
export function clearStoredSession(store, address) {
  try { store?.removeItem(sessionStoreKey(address)); } catch { /* storage off: nothing stored either */ }
}

/**
 * A session for `address`: the stored one, or a fresh one signed now and stored.
 * sign(message) => Promise<sig> (signAgentMessage with the session's message). fresh = ignore the stored one.
 * @param {string} address
 * @param {{ store?: any, sign: (message: string) => Promise<string>, now?: number, fresh?: boolean, randomBytes?: (n: number) => Uint8Array }} deps
 */
export async function getTradingSession(address, { store, sign, now = Date.now(), fresh = false, randomBytes }) {
  if (!fresh) {
    const kept = readStoredSession(store, address, now);
    if (kept) return kept;
  }
  const s = newTradingSession({ address: String(address).toLowerCase(), now, ...(randomBytes ? { randomBytes } : {}) });
  const sig = await sign(s.message);
  const auth = { session: s.session, issued: s.issued, expires: s.expires, sig };
  try { store?.setItem(sessionStoreKey(address), JSON.stringify({ wallet: String(address).toLowerCase(), ...auth })); } catch { /* not stored: signs again next time */ }
  return auth;
}

const errOf = (r) => (r && r.data && typeof r.data.error === "string" ? r.data.error : "");

/** The server refused the session itself (expired, ended by "End all", wrong signer…): sign a fresh one, once. */
export const sessionRefused = (r) => r?.status === 401 && errOf(r) === "session_required";
/** Sessions are switched off on the server (AUTH_V2_KEYS unset, a rollback). Nothing else is offered. */
export const sessionsOff = (r) => r?.status === 400 && errOf(r) === "v2_keys_off";
export const SESSIONS_OFF_LINE = "Trading sessions are switched off on our side right now. Nothing was changed. KILL, Deactivate and TWAP cancel still work.";
const refuseIfOff = (r) => { if (sessionsOff(r)) throw new Error(SESSIONS_OFF_LINE); return r; };

/**
 * Send one agent request on the 24h session. A refused session → clear, sign fresh, send once more.
 * Sessions switched off on the server → throws SESSIONS_OFF_LINE (never the permanent signature).
 * send(authFields) => Promise<{ status: number, data: any, ... }> (agentRequest's shape).
 * @param {{ session: (opts?: { fresh?: boolean }) => Promise<object>, clear: () => void, send: (auth: { session: object }) => Promise<any> }} o
 * @returns {Promise<any>}
 */
export async function sendAgentAuthed({ session, clear, send }) {
  let r = await send({ session: await session() });
  if (sessionRefused(r)) {
    clear();
    r = await send({ session: await session({ fresh: true }) });
  }
  return refuseIfOff(r);
}

/** The server asked for a fresh confirmation signature (spec §C) on top of the session. */
export const challengeAsked = (r) => r?.status === 401 && errOf(r) === "challenge_required";
/** Going live needs the wallet's Nexus trading key and it has none (or it expired). */
export const keyMissing = (r) => r?.status === 409 && (errOf(r) === "key_required" || errOf(r) === "key_expired");

/** What a confirmation signature may approve. agent.kill is NEVER here: KILL runs on the session alone. */
export const LIVE_CONFIRM_ACTIONS = Object.freeze(["agent.activate", "agent.config", "agent.mode"]);

export const TWAP_KEY_LINE = "A TWAP trades with your Nexus trading key, and this wallet has none active. Set one up in Settings → Trading key, then start again. Nothing was placed.";
export const KEY_NEEDED_LINE = "Live trading uses your Nexus trading key, and this wallet has none active. Set one up (Settings → Trading key), then try again. Nothing went live.";

/**
 * One LIVE agent request on the session (4b-3).
 *   1. { session }; the server asks for a confirmation (challenge_required) → confirm() once → { session, nonce, v2Sig }.
 *      The server checks the confirmation last, right before it writes, so a refusal before it changed nothing.
 *   2. The session refused (expired, ended) → clear, sign a fresh one, run step 1 once more.
 *   3. Sessions off on the server (v2_keys_off) → throws SESSIONS_OFF_LINE; nothing went live.
 * A 409 key_required / key_expired comes back as is: the caller opens the trading-key step (keyMissing).
 * confirm() => Promise<{ nonce, v2Sig }> (tradingKey.mjs confirmAction with this request's action).
 * @param {{ session: (opts?: { fresh?: boolean }) => Promise<object>, clear: () => void, confirm: () => Promise<{ nonce: string, v2Sig: string }>,
 *           send: (auth: object) => Promise<any> }} o
 * @returns {Promise<any>}
 */
export async function sendAgentLive({ session, clear, confirm, send }) {
  const once = async (s) => {
    const r = await send({ session: s });
    if (!challengeAsked(r)) return r;
    const c = await confirm();
    return send({ session: s, nonce: c.nonce, v2Sig: c.v2Sig });
  };
  let r = await once(await session());
  if (sessionRefused(r)) {
    clear();
    r = await once(await session({ fresh: true }));
  }
  return refuseIfOff(r);
}

/** PUT /agent: a paper or dry run activation goes on sendAgentAuthed; ASSISTED / AUTONOMOUS on sendAgentLive (the trading key). */
export const activationIsLive = (config) => !placesNoOrders(config?.mode);
/** PUT /agent/config: an AUTONOMOUS config goes on sendAgentLive (it may need a confirmation); the rest on sendAgentAuthed. */
export const configIsLive = (config) => config?.mode === "AUTONOMOUS";

/**
 * Settings → "End all trading sessions": sign a FRESH session, send it to POST /v2/session/end-all, which
 * ends every session this wallet signed before it (a copy left on another device included) and keeps the
 * new one. The new one is stored here only once the server took it.
 * post(body) => Promise<{ ok: boolean, status: number, data: any, line?: string }> (agentRequest's shape).
 * @param {string} address
 * @param {{ store?: any, sign: (message: string) => Promise<string>, post: (body: object) => Promise<any>, now?: number, randomBytes?: (n: number) => Uint8Array }} deps
 * @returns {Promise<{ ok: boolean, line: string }>}
 */
export async function endAllSessions(address, { store, sign, post, now = Date.now(), randomBytes }) {
  const addr = String(address || "").toLowerCase();
  const s = newTradingSession({ address: addr, now, ...(randomBytes ? { randomBytes } : {}) });
  const sig = await sign(s.message);
  const auth = { session: s.session, issued: s.issued, expires: s.expires, sig };
  const r = await post({ wallet: addr, session: auth });
  if (!r?.ok) {
    clearStoredSession(store, addr);
    return { ok: false, line: r?.line || "The server didn’t take it. Nothing changed: try again." };
  }
  try { store?.setItem(sessionStoreKey(addr), JSON.stringify({ wallet: addr, ...auth })); } catch { /* signs again next time */ }
  return { ok: true, line: SESSION_ENDED_LINE };
}

const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);

/** One plain line: does this device hold a session for the wallet, and until when (UTC). */
export function sessionStatusLine(store, address, now) {
  if (!address) return "Connect your wallet to see its trading session.";
  const kept = readStoredSession(store, address, now);
  if (!kept) return "No trading session on this device. Your next agent action asks for one signature.";
  const day = new Date(kept.expires).toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? "today" : "tomorrow";
  return `This device holds a trading session until ${hhmm(kept.expires)} UTC ${day}.`;
}
