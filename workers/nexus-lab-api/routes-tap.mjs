// ── POST /agent/:address/tap {action: "breakeven" | "half", trade} ───────────────────────────────────────────────────
// The Lab's two buttons on the agent's open trade (rules app/lib/tradeTaps.mjs). It writes one ask and nothing exec owns:
// exec checks the price, acts and answers on the position. Call it only after the owner check (requireOwner) passed.
// No confirmation signature: both only ever take risk off.
import { TAP_KINDS, tapAsked, tapBlocked, tapKey, tapSent, tradeIdOf } from "../../app/lib/tradeTaps.mjs";

const no = (status, error, hint) => ({ status, body: { ok: false, error, hint } });

/** `trade` = the trade the owner was looking at (tradeIdOf): the agent may have closed it and opened another since. */
export async function handleAgentTap({ kv, address, body, now = Date.now() }) {
  const kind = body?.action;
  if (!TAP_KINDS.includes(kind)) return no(400, "bad_action", `action is ${TAP_KINDS.map((k) => `"${k}"`).join(" or ")}.`);
  let pos;
  try { pos = JSON.parse((await kv.get(`agent:state:${address}`)) || "null")?.current_position ?? null; } catch { return no(503, "state_unread", "Your agent’s record couldn’t be read. Nothing was sent: try again in a moment."); }
  const b = tapBlocked(pos, kind);
  if (b) return no(409, b.error, `${b.line} Nothing was sent.`);
  const trade = tradeIdOf(pos);
  if (body.trade !== trade) return no(409, "trade_changed", "That trade is no longer the one open. Nothing was sent: look at the card again.");
  if (await kv.get(`agent:kill:${address}`)) return no(409, "kill_pending", "KILL is already closing this trade.");
  // A second tap while the first is still waiting is the same ask, not another half.
  const waiting = tapAsked(await kv.get(tapKey(kind, address)), pos, kind, now);
  const at = waiting && !waiting.late ? waiting.at : now;
  if (at === now) await kv.put(tapKey(kind, address), JSON.stringify({ at, trade }), { expirationTtl: 1200 });
  return { status: 200, body: { ok: true, action: kind, at, message: tapSent(kind) } };
}
