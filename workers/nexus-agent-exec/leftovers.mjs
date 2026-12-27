// ── Exits left behind by a closed position (borst 2026-12-27) ────────────────────────────────────────────────────────────────
// A trade is over, closed by the agent, by its owner or by Orderly, and a target, a stop or a trail may still rest on that market.
// Left there it would close the owner's NEXT position, and the agent opens nothing on a market where one rests (entryBlock). So once
// Orderly shows the market empty, every order that can only CLOSE a position is cancelled, whoever placed it: what it was for is
// gone. An order that could open one (a bracket, a plain stop, a limit) is never touched, and nothing is while a position is open.
// Pure; tests: leftovers.test.mjs, liveExecution.test.mjs 1m.

export const LEFTOVER_TRIES = 10; // looks (about minutes) before it is left to entryBlock, which says so in the skip log

const WORKING = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);
const EXITS = new Set(["TP_SL", "POSITIONAL_TP_SL", "TRAILING_STOP", "STOP"]);
const closes = (o) => o.reduce_only === true || o.type === "CLOSE_POSITION";

/** Every working order on this market that can only close a position: ids. null = the list couldn't be read. */
export function leftoverExits(reply, symbol) {
  if (reply?.success !== true || !Array.isArray(reply.data?.rows)) return null;
  return reply.data.rows.filter((o) => {
    if (o?.symbol !== symbol || !EXITS.has(o.algo_type) || (o.margin_mode ?? "CROSS") !== "CROSS") return false;
    if (!WORKING.has(String(o.root_algo_status ?? o.root_algo_order_status ?? o.algo_status ?? "").toUpperCase())) return false;
    const legs = Array.isArray(o.child_orders) ? o.child_orders.filter(Boolean) : [];
    // The order or every leg has to SAY it only closes. Orderly's position TP/SL is one by definition.
    return o.algo_type === "POSITIONAL_TP_SL" || closes(o) || (legs.length > 0 && legs.every(closes) && o.reduce_only !== false);
  }).map((o) => Number(o.algo_order_id ?? o.order_id)).filter((id) => Number.isSafeInteger(id) && id > 0);
}

/**
 * One look at each market waiting in `list` ([{ symbol, tries, skip? }], skip = an order already cancelled).
 * @param {{ orders(symbol): reply, qty(symbol): number|null, cancel(id, symbol): boolean }} io  the list is read BEFORE the position, so an
 *   exit its owner puts on a new position can't be in it
 * @returns {Promise<{ left: Array, cancelled: Record<string, number>, stuck: Array<{ id: number, symbol: string, tries: number }> }>}
 */
export async function sweepLeftovers(list, io) {
  const left = [], cancelled = {}, stuck = [];
  for (const it of Array.isArray(list) ? list : []) {
    if (!it?.symbol) continue;
    const again = () => { const tries = (Number(it.tries) || 0) + 1; if (tries < LEFTOVER_TRIES) left.push({ ...it, tries }); };
    let ids = null, qty = null;
    try { ids = leftoverExits(await io.orders(it.symbol), it.symbol); } catch { ids = null; }
    if (ids === null) { again(); continue; }
    ids = ids.filter((id) => id !== it.skip);
    if (!ids.length) continue;
    try { qty = await io.qty(it.symbol); } catch { qty = null; }
    if (qty === null || qty > 1e-9) { again(); continue; } // unread, a read trailing the close, or a new position of the owner's
    for (const id of ids) {
      let ok = false;
      try { ok = await io.cancel(id, it.symbol); } catch { ok = false; }
      if (ok) cancelled[it.symbol] = (cancelled[it.symbol] || 0) + 1; else stuck.push({ id, symbol: it.symbol, tries: 0 });
    }
  }
  return { left, cancelled, stuck };
}
