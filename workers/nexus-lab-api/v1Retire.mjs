// ── Retiring a wallet's v1 key when it moves to v2 (PR #847 review, saltorious P1) ───────────────────
// The v1 trading key is derived from personal_sign("nexus-trading-key-v1"): a fixed message, so any
// old copy of that signature re-derives the key and keeps trading through Orderly and through every
// Nexus route that takes `walletSig`. Registering a v2 key alone closes none of that. So
// POST /v2/key/bankr-register, after its v2 key is active, also:
//   1. has Bankr sign the v1 message once, in memory, to learn the v1 key's PUBLIC string (the
//      signature must recover to the wallet; it is never stored, logged or returned, and the seed
//      is dropped as soon as the public key is known);
//   2. removes that key at Orderly, signed by the NEW v2 key (as a v2 rotation does), and confirms
//      with Orderly's public lookup;
//   3. once the v1 key is confirmed gone (or was never registered), writes `v1off:{addr}`.
// From then on, `v1RetiredRefusal` (run in front of every route, index.js) answers any request that
// presents that wallet's v1 `walletSig` with 401 `v1_retired`, and refuses the v1 Bankr flows that
// would sign the v1 message server-side (/proxy/bankr-register would re-add the derived key).
//
// Never under a v1 agent: if a v1 agent key (`agent:key`, not a v2 pointer) holds a live position, or
// its live agent is switched on even with nothing open (4c), or a v1 TWAP is running, removing the key
// would leave it with nothing that can close. Then nothing is removed or flagged and the reply says
// `skipped_in_use`; so does a read that fails (never "free"). Every other failure also leaves the flag
// unset, so a retry does the whole step again. A failed retire never fails the v2 registration.
//
// 4c (borst 2026-12-23): the same for a Lab wallet, WITHOUT signing the old message again
// (`retireStoredV1`): the only v1 keys Nexus registered are on record as `user:{addr}` (their PUBLIC
// string), so that key is removed and confirmed gone. No record = nothing was registered here, and the
// flag alone switches the signature off. Registering a trading key runs it by itself only for a wallet
// with no such record: one WITH a record may still trade through the Bankr skill, which stops working
// for it, so that is the owner's own tap in Settings.
import { TRADING_MESSAGE, presentedV1Sigs, namedV1Wallets } from "./revokedTrading.mjs";
import { keyFromTradingSig } from "./routes-removekey.mjs";
import { KEY_POINTER_REF } from "./agentAuth.mjs";
import { placesNoOrders } from "../../app/lib/dryRun.mjs";

export const V1_OFF = (addr) => `v1off:${String(addr).toLowerCase()}`;

const ADDR = /^0x[0-9a-f]{40}$/;
const isPointer = (rec) => !!rec && rec.v === 2 && rec.ref === KEY_POINTER_REF;

// A failed or corrupt read is its own answer, never "nothing there".
const UNREAD = Symbol("unread");
async function readJson(kv, k) {
  try { return JSON.parse((await kv.get(k)) || "null"); } catch { return UNREAD; }
}
/** One retry, then it throws: a caller must refuse, never read a failure as "absent". */
async function getTwice(kv, k) {
  try { return await kv.get(k); } catch { return kv.get(k); }
}

/** Is a v1 agent or TWAP still signing with the v1 key? → null | { error, hint } */
export async function v1KeyInUse(kv, address) {
  const a = String(address).toLowerCase();
  const read = (k) => readJson(kv, k);
  const [agentKey, state, config, twapKey, twap] = await Promise.all([read(`agent:key:${a}`), read(`agent:state:${a}`), read(`agent:config:${a}`), read(`twap:key:${a}`), read(`twap:${a}`)]);
  if ([agentKey, state, config, twapKey, twap].includes(UNREAD)) {
    return { error: "v1_use_unread", hint: "Couldn’t read whether the agent or a TWAP still uses the old key. Nothing was changed: try again." };
  }
  if (agentKey && !isPointer(agentKey) && state?.current_position && !state.current_position.paper) {
    return { error: "v1_agent_position_open", hint: "A v1 agent holds a live position on the old key. Kill the agent (it closes first), then retire the old key again." };
  }
  if (agentKey && !isPointer(agentKey) && state?.active && !placesNoOrders(config?.mode)) {
    return { error: "v1_agent_live", hint: "A live agent is on and trades with the old key. Deactivate it, then retire the old key again. Go live again on the new trading key." };
  }
  if (twapKey && !isPointer(twapKey) && twap?.status === "ACTIVE") {
    return { error: "v1_twap_active", hint: "A TWAP is running on the old key. Cancel it, then retire the old key again." };
  }
  return null;
}

