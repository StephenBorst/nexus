// The agent's ownership proof: a personal_sign of AGENT_SIG_MESSAGE by the agent's wallet, which
// lab-api's requireOwner ecrecovers. It used to sign through window.ethereum only (an extension or
// an in-app wallet browser), so a phone connected over WalletConnect / an embedded wallet failed
// with "No wallet found" before the wallet was ever asked: Activate and KILL were dead on phones.
// Now it signs through the CONNECTED wallet's own provider (useLabWallet, as signLabAuth does) and
// falls back to the injected wallet only when no provider was handed in. Same message, same
// signature, so the server is unchanged.
//
// Pure: no window, no React. The browser wrapper is getAgentSig (app/pages/lab/agentKeys.ts).

export const AGENT_SIG_MESSAGE = "nexus-trading-key-v1";

// A WalletConnect request can wait forever when the wallet app never opens. Past this the button
// is freed with a plain line (the wallet may still show the request; signing then does nothing).
export const AGENT_SIG_TIMEOUT_MS = 120_000;

export const CONNECT_LINE = "Connect your wallet to continue.";
export const EVM_ONLY_LINE =
  "The agent runs on EVM wallets only. Connect an EVM wallet (MetaMask, Rabby, Coinbase Wallet or similar) to use it.";
export const DECLINED_LINE = "Signature declined in your wallet. Nothing was sent.";
export const NO_ANSWER_LINE = "Your wallet didn’t answer. Open your wallet app, approve the request, and try again.";
export const NO_SIG_LINE = "The wallet returned no signature. Try again.";

const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const switchLine = (addr) => `Switch your wallet to ${short(addr)} to continue.`;

export function isEvmAddress(a) {
  return typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
}

function utf8Hex(s) {
  return "0x" + Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
}

function declined(e) {
  const code = e && typeof e === "object" ? e.code : undefined;
  if (code === 4001 || code === "ACTION_REJECTED") return true;
  const m = String(e?.message ?? e ?? "").toLowerCase();
  return /user (rejected|denied|cancel)|rejected the request|request rejected|denied/.test(m);
}

function withTimeout(p, ms) {
  let t;
  const timer = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(NO_ANSWER_LINE)), ms); });
  return Promise.race([p, timer]).finally(() => clearTimeout(t));
}

/**
 * @param {string | null | undefined} address
 * @param {{ provider?: any, address?: string | null } | null | undefined} wallet
 * @param {{ injected?: ((address: string, message: string) => Promise<string>) | null, timeoutMs?: number, message?: string }} [opts]
 * @returns {Promise<string>}
 *
 * The agent signature for `address`.
 * wallet   = { provider, address } from useLabWallet (the connected wallet), or null.
 * injected = (address, message) => Promise<sig> for the extension wallet, or null when there is none.
 * message  = the text to sign (default AGENT_SIG_MESSAGE; the 24h trading session passes its own, agentSession.mjs).
 * Throws an Error whose message is a plain line for the screen.
 */
export async function signAgentMessage(address, wallet, { injected = null, timeoutMs = AGENT_SIG_TIMEOUT_MS, message = AGENT_SIG_MESSAGE } = {}) {
  if (!address) throw new Error(CONNECT_LINE);
  if (!isEvmAddress(address)) throw new Error(EVM_ONLY_LINE);
  const provider = wallet?.provider;
  let job;
  if (provider && typeof provider.request === "function") {
    const accounts = await withTimeout(
      Promise.resolve(provider.request({ method: "eth_accounts" })).catch(() => []), timeoutMs);
    const lower = address.toLowerCase();
    const account = (Array.isArray(accounts) ? accounts : []).find((a) => typeof a === "string" && a.toLowerCase() === lower)
      || (typeof wallet?.address === "string" && wallet.address.toLowerCase() === lower ? wallet.address : null);
    if (!account) {
      // A connected account that isn't EVM (a Solana key) can't sign this message at all.
      if (typeof wallet?.address === "string" && wallet.address && !isEvmAddress(wallet.address)) throw new Error(EVM_ONLY_LINE);
      throw new Error(switchLine(address));
    }
    job = provider.request({ method: "personal_sign", params: [utf8Hex(message), account] });
  } else if (provider) {
    // A provider without EIP-1193 request(): a Solana wallet.
    throw new Error(EVM_ONLY_LINE);
  } else if (typeof injected === "function") {
    job = injected(address, message);
  } else {
    throw new Error(CONNECT_LINE);
  }
  let sig;
  try {
    sig = await withTimeout(Promise.resolve(job), timeoutMs);
  } catch (e) {
    if (e instanceof Error && e.message === NO_ANSWER_LINE) throw e;
    if (declined(e)) throw new Error(DECLINED_LINE);
    throw e instanceof Error ? e : new Error(String(e));
  }
  if (typeof sig !== "string" || !/^0x[0-9a-fA-F]+$/.test(sig)) throw new Error(NO_SIG_LINE);
  return sig;
}
