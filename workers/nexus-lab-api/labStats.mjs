// ── POST /lab/:address/stats — the Lab header's closed-trade numbers, computed here ────────────────────
// The Lab page used to read Orderly's position_history in the browser and work out its win rate and total P&L
// there. Now: { statsAuth: { ts, sig } } in, { ok, finished, winRate, totalPnl } out.
//
// Order matters, and each step stops the request before the next costs anything:
//   1. the address must be EVM (Nexus trading keys are);
//   2. statsAuth must prove the caller owns :address (app/lib/labStats.mjs, personal_sign, signer === address).
//      This runs BEFORE the key lookup, so a stranger can't tell which wallets hold a key (no oracle);
//   3. the wallet's stored v2 key (tradingSigner.mjs storedKeySigner: 409 key_required / key_expired);
//   4. one signed GET /v1/position_history?limit=500 at Orderly, with that key.
// A refused or unreadable Orderly answer is a 502, never an empty book ("0 finished trades" that isn't).
// No new key storage: it reads the v2key record the trading routes already use. The key never leaves the worker.
import { recoverEthAddress } from "./shared.mjs";
import { storedKeySigner } from "./tradingSigner.mjs";
import { orderlyGet, OrderlyError } from "./orderlyGet.mjs";
import { verifyLabStats, computeLabStats, isEvmAddress, LAB_STATS_PATH } from "../../app/lib/labStats.mjs";

const ORDERLY = "https://api-evm.orderly.org";

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const reply = (status, body) => ({ status, body });

/**
 * Orderly's reply to GET /v1/position_history as the route's answer. Only `success === true` with a list of rows is a
 * book; anything else is a 502 naming what Orderly said. (`data` may be the rows or { rows }.)
 * @returns {{ status: number, body: object }}
 */
export function statsResult(d, now = Date.now()) {
  const rows = Array.isArray(d?.data) ? d.data : d?.data?.rows;
  if (d?.success === true && Array.isArray(rows)) return reply(200, { ok: true, ...computeLabStats(rows), fetchedAt: now });
  return reply(502, {
    ok: false,
    error: "orderly_error",
    code: d?.code ?? null,
    message: d ? (typeof d.message === "string" ? d.message.slice(0, 200) : null) : "Orderly did not answer with JSON",
    hint: "Trades were not read. Nothing here means the account has no trades.",
  });
}

/**
 * @param {object} env  worker env (NEXUS_AGENT, AGENT_ENC_KEY, AUTH_V2_KEYS)
 * @param {string} address  the :address in the URL (any case)
 * @param {unknown} body  the parsed request body, or null
 * @returns {Promise<{ status: number, body: object }>}
 */
export async function handleLabStats(env, address, body, { now = Date.now(), fetchImpl = fetch, sleep } = {}) {
  const wallet = String(address || "").trim().toLowerCase();
  if (!isEvmAddress(wallet)) return reply(400, { error: "evm_only", hint: "Stats come from a Nexus trading key, which is an EVM wallet's." });

  const auth = verifyLabStats({ address: wallet, auth: body?.statsAuth, now, recoverEvm: recoverEthAddress });
  if (!auth.ok) return reply(401, { error: "sign_to_read_stats", reason: auth.reason, hint: "Sign the Nexus stats message with this wallet and send it as body.statsAuth." });

  if (env.AUTH_V2_KEYS !== "true") return reply(400, { error: "v2_keys_off", hint: "Trading keys aren't switched on yet." });

  const k = await storedKeySigner(env, wallet, { now });
  if (!k.ok) return reply(k.status, k.body);

  const ts = now;
  const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", k.signingKey, new TextEncoder().encode(`${ts}GET${LAB_STATS_PATH}`)));
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    "orderly-timestamp": String(ts),
    "orderly-account-id": k.accountId,
    "orderly-key": k.orderlyKey,
    "orderly-signature": b64url(sig),
  };
  let d;
  try {
    d = await orderlyGet(`${ORDERLY}${LAB_STATS_PATH}`, { tries: 2, fetchImpl, headers, httpErrors: "return", ...(sleep ? { sleep } : {}) });
  } catch (e) {
    if (e instanceof OrderlyError) {
      return reply(502, { ok: false, error: "orderly_error", kind: e.kind, upstreamStatus: e.status ?? null, hint: "Trades were not read. Nothing here means the account has no trades." });
    }
    throw e;
  }
  return statsResult(d, now);
}