async function bankrPersonalSign(bankrApiKey, message, fetchImpl, bankrBase) {
  try {
    const r = await fetchImpl(`${bankrBase}/wallet/sign`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
      body: JSON.stringify({ signatureType: "personal_sign", message }),
    });
    const d = await r.json().catch(() => null);
    return typeof d?.signature === "string" ? d.signature : null;
  } catch { return null; }
}

/**
 * Retire the wallet's v1 key. Returns { status } only (never the signature or a seed):
 *   removed | not_registered   → the flag is written
 *   skipped_in_use | sign_failed | wrong_signer | still_active | lookup_failed → nothing written
 * @param {object} p
 * @param {(a: {orderlyKey: string}) => Promise<boolean>} p.remove  removes a key at Orderly, signed by the v2 key
 * @param {(a: {orderlyKey: string}) => Promise<boolean|null>} p.lookup  Orderly's public lookup
 */
export async function retireV1Key({ kv, wallet, bankrApiKey, fetchImpl, bankrBase, recover, remove, lookup, now }) {
  const a = String(wallet).toLowerCase();
  const busy = await v1KeyInUse(kv, a);
  if (busy) return { status: "skipped_in_use", ...busy };

  let sig = await bankrPersonalSign(bankrApiKey, TRADING_MESSAGE, fetchImpl, bankrBase);
  if (!sig) return { status: "sign_failed" };
  let signer = null;
  try { signer = String(recover(TRADING_MESSAGE, sig) || "").toLowerCase(); } catch { signer = null; }
  if (signer !== a) return { status: "wrong_signer" };
  let { orderlyKey, seed } = await keyFromTradingSig(sig);
  seed.fill(0); seed = null; sig = null;

  return removeAndFlag({ kv, a, orderlyKey, remove, lookup, now });
}

/** Remove one v1 key at Orderly, confirm with the public lookup, then write the flag. */
async function removeAndFlag({ kv, a, orderlyKey, remove, lookup, now }) {
  const before = await lookup({ orderlyKey });
  let status;
  if (before === false) status = "not_registered";
  else {
    let ok = false;
    try { ok = await remove({ orderlyKey }); } catch { ok = false; }
    const after = await lookup({ orderlyKey });
    if (after === false) status = "removed";
    else return { status: after === null ? "lookup_failed" : "still_active", orderlyRemoveOk: ok };
  }
  await kv.put(V1_OFF(a), JSON.stringify({ at: now, status }));
  return { status };
}

/**
 * What Settings shows about the old signature. Every part that didn't read is null, never "off".
 * @param {{ kv: any, users: any, wallet: string }} p  users = LAB_STORE (`user:{addr}` records)
 * @returns {Promise<{ off: boolean | null, keyOnRecord: boolean | null }>}
 */
export async function oldSignatureStatus({ kv, users, wallet }) {
  const a = String(wallet).toLowerCase();
  const [flag, rec] = await Promise.all([
    getTwice(kv, V1_OFF(a)).catch(() => UNREAD),
    users ? readJson(users, `user:${a}`) : UNREAD,
  ]);
  return { off: flag === UNREAD ? null : !!flag, keyOnRecord: rec === UNREAD ? null : !!rec };
}

