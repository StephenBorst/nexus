// The agent on a 24h trading session (borst 2026-12-20, auth v2 PR 4a; spec docs/auth-v2-spec.md §B).
//
// Every agent button used to send walletSig = personal_sign("nexus-trading-key-v1"): a fixed message, so the
// signature never changes or expires, and a copy of it controls the agent forever. lab-api already accepts a
// 24h trading session on every agent mutation (agentAuth.mjs agentOwnerRefusal, AUTH_V2_KEYS = "true"); nothing
// in the app sent one. Now the Lab signs ONE session per wallet a day (stored on this device until it expires)
// and sends it as `session` for the actions that place no live order of their own.
//
// What stays on walletSig in 4a (the server needs it there today):
//   - going live (PUT /agent with ASSISTED / AUTONOMOUS): v1 stores the browser's Orderly key; a session
//     would need a v2 trading key this wallet doesn't have yet (that is 4b);
//   - saving an AUTONOMOUS config: a session must also answer a fresh challenge when it arms or raises size;
//   - TWAP start (places orders with a derived key), backtest / sweep / validate, Simulate, Arena.
// The per-wallet "old signature off" switch waits for 4c (the Bankr skill still trades with walletSig).
//
// Pure: storage, signing and the clock come in. Browser wrapper: app/pages/lab/agentKeys.ts.

import { newTradingSession } from "./tradingSession.mjs";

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
/** Sessions are switched off on the server (AUTH_V2_KEYS unset, a rollback): fall back to walletSig. */
export const sessionsOff = (r) => r?.status === 400 && errOf(r) === "v2_keys_off";

/**
 * Send one agent request with the right proof. NEVER both fields (the server refuses that, pick_one_auth).
 *   live = true  → { walletSig } (see the header for which actions).
 *   live = false → { session }; refused session → clear, sign fresh, send once more; sessions off → { walletSig }.
 * send(authFields) => Promise<{ status: number, data: any, ... }> (agentRequest's shape).
 * @param {{ live: boolean, session: (opts?: { fresh?: boolean }) => Promise<object>, walletSig: () => Promise<string>,
 *           clear: () => void, send: (auth: object) => Promise<any> }} o
 */
export async function sendAgentAuthed({ live, session, walletSig, clear, send }) {
  if (live) return send({ walletSig: await walletSig() });
  let r = await send({ session: await session() });
  if (sessionRefused(r)) {
    clear();
    r = await send({ session: await session({ fresh: true }) });
  } else if (sessionsOff(r)) {
    r = await send({ walletSig: await walletSig() });
  }
  return r;
}

/** PUT /agent: a paper activation goes on the session; ASSISTED / AUTONOMOUS stay on walletSig (4b moves them). */
export const activationIsLive = (config) => config?.mode !== "PAPER";
/** PUT /agent/config: only an AUTONOMOUS config stays on walletSig in 4a. */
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
