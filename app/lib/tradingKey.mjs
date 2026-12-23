// The Lab's trading key (auth v2 PR 4b-2; server routes-key.mjs, spec docs/auth-v2-spec.md §A + §C).
// A random key the server holds sealed, registered at Orderly with AddOrderlyKey (scope read,trading,
// 30 days). The wallet signs three things to register one, in this order:
//   1. the 24h trading session (agentSession.mjs, reused when this device already holds one),
//   2. Orderly's AddOrderlyKey typed data, on ARBITRUM (its EIP-712 domain is chainId 42161, so the
//      wallet is switched first: most wallets refuse typed data for another chain),
//   3. a one-use confirmation (GET /auth/challenge, action key.register / key.remove), fetched only
//      AFTER the typed signature because it lives 120 s.
// Removing a key signs the session + one confirmation. KILL never needs a confirmation: this file
// asks for none but the key actions and going live (CONFIRM_ACTIONS: key.register / key.remove / key.retire-old +
// agent.activate / agent.config / agent.mode, 4b-3), never the KILL action (test-pinned).
//
// Pure: no window, no React, no injected wallet. Everything signs through the CONNECTED wallet's
// provider (useLabWallet). The browser wrapper is app/pages/lab/tradingKeyClient.ts.
// Tests: app/lib/tradingKey.test.mjs.

export const KEY_CHAIN_ID = 42161;
export const KEY_CHAIN_HEX = "0xa4b1";
export const KEY_ACTIONS = Object.freeze({ register: "key.register", remove: "key.remove", retireOld: "key.retire-old" });
// Every action a confirmation signature may approve from the Lab. KILL is NEVER one (it runs on the session alone).
export const CONFIRM_ACTIONS = Object.freeze([KEY_ACTIONS.register, KEY_ACTIONS.remove, KEY_ACTIONS.retireOld, "agent.activate", "agent.config", "agent.mode"]);
export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
export const KEY_WARN_FLOOR_MS = 3 * DAY;

// The chain the wallet is asked to add when it doesn't know Arbitrum yet (EIP-3085).
export const ARBITRUM_PARAMS = Object.freeze({
  chainId: KEY_CHAIN_HEX,
  chainName: "Arbitrum One",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://arb1.arbitrum.io/rpc"],
  blockExplorerUrls: ["https://arbiscan.io"],
});

export const SOLANA_LINE =
  "Trading keys need an EVM wallet (MetaMask, Rabby, Coinbase Wallet or similar). A Solana wallet can’t sign Orderly’s key request, so there is nothing to register here. Connect an EVM wallet to set one up.";
export const CONNECT_KEY_LINE = "Connect your wallet to see your trading key.";
export const SWITCH_DECLINED_LINE = "Your wallet stayed off Arbitrum. Orderly’s key request is signed on Arbitrum: switch and try again. Nothing was registered.";
export const SWITCH_FAILED_LINE = "Your wallet didn’t switch to Arbitrum. Switch it to Arbitrum One by hand and try again. Nothing was registered.";
export const KEY_DECLINED_LINE = "Signature declined in your wallet. Nothing was registered.";
export const KEY_NO_SIG_LINE = "The wallet returned no signature. Nothing was registered: try again.";
export const KEY_USE_LINE =
  "Your live agent and TWAP orders trade with this key once you turn them on. It can place and close orders; it can’t withdraw.";
export const REMOVE_CONFIRM_LINE =
  "Remove the trading key? Orderly stops accepting it at once. Anything set to trade with it can’t open new trades until you register a new one. Your funds don’t move.";

