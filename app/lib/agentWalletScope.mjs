// The Agent tab belongs to ONE wallet at a time (borst 2026-12-21, the wallet-switch fix after auth v2 4b-3).
//
// Before: switching from wallet A to B with the tab open kept A's settings and an open go-live box, a slow read of A
// could land on top of B, and Save sent the live form instead of the settings the go-live box had shown.
//
// Now:
// - `walletKey` is the React key of the tab's panel (AgentView.tsx), so a switch or a disconnect starts it from zero.
// - `createWalletScope` ties every read to the wallet it was made for: `live()` is asked before anything is applied.
// - `goLiveSnapshot` freezes a COPY of the settings the box shows, with the wallet it was opened for. The box renders
//   that object and the request sends that object (`goLiveBody`), never the form behind it.
// - `snapshotRefusal` is asked before anything is signed and again before each request leaves.
//
// Two addresses are compared: `account` (the one Orderly stores, the agent's address) and `connected` (the wallet that
// signs). They differ when a wallet switches on a chain Orderly doesn't support: Orderly keeps the old account.
//
// Pure: no React, no storage, no network. Tests: app/lib/agentWalletScope.test.mjs.

import { armingStamp, LIVE_CONFIRM } from "./liveArming.mjs";
import { CONNECT_LINE, switchLine } from "./agentSig.mjs";

export const BOX_CLOSED_LINE = "Your wallet changed, so the go-live step was closed. Check your agent below before you try again.";

/**
 * One spelling per wallet: EVM addresses in lower case, a Solana address as it is (base58 is case-sensitive), "" for none.
 * @param {string | null | undefined} address
 * @returns {string}
 */
export function walletKey(address) {
  const a = typeof address === "string" ? address.trim() : "";
  return /^0x/i.test(a) ? a.toLowerCase() : a;
}

/**
 * Two addresses of the same wallet. No address is never a match, not even with another missing one.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {boolean}
 */
export function sameWallet(a, b) {
  const k = walletKey(a);
  return k !== "" && k === walletKey(b);
}

/**
 * The lifetime of one wallet's reads. `end()` aborts what is in flight; `live()` is false from then on, and also as
 * soon as `current()` names another wallet (the address moved before the screen re-rendered).
 * @param {string | null | undefined} wallet
 * @param {() => string | null | undefined} current
 * @returns {{ wallet: string, signal: AbortSignal, live: () => boolean, end: () => void }}
 */
export function createWalletScope(wallet, current) {
  const ctrl = new AbortController();
  return {
    wallet: walletKey(wallet),
    signal: ctrl.signal,
    live: () => !ctrl.signal.aborted && sameWallet(wallet, current()),
    end: () => ctrl.abort(),
  };
}

/** @template T @param {T} v @returns {T} */
function deepFreeze(v) {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(deepFreeze);
  }
  return v;
}

/**
 * What the go-live box shows and what is sent: a frozen copy of the settings, tied to its wallet.
 * @template {object} T
 * @param {{ wallet: string, cfg: T, kind: "activate" | "save", keyOnly?: boolean }} o
 * @returns {{ readonly wallet: string, readonly cfg: T, readonly kind: "activate" | "save", readonly keyOnly: boolean }}
 */
export function goLiveSnapshot({ wallet, cfg, kind, keyOnly = false }) {
  return Object.freeze({ wallet: walletKey(wallet), cfg: deepFreeze(structuredClone(cfg)), kind, keyOnly });
}

/**
 * Why this snapshot can't be sent with the wallets as they are now; null when both are still its own wallet.
 * An unread address refuses (fail closed).
 * @param {{ wallet: string }} snap
 * @param {{ account: string | null | undefined, connected: string | null | undefined }} now
 * @returns {string | null}
 */
export function snapshotRefusal(snap, { account, connected }) {
  if (!walletKey(account) || !walletKey(connected)) return CONNECT_LINE;
  if (!sameWallet(snap.wallet, account) || !sameWallet(snap.wallet, connected)) return switchLine(snap.wallet);
  return null;
}

/**
 * The body of a request that stores a config (the caller adds the proof). A live one carries the confirmation and the
 * stamp of exactly `cfg`.
 * @param {object} cfg
 * @returns {Record<string, unknown>}
 */
export function goLiveBody(cfg) {
  const live = /** @type {{ mode?: string }} */ (cfg).mode === "AUTONOMOUS";
  return { config: cfg, ...(live ? { confirm: LIVE_CONFIRM, armingStamp: armingStamp(cfg) } : {}) };
}
