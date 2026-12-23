// ── The agent's wallet address + its 24h trading session ──
// Extracted from AgentView.tsx (god-file split). No JSX, no React.
// The localStorage key shapes (`orderly_…`) are written by the Orderly SDK, not by us.
import { signWithInjected } from "@/utils/injectedWallet";
import { signAgentMessage, CONNECT_LINE } from "@/lib/agentSig.mjs";
import { getTradingSession, clearStoredSession, sendAgentAuthed, endAllSessions, sessionStatusLine } from "@/lib/agentSession.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { AGENT_API } from "./agentTypes";
import type { LabWallet } from "@/hooks/useLabAuth";

function getOrderlyNetworkId(): string {
  return (localStorage.getItem("orderly_networkId") as string) || "mainnet";
}

export function getWalletAddress(): string | null {
  const networkId = getOrderlyNetworkId();
  return localStorage.getItem(`orderly_${networkId}_address`);
}

// Older versions kept the permanent signature in this tab (`nexus_agent_sig_{addr}`). Nothing reads it any more
// (4c), so any copy still here is deleted when this file loads.
(function dropOldAgentSig() {
  try {
    const old = Object.keys(sessionStorage).filter((k) => k.startsWith("nexus_agent_sig_"));
    for (const k of old) sessionStorage.removeItem(k);
  } catch { /* no storage: nothing kept */ }
})();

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
 * One agent request on the 24h session (one fresh re-sign if the server refused it). Going live goes through
 * agentLive instead, so `live` is always false here: true is a wiring mistake and sends nothing.
 */
export async function agentAuthed<T>(
  address: string | null | undefined, wallet: LabWallet, live: false,
  send: (auth: { session: object }) => Promise<T>,
): Promise<T> {
  if (live) throw new Error("A live action goes through agentLive.");
  return sendAgentAuthed({
    session: (o?: { fresh?: boolean }) => getAgentSession(address, wallet, o),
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
