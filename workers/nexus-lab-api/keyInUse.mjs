// ── Is the wallet's v2 key still signing for something? (auth v2 step 3b follow-up) ─────────────────
// /v2/key/remove (routes-key.mjs) must not pull the key out from under a live agent position or a
// running TWAP that signs with it through a pointer (agentAuth.mjs v2KeyPointer): Orderly would refuse
// the close, and the position would be left with nothing able to manage it.
// Also while a live (ASSISTED / AUTONOMOUS) agent is switched on and points at the key, even when flat
// (borst 2026-12-20, 4b-3): its next entry would sign with a key that is gone. Deactivate it first.
// A read that fails refuses (`key_use_unread`): an unread state is never "free to remove".
// Reads only the pointers, the config and the two states. → null (free to remove) | { error, hint } for a 409.
import { KEY_POINTER_REF } from "./agentAuth.mjs";
import { placesNoOrders } from "../../app/lib/dryRun.mjs";

const isPointer = (rec) => !!rec && rec.v === 2 && rec.ref === KEY_POINTER_REF;

export async function keyInUse(kv, address) {
  const a = String(address).toLowerCase();
  const UNREAD = Symbol("unread");
  const read = async (k) => {
    let raw;
    try { raw = await kv.get(k); } catch { return UNREAD; }
    try { return JSON.parse(raw || "null"); } catch { return UNREAD; }
  };
  const [agentKey, state, config, twapKey, twap] = await Promise.all([read(`agent:key:${a}`), read(`agent:state:${a}`), read(`agent:config:${a}`), read(`twap:key:${a}`), read(`twap:${a}`)]);
  if ([agentKey, state, config, twapKey, twap].includes(UNREAD)) {
    return { error: "key_use_unread", hint: "Couldn’t read whether the agent or a TWAP still uses this key. Nothing was removed: try again." };
  }
  if (isPointer(agentKey) && state?.current_position && !state.current_position.paper) {
    return { error: "agent_position_open", hint: "The agent holds a live position on this key. Kill the agent (it closes first) or close the position, then remove the key." };
  }
  if (isPointer(agentKey) && state?.active && config && !placesNoOrders(config.mode)) {
    return { error: "agent_live", hint: "Your live agent is on and trades with this key. Switch it to paper or deactivate it first, then remove the key." };
  }
  if (isPointer(twapKey) && twap?.status === "ACTIVE") {
    return { error: "twap_active", hint: "A TWAP is running on this key. Cancel it first, then remove the key." };
  }
  return null;
}
