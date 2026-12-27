// ── A position that closed without the agent closing it (borst 2026-12-26) ─────────────────────────────────────────────
// The stop resting on Orderly fired, its owner closed it by hand, or Orderly liquidated it. exec used to clear its record and
// count nothing, so the loss was missing from the daily loss limit, the losing-streak pause and the public live record.
// Now the close is read from Orderly and booked like any other:
//   1. GET /v1/trades: the account's fills in this market on the closing side since the position opened, oldest first, up to
//      the size the agent still held. Orders exec sent itself and already booked are left out.
//   2. GET /v1/position_history: says when it was a liquidation, and gives the closing price when the fills don't cover the size.
// P&L = the move from the agent's own entry to that price, the measure every other live close is booked in.
//
// An answer that can't be read is never "no loss": exec keeps the record, opens nothing and asks again every minute. After
// GONE_WAIT_MS it counts the loss at the worst price it knows (never a gain) in the limits only, and says so: an estimate never
// goes on the public record. Part of it closed the same way is booked as soon as its fills show (2026-12-27): `pos.outside_qty` =
// how much already is, oldest first. Pure; tests: outsideClose.test.mjs, liveExecution.test.mjs 1g.

export const GONE_WAIT_MS = 10 * 60_000;
export const OUTSIDE = "OUTSIDE";       // closed on Orderly by someone other than the agent
export const LIQUIDATED = "LIQUIDATED";

export const tradesPath = (symbol, since) => `/v1/trades?symbol=${encodeURIComponent(symbol)}&start_t=${Math.floor(since)}&size=500`;
export const historyPath = (symbol) => `/v1/position_history?symbol=${encodeURIComponent(symbol)}&limit=20`;

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
const rowsOf = (reply) => (reply && reply.success === true && Array.isArray(reply.data?.rows) ? reply.data.rows : null);
/** Less than this is float dust, not a missing piece of the position. */
export const dustOf = (pos) => Math.max(1e-8, (num(pos?.base_tick) || 0) / 2);

/** The order ids of the exits exec sent and booked itself. live_slip covers a position opened before `exit_orders` existed. */
export function ownExits(pos, liveSlip) {
  const slips = (Array.isArray(liveSlip) ? liveSlip : []).filter((r) => r?.symbol === pos.symbol && r.t >= pos.opened_at && (r.kind === "partial" || r.kind === "close") && r.order_id);
  return new Set([...(pos.exit_orders || []), ...slips.map((r) => r.order_id)].map(String));
}

/**
 * The fills that closed `need` of this position.
 * @returns {null | { qty: number, price: number|null, at: number|null, orderId: number|null, orders: string[] }} null = unreadable.
 *   qty can be less than `need`: Orderly's list doesn't show the rest (yet).
 */
export function closingFills(reply, { pos, need, ours = new Set() }) {
  const rows = rowsOf(reply);
  if (!rows) return null;
  const side = pos.direction === "LONG" ? "SELL" : "BUY", seen = new Set();
  const fills = rows
    .map((r) => ({ id: r?.id, symbol: r?.symbol, side: String(r?.side || "").toUpperCase(), order: r?.order_id, t: num(r?.executed_timestamp), px: num(r?.executed_price), q: Math.abs(num(r?.executed_quantity)) }))
    .filter((f) => f.symbol === pos.symbol && f.side === side && f.t >= pos.opened_at && f.px > 0 && f.q > 0 && !ours.has(String(f.order)))
    .filter((f) => f.id == null || (!seen.has(f.id) && seen.add(f.id)))
    .sort((a, b) => a.t - b.t || (num(a.id) || 0) - (num(b.id) || 0));
  let left = need, value = 0, at = null, orderId = null, orders = new Set(), booked = num(pos.outside_qty) || 0;
  for (const f of fills) {
    if (!(left > dustOf(pos))) break;
    const past = Math.min(f.q, booked); // on the record already
    booked -= past;
    if (!(f.q - past > dustOf(pos))) continue;
    const q = Math.min(f.q - past, left); // someone who sold more than the agent held closed the rest of their own
    value += q * f.px; left -= q; at = f.t; orderId = f.order ?? null; orders.add(String(f.order));
  }
  const qty = need - left;
  return { qty, price: qty > 0 ? value / qty : null, at, orderId, orders: [...orders] };
}

/** The account's closed-position row for it. null = unreadable; { found: false } = Orderly answered and doesn't show one (yet). */
export function closedPosition(reply, pos) {
  const rows = rowsOf(reply);
  if (!rows) return null;
  const row = rows
    .filter((r) => r?.symbol === pos.symbol && String(r.position_status ?? r.status).toLowerCase() === "closed" && String(r.side || "").toUpperCase() === pos.direction && num(r.close_timestamp) >= pos.opened_at)
    .sort((a, b) => num(a.close_timestamp) - num(b.close_timestamp))[0];
  if (!row) return { found: false };
  const px = Math.abs(num(row.avg_close_price)); // Orderly signs a short's prices
  return { found: true, price: px > 0 ? px : null, at: num(row.close_timestamp), liquidated: String(row.type || "").toLowerCase().startsWith("liquidat") || num(row.liquidation_id) > 0 };
}

/**
 * How `need` of this position closed, from the two reads. null = not known yet.
 * @returns {null | { price: number, at: number, orderId: number|null, liquidated: boolean }}
 */
export function outsideClose({ trades, history, pos, need, ours }) {
  const f = closingFills(trades, { pos, need, ours }), row = closedPosition(history, pos);
  const liquidated = !!row?.liquidated;
  if (f && need - f.qty <= dustOf(pos) && f.price > 0) return { price: f.price, at: f.at, orderId: f.orderId, liquidated };
  if (row?.found && row.price) return { price: row.price, at: row.at, orderId: f?.orderId ?? null, liquidated };
  return null;
}

/** The price to count a close at when nobody will say what it was: the worst of the prices known. */
export function worstPrice(pos, prices) {
  const px = prices.map(num).filter((p) => p > 0);
  return px.length ? (pos.direction === "LONG" ? Math.min(...px) : Math.max(...px)) : null;
}