/**
 * Retire a Lab wallet's old signature with no signature over the old message (see the header).
 *   already_off | no_old_key | removed | not_registered → the signature is off
 *   has_old_key (auto only) | skipped_in_use | unread | key_required | still_active | lookup_failed → nothing flagged
 * @param {object} p
 * @param {any} p.kv     NEXUS_AGENT
 * @param {any} p.users  LAB_STORE (`user:{addr}`: the v1 key's public string)
 * @param {string} p.wallet
 * @param {boolean} [p.auto]  true = run by a key registration: a wallet with a v1 key on record is left alone
 * @param {null | ((a: {orderlyKey: string}) => Promise<boolean>)} p.remove  signed by the v2 key; null = no active v2 key
 * @param {(a: {orderlyKey: string}) => Promise<boolean|null>} p.lookup
 * @param {number} p.now
 * @returns {Promise<{ status: string, error?: string, hint?: string }>}
 */
export async function retireStoredV1({ kv, users, wallet, auto = false, remove, lookup, now }) {
  const a = String(wallet).toLowerCase();
  let flag;
  try { flag = await getTwice(kv, V1_OFF(a)); } catch { return { status: "unread" }; }
  if (flag) return { status: "already_off" };
  const rec = users ? await readJson(users, `user:${a}`) : UNREAD;
  if (rec === UNREAD) return { status: "unread" };
  if (rec && auto) return { status: "has_old_key" };
  const busy = await v1KeyInUse(kv, a);
  if (busy) return { status: "skipped_in_use", ...busy };
  if (!rec) {
    await kv.put(V1_OFF(a), JSON.stringify({ at: now, status: "no_old_key" }));
    return { status: "no_old_key" };
  }
  if (typeof rec.orderlyKey !== "string" || !rec.orderlyKey) return { status: "unread" };
  if (!remove) {
    // Only a key Orderly no longer lists can be retired without a trading key to sign its removal.
    const there = await lookup({ orderlyKey: rec.orderlyKey });
    if (there !== false) return { status: there === null ? "lookup_failed" : "key_required" };
  }
  return removeAndFlag({ kv, a, orderlyKey: rec.orderlyKey, remove, lookup, now });
}

/** The statuses that mean the old signature is off now. */
export const V1_OFF_STATUSES = Object.freeze(["already_off", "no_old_key", "removed", "not_registered"]);

/** Bankr flows that sign the v1 message for `walletAddress` server-side (as revokedTrading.mjs lists). */
const BANKR_V1_SIGNING = new Set(["bankr-register", "bankr-deposit"]);

/**
 * The gate (index.js, in front of every route): null = let through; else the refusal.
 * A KV read only when the body carries a v1 signature or names a wallet for a v1 Bankr flow.
 * FAILS CLOSED (4c): a flag that can't be read (one retry) refuses the request with 503. A session
 * carries no v1 signature, so it never waits on this read.
 */
export async function v1RetiredRefusal({ method, parts, body, kv, recover }) {
  if (!kv || method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  if (!body || typeof body !== "object") return null;
  const wallets = new Set();
  for (const sig of presentedV1Sigs(parts, body)) {
    if (typeof sig !== "string") continue;
    try { const w = String(recover(TRADING_MESSAGE, sig) || "").toLowerCase(); if (ADDR.test(w)) wallets.add(w); } catch { /* not a v1 signature */ }
  }
  // The wallet the request NAMES too: the trading routes hash the signature's bytes without checking who
  // signed, so a copy with a stray character still made the key while recovering to nobody (4c).
  for (const w of namedV1Wallets(parts, body)) wallets.add(w);
  if (parts[0] === "proxy" && BANKR_V1_SIGNING.has(parts[1])) {
    const w = String(body.walletAddress || "").trim().toLowerCase();
    if (ADDR.test(w)) wallets.add(w);
  }
  if (wallets.size === 0) return null;
  for (const w of wallets) {
    let flag;
    try { flag = await getTwice(kv, V1_OFF(w)); } catch {
      return {
        status: 503,
        body: {
          error: "v1_state_unread",
          hint: "Couldn’t check whether this wallet’s old signature is switched off, so it was refused. Nothing was done: try again, or use a 24h trading session.",
        },
      };
    }
    if (!flag) continue;
    return {
      status: 401,
      body: {
        error: "v1_retired",
        wallet: w,
        hint: "This wallet moved to auth v2 and its old nexus-trading-key-v1 key was removed. Sign a 24h trading session (GET /v2/session/new) and send it as `session`.",
      },
    };
  }
  return null;
}
