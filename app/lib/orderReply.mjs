// Reading Orderly's answer to an order (moved here from bracketExec.mjs, 2026-12-23, so Simple Trade reads replies by the
// same rules without loading the Bracket Ticket). Pure; tested through bracketExec.test.mjs and simpleTicket.test.mjs.

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** A failure's message in plain words (Orderly's own message when it gave one). */
export function errWords(e) {
  if (!e) return "no answer";
  if (typeof e === "string") return e;
  const m = e.message || e.msg;
  return m ? String(m) : "no answer";
}
/** Did Orderly ANSWER and refuse (an HTTP error with a status / code), or did no answer come back at all? A 5xx is a gateway
 *  giving up, not Orderly refusing: the order may have gone through, so it counts as no answer (2026-12-23). */
export const answered = (e) => !!e && !(num(e.status) >= 500) && (num(e.status) != null || num(e.code) != null);

/** The order id from a POST /v1/order reply, or null. */
export function orderIdFrom(reply) {
  if (!reply || reply.success !== true) return null;
  const id = num(reply.data?.order_id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Our entry, read back from a GET /v1/orders reply.
 * @returns {null | { state: "filled"|"partial"|"working"|"dead", price: number|null, qty: number }} null = unreadable
 */
export function entryFrom(reply, orderId) {
  if (!reply || reply.success !== true || !Array.isArray(reply.data?.rows)) return null;
  const row = reply.data.rows.find((r) => r && num(r.order_id) === num(orderId));
  if (!row) return { state: "working", price: null, qty: 0 };
  const st = String(row.status || "").toUpperCase();
  const qty = num(row.executed_quantity ?? row.executed ?? row.total_executed_quantity) ?? 0;
  const px = num(row.average_executed_price);
  const price = px > 0 ? px : null;
  if (st === "FILLED" && price) return { state: "filled", price, qty: qty > 0 ? qty : num(row.quantity ?? row.order_quantity) ?? 0 };
  if (st === "PARTIAL_FILLED") return { state: "partial", price, qty };
  if (["CANCELLED", "REJECTED", "COMPLETED"].includes(st)) return qty > 0 && price ? { state: "filled", price, qty } : { state: "dead", price: null, qty: 0 };
  return { state: "working", price, qty };
}
