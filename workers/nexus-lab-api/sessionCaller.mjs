// ── Who is calling? A 24h trading session OR the old walletSig (auth v2 PR 4b-1) ──────────────────────
// The routes that only need to know WHICH wallet is asking (and never sign an Orderly call with its
// key) used to take only walletSig = personal_sign("nexus-trading-key-v1"): the sim, backtest / sweep /
// validate, Arena registration, the Smart Money watchlist and the creator claim. This lets each one
// take `{ walletAddress | wallet, session }` (tradingSession.mjs, derives nothing) beside it, so the Lab
// can stop sending the permanent signature (PR 4b-3) and a wallet that turned it off (v1off,
// v1Retire.mjs) keeps working on these routes.
//
// The v1 branch is unchanged: walletSig recovering over the v1 message. A wallet that turned the old
// signature off is refused before any route by v1RetiredRefusal (index.js), as before.
// Sessions are answered only when AUTH_V2_KEYS === "true", like every other session route.
import { checkTradingSession } from "./routes-session.mjs";
import { V1_TRADING_MESSAGE } from "./agentAuth.mjs";

const ADDR = /^0x[0-9a-f]{40}$/;
const refuse = (status, body) => ({ ok: false, status, body });

/** The body carries a trading session (an object, as every session route reads it). */
export const hasSession = (body) => !!(body && typeof body === "object" && body.session);

/**
 * @param {object} env
 * @param {object} body  the request body
 * @param {{ recover: (msg: string, sig: string) => string|null, now?: number, expect?: string, v1Error?: object }} opts
 *   expect = the wallet the route already names (Arena's walletAddress); the caller must be it.
 *   v1Error = the route's own refusal body when nothing proves a wallet (each route keeps its words).
 * @returns {Promise<{ ok: true, wallet: string, via: "session" | "v1" } | { ok: false, status: number, body: object }>}
 */
export async function sessionOrV1Caller(env, body, { recover, now = Date.now(), expect = null, v1Error = null } = {}) {
  const want = expect ? String(expect).toLowerCase() : null;
  if (hasSession(body)) {
    if (env.AUTH_V2_KEYS !== "true") return refuse(400, { error: "v2_keys_off", hint: "Trading sessions aren't switched on yet. Send walletSig." });
    if (body.walletSig) return refuse(400, { error: "pick_one_auth", hint: "Send a session or a walletSig, not both." });
    const wallet = String(body.walletAddress || body.wallet || "").trim().toLowerCase();
    if (!ADDR.test(wallet)) return refuse(400, { error: "bad_wallet", hint: "Send walletAddress (0x…) with the session." });
    if (want && wallet !== want) return refuse(400, { error: "bad_wallet", hint: "The session's wallet must be the wallet this request names." });
    const v = await checkTradingSession(env, wallet, body.session, { now });
    if (!v.ok) return refuse(401, { error: "session_required", reason: v.reason, hint: "Sign a fresh trading session with this wallet and send it as `session`." });
    return { ok: true, wallet, via: "session" };
  }
  let wallet = null;
  if (typeof body?.walletSig === "string" && body.walletSig) {
    try { wallet = String(recover(V1_TRADING_MESSAGE, body.walletSig) || "").toLowerCase(); } catch { wallet = null; }
  }
  if (wallet && ADDR.test(wallet) && (!want || wallet === want)) return { ok: true, wallet, via: "v1" };
  return refuse(401, v1Error || { error: "walletSig_required", hint: "Send a 24h trading session (`session` + walletAddress), or walletSig = sign_message('nexus-trading-key-v1')." });
}
