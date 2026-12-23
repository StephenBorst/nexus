// Browser wrapper for the trading key (auth v2 PR 4b-2, rules app/lib/tradingKey.mjs). Signs ONLY through the
// connected wallet's provider (useLabWallet): no injected-wallet fallback here, test-pinned. Loaded on demand
// by the Settings card (TradingKeyRow.tsx), so none of it rides a route's first load.
import { registerKey, removeKey, keyRowView, retireOldSignature, oldSignatureView } from "@/lib/tradingKey.mjs";
import { getTradingSession, clearStoredSession } from "@/lib/agentSession.mjs";
import { signAgentMessage } from "@/lib/agentSig.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { AGENT_API } from "./agentTypes";
import type { LabWallet } from "@/hooks/useLabAuth";

function deviceStore(): Storage | null {
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
}

function deps(address: string, wallet: LabWallet) {
  const signMessage = (message: string) => signAgentMessage(address, wallet, { injected: null, message });
  return {
    provider: wallet?.provider,
    walletAddress: wallet?.address || null,
    signMessage,
    session: (o?: { fresh?: boolean }) => getTradingSession(address, { store: deviceStore(), fresh: !!o?.fresh, sign: signMessage }),
    clear: () => clearStoredSession(deviceStore(), address),
    get: (path: string) => agentRequest(`${AGENT_API}${path}`, {}, { fallback: "The server didn’t answer the request." }),
    post: (path: string, body: object) => agentRequest(`${AGENT_API}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, { fallback: "The server refused the request. Nothing changed." }),
  };
}

export type KeyRow = ReturnType<typeof keyRowView>;

export type OldSignature = ReturnType<typeof oldSignatureView>;

export async function readKeyRow(address: string | null, now = Date.now()): Promise<KeyRow> {
  return (await readKeySettings(address, now)).row;
}

/** Key status + the agent's max hold, read once; the key row and the old-signature row as finished strings. */
export async function readKeySettings(address: string | null, now = Date.now()): Promise<{ row: KeyRow; old: OldSignature }> {
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) return { row: keyRowView({ address, status: null, now }), old: null };
  const lower = address.toLowerCase();
  const [k, a] = await Promise.all([
    agentRequest(`${AGENT_API}/v2/key/${lower}`, {}, {}),
    agentRequest(`${AGENT_API}/agent/${lower}`, {}, {}),
  ]);
  const off = !k.ok && k.status === 404 && (k.data as { error?: string } | null)?.error === "v2_keys_off";
  const cfg = (a.data as { config?: { maxHoldHours?: number } } | null)?.config;
  const hold = a.ok ? (cfg ? { maxHoldHours: cfg.maxHoldHours } : null) : a.status === 404 ? null : { unread: true };
  const row = keyRowView({ address, status: k.ok ? k.data : null, hold, now, off });
  const sig = (k.data as { oldSignature?: { off: boolean | null; keyOnRecord: boolean | null } } | null)?.oldSignature;
  return { row, old: oldSignatureView(k.ok ? sig : null, row) };
}

export function registerTradingKey(address: string, wallet: LabWallet) {
  return registerKey(address, deps(address, wallet));
}

export function removeTradingKey(address: string, wallet: LabWallet) {
  return removeKey(address, deps(address, wallet));
}

export function turnOffOldSignature(address: string, wallet: LabWallet) {
  return retireOldSignature(address, deps(address, wallet));
}
