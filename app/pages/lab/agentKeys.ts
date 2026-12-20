// ── Orderly delegated-key readers + agent ownership proof ──
// Extracted from AgentView.tsx (god-file split). No JSX, no React — these are the
// money-path primitives the agent surfaces depend on, so they're isolated here where
// they can be read (and tested) without loading a 2.4k-line component.
//
// ⚠️ Behavior is byte-for-byte what shipped in AgentView; this move is mechanical.
// Do not "tidy" the localStorage key shapes — they're written by the Orderly SDK, not
// by us, and the fallback scan exists because the per-address blob isn't always
// present under the key we'd expect.
import { signWithInjected } from "@/utils/injectedWallet";
import { signAgentMessage, CONNECT_LINE } from "@/lib/agentSig.mjs";
import { getTradingSession, clearStoredSession, sendAgentAuthed, endAllSessions, sessionStatusLine } from "@/lib/agentSession.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { AGENT_API } from "./agentTypes";
import type { LabWallet } from "@/hooks/useLabAuth";

export function getOrderlyNetworkId(): string {
  return (localStorage.getItem("orderly_networkId") as string) || "mainnet";
}

export function getOrderlyKeyStore(): { tradingKey: string; accountId: string } | null {
  const networkId = getOrderlyNetworkId();
  const address = localStorage.getItem(`orderly_${networkId}_address`);
  const tryParse = (raw: string | null) => {
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj.orderlyKey === "string" && obj.orderlyKey.length > 20) {
        return { tradingKey: obj.orderlyKey as string, accountId: (obj.accountId as string) || "" };
      }
    } catch {
      // not the JSON blob we want
    }
    return null;
  };

  // Preferred: the exact per-address blob
  if (address) {
    const direct = tryParse(localStorage.getItem(`orderly_${networkId}_${address}`));
    if (direct) return direct;
  }

  // Fallback: scan for any orderly_{network}_0x... blob containing an orderlyKey
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !/^orderly_[a-z]+_0x[0-9a-fA-F]+$/.test(key)) continue;
    const parsed = tryParse(localStorage.getItem(key));
    if (parsed) return parsed;
  }
  return null;
}

export function findOrderlyTradingKey(): string | null {
  return getOrderlyKeyStore()?.tradingKey ?? null;
}

export function getWalletAddress(): string | null {
  const networkId = getOrderlyNetworkId();
  return localStorage.getItem(`orderly_${networkId}_address`);
}

// Ownership proof for agent control ops. Backend ecrecovers a personal_sign of
// "nexus-trading-key-v1" and requires the recovered address to equal the agent's
// wallet — so kill/deactivate/config can't be triggered by anyone but the owner.
// Deterministic message → cache the sig per session (same sig the Orderly key
// derives from). Signs through the CONNECTED wallet (`wallet` = useLabWallet(), so
// WalletConnect / embedded wallets work on phones); the injected extension wallet is
// only the fallback when no provider is handed in (rules in app/lib/agentSig.mjs).
export async function getAgentSig(address: string | null | undefined, wallet: LabWallet): Promise<string> {
  const key = `nexus_agent_sig_${String(address || "").toLowerCase()}`;
  if (address) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || "null");
      if (cached && typeof cached.sig === "string") return cached.sig;
    } catch { /* ignore */ }
  }
  const hasInjected = typeof window !== "undefined" && !!(window as unknown as { ethereum?: { request?: unknown } }).ethereum?.request;
  const sig: string = await signAgentMessage(address, wallet, { injected: hasInjected ? signWithInjected : null });
  try { sessionStorage.setItem(key, JSON.stringify({ sig })); } catch { /* ignore */ }
  return sig;
}

// The 24h trading session (auth v2 PR 4a, rules in app/lib/agentSession.mjs): one signature a day per
// wallet, kept on this device until it expires, sent as `session` instead of the permanent walletSig.
function deviceStore(): Storage | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

function injectedSigner() {
  const hasInjected = typeof window !== "undefined" && !!(window as unknown as { ethereum?: { request?: unknown } }).ethereum?.request;
  return hasInjected ? signWithInjected : null;
}

export async function getAgentSession(address: string | null | undefined, wallet: LabWallet, opts: { fresh?: boolean } = {}) {
  const addr = String(address || "");
  if (!addr) throw new Error(CONNECT_LINE);
  return getTradingSession(addr, {
    store: deviceStore(),
    fresh: !!opts.fresh,
    sign: (message: string) => signAgentMessage(address, wallet, { injected: injectedSigner(), message }),
  });
}

export function clearAgentSession(address: string | null | undefined): void {
  if (address) clearStoredSession(deviceStore(), address);
}

/**
 * One agent request with the right proof: `live` actions send walletSig, the rest a session (one fresh
 * re-sign if the server refused it, walletSig if sessions are off). `send` builds the body from `auth`.
 */
export async function agentAuthed<T>(
  address: string | null | undefined, wallet: LabWallet, live: boolean,
  send: (auth: { session?: object; walletSig?: string }) => Promise<T>,
): Promise<T> {
  return sendAgentAuthed({
    live,
    session: (o?: { fresh?: boolean }) => getAgentSession(address, wallet, o),
    walletSig: () => getAgentSig(address, wallet),
    clear: () => clearAgentSession(address),
    send,
  }) as Promise<T>;
}

/** Settings → "End all trading sessions": a fresh session ends every older one (agentSession.mjs endAllSessions). */
export async function endAllAgentSessions(address: string | null | undefined, wallet: LabWallet) {
  if (!address) throw new Error(CONNECT_LINE);
  return endAllSessions(address, {
    store: deviceStore(),
    sign: (message: string) => signAgentMessage(address, wallet, { injected: injectedSigner(), message }),
    post: (b: object) => agentRequest(`${AGENT_API}/v2/session/end-all`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b),
    }, { fallback: "The server didn’t take it. Nothing changed: try again." }),
  });
}

/** The device's session line for Settings. */
export function agentSessionStatus(address: string | null | undefined): string {
  return sessionStatusLine(deviceStore(), address, Date.now());
}

export function formatAgentTime(ms: number): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
}
