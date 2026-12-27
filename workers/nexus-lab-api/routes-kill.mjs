// ── POST /agent/:address/kill — the kill switch, the route half ──────────────────────────────────
// Sets the dedicated agent:kill:{addr} flag and nothing else that exec needs: the KEY and the
// agent:users entry stay, because exec closes the open position WITH that key and only reads wallets
// on that list (nexus-agent-exec/killSwitch.mjs then deletes the key and stops the agent).
// Before 2026-11-06 this route deleted both, so exec never saw the flag and a killed live position
// was left open with nothing managing it. A wallet missing from the list (an earlier kill) is put
// back on it, so a second press reaches exec too.
//
// The same KILL also goes to the wallet's lock (setMark, lock.mjs), which a tick already running can see at once; KV can take a
// minute. A lock that can't be reached changes nothing: the flag in KV is the one that counts.
//
// Call it only after the owner check (requireOwner) passed.
import { onUserList } from "./agentSwitch.mjs";
import { LOCK_KEYS, setMark } from "./lock.mjs";

export async function handleAgentKill({ kv, env, address }) {
  await kv.put(`agent:kill:${address}`, "1");
  try { await setMark(env, LOCK_KEYS.agentLive(address)); } catch (e) { console.error("[kill] lock not told:", e.message); }
  await onUserList(kv, address);
  return {
    body: {
      ok: true,
      message: "Kill switch set. Within about a minute the agent closes its open position, stops, and deletes its key. If Orderly doesn’t confirm the close, it keeps trying every minute.",
    },
  };
}
