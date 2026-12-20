// Going live on the 24h session (auth v2 PR 4b-3, rules app/lib/agentSession.mjs sendAgentLive).
// Loaded ON DEMAND (`await import("./agentLive")`) by the handlers that go live, so none of it rides a
// route's first load. The session comes from agentKeys (one per wallet a day, kept on this device); the
// confirmation (§C challenge) is signed through the CONNECTED wallet only (no injected fallback, as the
// trading key's own code). walletSig is only the fallback when the server has sessions switched off.
import { sendAgentLive, LIVE_CONFIRM_ACTIONS } from "@/lib/agentSession.mjs";
import { confirmAction } from "@/lib/tradingKey.mjs";
import { signAgentMessage } from "@/lib/agentSig.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { getAgentSession, clearAgentSession, getAgentSig } from "./agentKeys";
import { AGENT_API } from "./agentTypes";
import type { LabWallet } from "@/hooks/useLabAuth";

export type LiveAction = "agent.activate" | "agent.config" | "agent.mode";
export type LiveAuth = { session?: object; nonce?: string; v2Sig?: string; walletSig?: string };

/**
 * One live agent request. `send(auth)` builds the body: with `auth.walletSig` (sessions off) it must add the
 * browser's Orderly key itself, the old path; with a session it sends none (the agent links to the trading key).
 */
export async function agentLive<T>(
  address: string, wallet: LabWallet, action: LiveAction, send: (auth: LiveAuth) => Promise<T>,
): Promise<T> {
  if (!LIVE_CONFIRM_ACTIONS.includes(action)) throw new Error("Not a live action.");
  return sendAgentLive({
    session: (o?: { fresh?: boolean }) => getAgentSession(address, wallet, o),
    clear: () => clearAgentSession(address),
    walletSig: () => getAgentSig(address, wallet),
    confirm: () => confirmAction({
      address,
      action,
      get: (path: string) => agentRequest(`${AGENT_API}${path}`, {}, { fallback: "The server didn’t answer the request." }),
      signMessage: (message: string) => signAgentMessage(address, wallet, { injected: null, message }),
    }),
    send,
  }) as Promise<T>;
}