const short = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`;
export const isEvmAddress = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);

function declined(e) {
  const code = e && typeof e === "object" ? e.code : undefined;
  if (code === 4001 || code === "ACTION_REJECTED") return true;
  const m = String(e?.message ?? e ?? "").toLowerCase();
  return /user (rejected|denied|cancel)|rejected the request|request rejected|denied/.test(m);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Jan 12, 14:00 UTC": UTC on purpose, the same clock exec and the server count in. */
export function keyDate(ms) {
  const d = new Date(Number(ms));
  if (!Number.isFinite(d.getTime())) return "an unknown date";
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

/** Valid max hold in hours (exec's maxHoldHours), else null. */
export function holdHours(maxHoldHours) {
  const h = Number(maxHoldHours);
  return Number.isFinite(h) && h > 0 ? h : null;
}

/**
 * How long before expiry the warning shows: max(3 days, max hold + 1 day) (borst 2026-12-20). Exec opens
 * nothing whose max hold would end after the key expires, so entries stop max-hold hours early; the warning
 * starts a day before that at the latest.
 * @param {number | null | undefined} maxHoldHours
 */
export function keyWarnMs(maxHoldHours) {
  const h = holdHours(maxHoldHours);
  return Math.max(KEY_WARN_FLOOR_MS, h == null ? 0 : h * HOUR + DAY);
}

/** When exec stops opening new entries with this key: expiry minus the max hold. null when the hold is unread. */
export function entriesPauseAt(expiresAt, maxHoldHours) {
  const h = holdHours(maxHoldHours);
  return h == null ? null : Number(expiresAt) - h * HOUR;
}

/**
 * The key row, as data. `status` = GET /v2/key/:wallet (null = unread); `hold` = { maxHoldHours } from the
 * agent's config, or { unread: true } / null (no agent). Every string comes finished.
 * @param {{ address: string | null | undefined, status: any, hold?: { maxHoldHours?: number, unread?: boolean } | null, now?: number, off?: boolean }} input
 * @returns {{ state: string, line: string, warn: string | null, actions: string[], note: string | null }}
 */
export function keyRowView({ address, status, hold = null, now = Date.now(), off = false }) {
  if (!address) return { state: "disconnected", line: CONNECT_KEY_LINE, warn: null, actions: [], note: null };
  if (!isEvmAddress(address)) return { state: "solana", line: SOLANA_LINE, warn: null, actions: [], note: null };
  if (off) return { state: "off", line: "Trading keys are switched off on our side right now. Nothing to do here.", warn: null, actions: [], note: null };
  if (!status) return { state: "unread", line: "Couldn’t read your trading key. Nothing changed: try again in a moment.", warn: null, actions: [], note: null };
  if (!status.expiresAt || (!status.active && !status.expired)) {
    return { state: "none", line: "No trading key yet. One signature on Arbitrum sets one up for 30 days.", warn: null, actions: ["register"], note: KEY_USE_LINE };
  }
  const exp = Number(status.expiresAt);
  if (status.expired || exp <= now) {
    return { state: "expired", line: `Your trading key expired ${keyDate(exp)}. Register a new one to keep trading on it.`, warn: null, actions: ["register", "remove"], note: null };
  }
  const maxHold = hold && !hold.unread ? holdHours(hold.maxHoldHours) : null;
  const pause = entriesPauseAt(exp, maxHold);
  const warnFrom = exp - keyWarnMs(maxHold);
  const line = `Trading key active until ${keyDate(exp)} (${short(status.orderlyKey || "ed25519:—")}).`;
  let warn = null;
  if (now >= warnFrom) {
    if (pause != null) {
      warn = pause <= now
        ? `New entries are paused: your agent holds up to ${maxHold}h and the key expires ${keyDate(exp)}. Rotate the key to keep trading.`
        : `New entries pause ${keyDate(pause)}, key expires ${keyDate(exp)}. Rotate the key before then to keep trading.`;
    } else if (hold && hold.unread) {
      warn = `Key expires ${keyDate(exp)}. Couldn’t read your agent’s max hold, so its entry pause date isn’t shown. Rotate the key before then.`;
    } else {
      warn = `Key expires ${keyDate(exp)}. Rotate it before then to keep trading.`;
    }
  }
  const retired = Number(status.retiredPending) > 0
    ? ` ${status.retiredPending} older key${status.retiredPending === 1 ? "" : "s"} still waiting for Orderly to remove.`
    : "";
  return { state: warn ? "expiring" : "active", line: line + retired, warn, actions: ["rotate", "remove"], note: KEY_USE_LINE };
}

export const KEY_STEP_NEEDED_LINE =
  "Live trading signs with your Nexus trading key. This wallet has none active: one signature on Arbitrum sets one up for 30 days. It can trade, it can’t withdraw.";

export const KEYS_OFF_LIVE_LINE = "Going live is switched off on our side right now. Nothing went live: try again later.";

/**
 * The go-live box's key step (4b-3), from a keyRowView row (null = still reading).
 * ok = going live can go ahead; register = offer the set-up button; retry = offer a re-read.
 * Sessions switched off on the server = not ok: there is no other way to go live (4c).
 */
export function keyStepView(row) {
  if (!row) return { ok: false, reading: true, line: "Reading your trading key…", register: false, retry: false };
  switch (row.state) {
    case "off": return { ok: false, reading: false, line: KEYS_OFF_LIVE_LINE, register: false, retry: true };
    case "active": case "expiring":
      return { ok: true, reading: false, line: row.warn ? `${row.line} ${row.warn}` : row.line, register: false, retry: false };
    case "none": case "expired":
      return { ok: false, reading: false, line: row.state === "expired" ? `${row.line} ${KEY_STEP_NEEDED_LINE}` : KEY_STEP_NEEDED_LINE, register: true, retry: false };
    case "unread": return { ok: false, reading: false, line: row.line, register: false, retry: true };
    default: return { ok: false, reading: false, line: row.line, register: false, retry: false }; // disconnected, solana
  }
}

/** A refused key request in plain words. `res` = an agentRequest result. */
export function keyRefusalLine(res) {
  const d = res?.data || {};
  switch (d.error) {
    case "agent_position_open": return "Your agent has a live position that trades with this key. Close it (or KILL the agent) first; the key stays until then.";
    case "agent_live": return "Your live agent is on and trades with this key. Switch it to paper or deactivate it first; the key stays until then.";
    case "key_use_unread": return "Couldn’t check whether your agent or a TWAP still uses this key. Nothing was removed: try again.";
    case "twap_active": return "A TWAP order is running with this key. Let it finish or cancel it first (Trade, in Pro); the key stays until then.";
    case "in_flight": return "Another key change for this wallet is still running. Try again in a moment.";
    case "pending_unknown": case "pending_invalid": return "That key request timed out (they last 10 minutes). Nothing was registered: start again.";
    case "eip712_wrong_signer": return "Orderly’s key request was signed by a different account. Switch your wallet to this address and try again. Nothing was registered.";
    case "challenge_required": case "challenge_unknown_or_expired": case "challenge_failed":
      return "The confirmation signature expired or didn’t match. Nothing changed: try again.";
    case "orderly_refused": return `Orderly refused the key${d.message ? `: ${d.message}` : ""}. Nothing was stored: try again.`;
    case "not_removed": return "Orderly didn’t confirm the removal yet. The key is kept so it can be removed again: try again.";
    case "lock_unavailable": return "The server couldn’t take its lock. Nothing changed: try again in a moment.";
    case "v2_keys_off": return "Trading keys are switched off on our side right now. Nothing changed.";
    case "v1_agent_position_open": return "Your agent has a live position that trades with the old key. Close it (or KILL the agent) first, then turn the old signature off.";
    case "v1_agent_live": return "Your live agent still trades with its old key. Deactivate it, turn the old signature off, then go live again on the new trading key.";
    case "v1_twap_active": return "A TWAP order is running with the old key. Let it finish or cancel it first (Trade, in Pro), then turn the old signature off.";
    case "v1_use_unread": case "unread": return "Couldn’t check whether the old key is still in use. The old signature is still on: try again.";
    case "key_required": return "Set up a trading key first: it signs the removal of the old one. The old signature is still on.";
    case "still_active": case "lookup_failed": return "Orderly didn’t confirm the old key is gone. The old signature is still on: try again.";
    default: return res?.line || "The server refused the request. Nothing changed.";
  }
}

/**
 * Switch the wallet to Arbitrum before Orderly's typed data is signed. Adds the chain when the wallet
 * doesn't know it (4902), then reads eth_chainId back: a wallet that answered but stayed put is refused.
 */
export async function switchToKeyChain(provider) {
  const read = async () => String(await provider.request({ method: "eth_chainId" })).toLowerCase();
  let now = null;
  try { now = await read(); } catch { now = null; }
  if (now === KEY_CHAIN_HEX || now === String(KEY_CHAIN_ID)) return { switched: false };
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: KEY_CHAIN_HEX }] });
  } catch (e) {
    if (declined(e)) throw new Error(SWITCH_DECLINED_LINE);
    const code = e?.code ?? e?.data?.originalError?.code;
    if (code !== 4902 && !/unrecognized chain|unknown chain|not been added/i.test(String(e?.message || ""))) throw new Error(SWITCH_FAILED_LINE);
    try {
      await provider.request({ method: "wallet_addEthereumChain", params: [ARBITRUM_PARAMS] });
    } catch (e2) {
      throw new Error(declined(e2) ? SWITCH_DECLINED_LINE : SWITCH_FAILED_LINE);
    }
  }
  let after = null;
  try { after = await read(); } catch { after = null; }
  if (after !== KEY_CHAIN_HEX && after !== String(KEY_CHAIN_ID)) throw new Error(SWITCH_FAILED_LINE);
  return { switched: true };
}

/** The connected account for `address` on `provider`, else a plain refusal. */
export async function accountFor(provider, address, walletAddress) {
  if (!address) throw new Error(CONNECT_KEY_LINE);
  if (!isEvmAddress(address)) throw new Error(SOLANA_LINE);
  if (!provider || typeof provider.request !== "function") throw new Error(SOLANA_LINE);
  let accounts = [];
  try { accounts = await provider.request({ method: "eth_accounts" }); } catch { accounts = []; }
  const lower = address.toLowerCase();
  const hit = (Array.isArray(accounts) ? accounts : []).find((a) => typeof a === "string" && a.toLowerCase() === lower)
    || (typeof walletAddress === "string" && walletAddress.toLowerCase() === lower ? walletAddress : null);
  if (!hit) throw new Error(`Switch your wallet to ${short(address)} to continue.`);
  return hit;
}

/** Orderly's AddOrderlyKey, eth_signTypedData_v4 on the typed data the server's begin returned. */
export async function signKeyTypedData(provider, account, typedData) {
  if (!typedData || typedData.domain?.chainId !== KEY_CHAIN_ID || typedData.primaryType !== "AddOrderlyKey") {
    throw new Error("The server’s key request didn’t look right. Nothing was signed.");
  }
  let sig;
  try {
    sig = await provider.request({ method: "eth_signTypedData_v4", params: [account, JSON.stringify(typedData)] });
  } catch (e) {
    throw new Error(declined(e) ? KEY_DECLINED_LINE : String(e?.message || e));
  }
  if (typeof sig !== "string" || !/^0x[0-9a-fA-F]+$/.test(sig)) throw new Error(KEY_NO_SIG_LINE);
  return sig;
}

/**
 * Run `call(session)` with the device's 24h session; a 401 session_required re-signs ONCE (as agentSession's
 * sendAgentAuthed does). `session({fresh})` returns the session; `clear()` drops the stored one.
 */
export async function withSession({ session, clear }, call) {
  let res = await call(await session({ fresh: false }));
  if (res && res.status === 401 && res.data?.error === "session_required") {
    clear?.();
    res = await call(await session({ fresh: true }));
  }
  return res;
}

/** GET /auth/challenge → signed { nonce, v2Sig }. `signMessage(text)` signs through the connected wallet. */
export async function confirmAction({ get, signMessage, address, action }) {
  if (!CONFIRM_ACTIONS.includes(action)) throw new Error("Not an action that takes a confirmation.");
  const r = await get(`/auth/challenge?wallet=${String(address).toLowerCase()}&action=${encodeURIComponent(action)}`);
  if (!r?.ok || typeof r.data?.challenge !== "string" || !r.data?.nonce) {
    throw new Error(r?.unknown ? "No answer from the server. Nothing changed: try again." : "Couldn’t get the confirmation to sign. Nothing changed: try again.");
  }
  const v2Sig = await signMessage(r.data.challenge);
  return { nonce: r.data.nonce, v2Sig };
}

/**
 * Register (or rotate: the same flow, the server retires the old key) a trading key.
 * deps: provider + walletAddress (useLabWallet), session/clear (agentSession), post(path, body) and
 * get(path) (agentRequest results), signMessage(text) (personal_sign via the connected wallet).
 * @returns {Promise<{ ok: boolean, line: string, data?: any, unknown?: boolean }>}
 */
export async function registerKey(address, deps) {
  const { provider, walletAddress, post, get, signMessage } = deps;
  const account = await accountFor(provider, address, walletAddress);
  const wallet = address.toLowerCase();
  const begun = await withSession(deps, (session) => post("/v2/key/begin", { wallet, session }));
  if (!begun?.ok) return { ok: false, unknown: !!begun?.unknown, line: begun?.unknown ? begun.line : keyRefusalLine(begun) };
  await switchToKeyChain(provider);
  const eip712Sig = await signKeyTypedData(provider, account, begun.data?.typedData);
  const { nonce, v2Sig } = await confirmAction({ get, signMessage, address, action: KEY_ACTIONS.register });
  const done = await withSession(deps, (session) => post("/v2/key/complete", { wallet, session, pendingId: begun.data.pendingId, nonce, v2Sig, eip712Sig }));
  if (!done?.ok) return { ok: false, unknown: !!done?.unknown, line: done?.unknown ? done.line : keyRefusalLine(done) };
  const d = done.data || {};
  const still = Array.isArray(d.retiredStillLive) && d.retiredStillLive.length
    ? " The old key is still live at Orderly; it will be removed on the next key change." : "";
  const old = d.oldSignature?.off && d.oldSignature.status !== "already_off" ? " Your old permanent signature is switched off for good." : "";
  return { ok: true, data: d, line: `${d.rotated ? "Key rotated" : "Key registered"}: active until ${keyDate(d.expiresAt)}.${old}${still}` };
}

/** Remove the trading key (session + one key.remove confirmation). */
export async function removeKey(address, deps) {
  const { provider, walletAddress, post, get, signMessage } = deps;
  await accountFor(provider, address, walletAddress);
  const wallet = address.toLowerCase();
  const { nonce, v2Sig } = await confirmAction({ get, signMessage, address, action: KEY_ACTIONS.remove });
  const r = await withSession(deps, (session) => post("/v2/key/remove", { wallet, session, nonce, v2Sig }));
  if (!r?.ok) return { ok: false, unknown: !!r?.unknown, line: r?.unknown ? r.line : keyRefusalLine(r) };
  return { ok: true, data: r.data, line: r.data?.status === "no_key" ? "There was no trading key to remove." : "Trading key removed. Orderly no longer accepts it." };
}

export const OLD_SIG_ABOUT_LINE =
  "Older versions of Nexus used a signature that never expires. Anyone holding a copy can still use it here for this wallet until you turn it off.";
export const OLD_SIG_BANKR_LINE =
  "This wallet has an old key on record. If you trade through Bankr chat, that stops working for this wallet once the old signature is off.";
export const OLD_SIG_OFF_VIEW = Object.freeze({ line: "Off for good. Nexus refuses every copy of it.", warn: null, canRetire: false });
export const OLD_SIG_CONFIRM_LINE = "Turn the old signature off for good? This can’t be undone. Your funds, your trading key and this app keep working.";

/**
 * The "Old signature" row in Settings (4c). `status` = GET /v2/key/:wallet's `oldSignature` (null = unread).
 * A wallet with an old key on record needs an active trading key first: that key signs the old one's removal.
 * @param {{ off: boolean | null, keyOnRecord: boolean | null } | null | undefined} status
 * @param {{ state: string }} keyRow  the trading key row (keyRowView)
 * @returns {{ line: string, warn: string | null, canRetire: boolean } | null} null = show nothing (no EVM wallet, keys off)
 */
export function oldSignatureView(status, keyRow) {
  if (["disconnected", "solana", "off"].includes(keyRow?.state)) return null;
  if (!status || status.off == null || (!status.off && status.keyOnRecord == null)) {
    return { line: "Couldn’t read whether your old signature is still on. Try again in a moment.", warn: null, canRetire: false };
  }
  if (status.off) return OLD_SIG_OFF_VIEW;
  if (!status.keyOnRecord) return { line: OLD_SIG_ABOUT_LINE, warn: null, canRetire: true };
  if (keyRow?.state !== "active" && keyRow?.state !== "expiring") {
    return { line: `${OLD_SIG_ABOUT_LINE} Set up a trading key first: it signs the removal of the old one.`, warn: OLD_SIG_BANKR_LINE, canRetire: false };
  }
  return { line: OLD_SIG_ABOUT_LINE, warn: OLD_SIG_BANKR_LINE, canRetire: true };
}

/**
 * Turn the old permanent signature off (session + one confirmation). The old message is never signed again.
 * @param {string} address
 * @param {any} deps  as registerKey
 * @returns {Promise<{ ok: boolean, line: string, data?: any, unknown?: boolean }>}
 */
export async function retireOldSignature(address, deps) {
  const { provider, walletAddress, post, get, signMessage } = deps;
  await accountFor(provider, address, walletAddress);
  const { nonce, v2Sig } = await confirmAction({ get, signMessage, address, action: KEY_ACTIONS.retireOld });
  const r = await withSession(deps, (session) => post("/v2/key/retire-old", { wallet: address.toLowerCase(), session, nonce, v2Sig }));
  if (!r?.ok) return { ok: false, unknown: !!r?.unknown, line: r?.unknown ? "No answer from the server in time. It may have gone through: check this row again in a minute." : keyRefusalLine(r) };
  return { ok: true, data: r.data, line: "Old signature off for good. Every copy of it is refused within about a minute." };
}
