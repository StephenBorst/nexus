// ── One live order, sent once and read back (borst 2026-12-24) ─────────────────────────────────────────────────────
// Every live order the agent sends (entry, DCA add, partial target, close) goes through sendOrder. Before this, exec
// trusted the POST: a lost reply could be sent again on the next tick, and a market order Orderly filled only in part was
// booked at its full size (Orderly cancels what the book can't fill), so the exits were sized to a position that didn't exist.
//
// The rules:
//   1. Each order carries a client_order_id worked out from what it is for, so the same signal always has the same id.
//   2. That id ALONE can't stop a double entry: Orderly refuses a repeated id only while the first order is still open, and
//      a market order is finished in milliseconds. So an entry also holds a lock on its id, and Orderly's own order list
//      is searched for the id before anything is sent.
//   3. "Not there" is only ever a list Orderly answered successfully without our id in it. An error is never "not there"
//      (its code for a missing record is the same -1000 it uses for a server fault).
//      The order's own page (by our id) is asked first: the list holds 50, and its owner's orders can bury ours.
//   4. A POST with no clear answer is looked up, never sent again, until Orderly has said for UNSEEN_MS that it isn't there: its lists
//      can trail an order by a minute. "Try again", "duplicate" and "unknown error" are not clear answers (UNCLEAR).
//   5. What is booked is what Orderly says was EXECUTED. A remainder still working is cancelled first.
// Pure orchestration: the network, the lock and the clock come in through `io`. Tests: liveOrder.test.mjs, liveExecution.test.mjs.

import { riskTaken } from "../../app/lib/riskSizing.mjs";

export const FILL_POLLS = 6;          // reads of an order that isn't finished yet, before the rest is cancelled
export const FILL_WAIT_MS = 400;
export const AFTER_CANCEL_POLLS = 4;
export const LOOKUP_POLLS = 4;        // how often a lost reply is looked for by its id
export const LOOKUP_WAIT_MS = 600;
export const CLAIM_TTL_MS = 10 * 60_000; // longer than a signal lives (exec drops one older than 10 min)
export const UNSEEN_MS = 3 * 60_000;  // an order that may have gone out is looked for this long before it is let go
export const UNCLEAR = new Set([-1000, -1007, -1011, -1012]); // unknown error · duplicate · "network error, try again" · "rejected by an internal module, try again"
export const CID_MAX = 36;            // Orderly's limit on a client_order_id

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** What an entry is for, in time: the read's own event, the alert, the directive or the copied position. Never "now". */
export function entryStamp(signal) {
  if (!signal) return null;
  if (signal.source === "DIRECTIVE") return signal.directive?.id != null && signal.directive.id !== "" ? `d:${signal.directive.id}` : null;
  if (signal.source === "COPY") return signal.key ? `c:${signal.key}` : null;
  const t = num(signal.source ? signal.timestamp : signal.sourceT ?? signal.timestamp);
  return t > 0 ? `t:${t}` : null;
}

/** "nx" + 32 hex of sha256 over the parts: the same inputs always give the same id. */
export async function clientOrderId(...parts) {
  if (!parts.length || parts.some((p) => p === null || p === undefined || p === "")) return null;
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.map(String).join("|"))));
  return `nx${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}`;
}

/** Is this an id the agent made? A hand-placed order never carries one. */
export const isAgentOrder = (cid) => /^nx[0-9a-f]{32}$/.test(String(cid ?? ""));

/** agent + strategy + market + side + signal time. null = no usable signal time, so no order. */
export const entryOrderId = (address, config, signal) => clientOrderId(
  "entry", String(address).toLowerCase(), signal?.source || config?.read || config?.signalMode || "CONFLUENCE", signal?.symbol, signal?.direction, entryStamp(signal));

/** A difference of two sizes without float dust (0.3 - 0.1 = 0.19999999999999998, which Orderly refuses). Never below 0. */
export const trimQty = (qty) => Math.max(0, parseFloat(Number(qty).toFixed(8)));

/** The planned position with the size, price and risk of what actually filled. Exits are sized from this, nothing else. */
export function filledPosition(plan, { qty, price, source, orderId, at }) {
  return {
    ...plan, entry_price: price, entry_fill: source, qty, remaining_qty: qty, opened_at: at, order_id: orderId,
    ...(plan.sizing === "RISK" ? { risk_usd: riskTaken(qty, price, plan.slPercent) } : {}),
    ...(plan.dca ? { base_entry_price: price, avg_entry: price, total_qty: qty } : {}),
  };
}

const DONE = new Set(["FILLED", "CANCELLED", "REJECTED", "COMPLETED"]);

/** One Orderly order row, in the three things exec needs. null = not an order row. */
export function orderView(row) {
  if (!row || typeof row !== "object") return null;
  const id = num(row.order_id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const status = String(row.status || "").toUpperCase();
  const q = [row.total_executed_quantity, row.executed_quantity, row.executed].map(num).find((v) => Number.isFinite(v));
  const asked = num(row.quantity ?? row.order_quantity);
  // FILLED with no executed field = all of it. Any other status with none = unknown, never 0.
  const executed = Number.isFinite(q) ? Math.abs(q) : status === "FILLED" && asked > 0 ? asked : null;
  const px = num(row.average_executed_price);
  return { id, cid: row.client_order_id ?? null, status, done: DONE.has(status), executed, price: px > 0 ? px : null };
}

/** GET /v1/orders → the row with our id. null = unreadable; { found:false } = Orderly answered and it isn't there. */
export function findByCid(reply, cid) {
  if (!reply || reply.success !== true || !Array.isArray(reply.data?.rows)) return null;
  const row = reply.data.rows.find((r) => r && r.client_order_id === cid);
  if (!row) return { found: false };
  const order = orderView(row);
  return order ? { found: true, order } : null;
}

/**
 * Is it safe to open here? Orderly must say, successfully, that this market is flat and nothing rests on it.
 * @returns {string|null} null = safe, else why not. Anything unreadable = not safe.
 */
export function entryBlock({ positionQty, orders, algos }) {
  if (positionQty === null || positionQty === undefined || !Number.isFinite(positionQty)) return "couldn’t read the open position on Orderly";
  if (positionQty > 1e-9) return "a position is already open in this market on Orderly";
  const rows = (r) => (r && r.success === true && Array.isArray(r.data?.rows) ? r.data.rows : null);
  const o = rows(orders), a = rows(algos);
  if (!o) return "couldn’t read the open orders on Orderly";
  if (!a) return "couldn’t read the resting stops on Orderly";
  if (o.length) return "an open order is already resting in this market on Orderly";
  if (a.length) return "a stop or target is already resting in this market on Orderly";
  return null;
}

/** An order sent at `sentAt` that Orderly doesn't show: may it be taken as never placed? `sure` = its own page said so too, not just the list. */
export const letGo = (sentAt, sure, now) => now - sentAt >= (sure ? UNSEEN_MS : CLAIM_TTL_MS);

/** Look for one order by our id. null = can't tell · { found: false, sure } · { found: true, order } */
async function lookUp(io, cid) {
  const one = io.find ? await tryRead(() => io.find(cid)) : null; // { order: row } | { missing: true } | null
  const order = one?.order?.client_order_id === cid ? orderView(one.order) : null;
  if (order) return { found: true, order };
  const l = findByCid(await tryRead(() => io.list()), cid);
  return l && !l.found ? { found: false, sure: !!one?.missing } : l;
}

const tryRead = async (fn) => { try { return await fn(); } catch { return null; } };

/** Read one order until it is finished; cancel what is still working, then read again. */
async function settle(io, first, cid) {
  let o = first;
  const read = async () => {
    const byId = o?.id ? orderView((await tryRead(() => io.get(o.id)))?.data) : null;
    if (byId) return byId;
    const l = findByCid(await tryRead(() => io.list()), cid); // the order's own endpoint didn't answer: the list may
    return l?.found ? l.order : null;
  };
  const poll = async (n) => {
    for (let i = 0; i < n && !(o.done && o.executed !== null); i++) {
      if (i) await io.sleep(FILL_WAIT_MS);
      o = (await read()) || o;
    }
  };
  await poll(FILL_POLLS);
  if (!o.done) {
    await tryRead(() => io.cancel(o.id));
    await io.sleep(FILL_WAIT_MS);
    await poll(AFTER_CANCEL_POLLS);
  }
  if (o.executed === null) return { state: "unknown", orderId: o.id };
  if (!o.done && !(o.executed > 0)) return { state: "unknown", orderId: o.id };
  if (!o.done) return { state: "open", orderId: o.id, qty: o.executed, price: o.price };
  return o.executed > 0 ? { state: "filled", orderId: o.id, qty: o.executed, price: o.price } : { state: "none", orderId: o.id };
}

/**
 * Send one order at most once, and say what Orderly executed.
 * @param {object} p
 * @param {string} p.cid        client_order_id
 * @param {object} p.body       the POST /v1/order body without the id
 * @param {boolean} [p.lookOnly]  never send: only say what became of an order already sent under this id ("absent" = not there)
 * @param {number} [p.sentAt]     an earlier try with this id may have gone out then: until it can be let go (letGo) this never sends
 * @param {boolean} [p.fresh]     this id was never sent, so skip the look first (closes: a failed read must not hold an exit)
 * @param {object} p.io  { away?(): boolean  (Orderly isn't answering anyone: look once, not LOOKUP_POLLS times),
 *                         find?(cid): Promise<{ order: object } | { missing: true }>  (GET /v1/client/order/{cid}), list(), get(id), cancel(id), post(body), sleep(ms),
 *                         claim?(): Promise<null | { release(): Promise<void> }>  (null = someone else holds this id),
 *                         journal?(): Promise<void>  (written after the claim, before the POST; a throw = nothing is sent) }
 * @returns {Promise<{ state: "filled"|"open"|"none"|"absent"|"refused"|"busy"|"unread"|"unknown", orderId?: number, qty?: number, price?: number|null, earlier?: boolean, why?: string }>}
 *   filled = finished, `qty` executed · open = executed so far, the rest couldn't be cancelled · none = finished, nothing executed
 *   refused = Orderly said no, nothing placed · busy = another run holds it · unread = couldn't check first, nothing sent
 *   unknown = it may have been placed and couldn't be found yet: never resend, look again
 */
export async function sendOrder({ cid, body, lookOnly = false, fresh = false, sentAt = null, io }) {
  if (!cid) return { state: "refused", why: "no order id" };
  if (lookOnly || !fresh) {
    const before = lookOnly || sentAt ? await lookUp(io, cid) : findByCid(await tryRead(() => io.list()), cid);
    if (before === null) return { state: "unread" };
    if (before.found) return { ...(await settle(io, before.order, cid)), earlier: true };
    if (lookOnly) return { state: "absent", sure: before.sure };
    if (sentAt && !letGo(sentAt, before.sure, Date.now())) return { state: "unknown", why: "Orderly doesn’t show it yet" };
  }
  let claim = null;
  if (io.claim) {
    claim = await io.claim(); // throws when the lock can't be reached: nothing sent
    if (!claim) return { state: "busy" };
  }
  if (io.journal) {
    try { await io.journal(); }
    catch (e) { try { await claim?.release(); } catch { /* it runs out on its own */ } throw e; }
  }
  let reply = null, why = null;
  try { reply = await io.post({ ...body, client_order_id: cid }); } catch (e) { why = e?.message || "no answer"; }
  if (reply?.success === true) {
    const id = num(reply.data?.order_id);
    if (Number.isSafeInteger(id) && id > 0) return settle(io, { id, status: "NEW", done: false, executed: null, price: null }, cid);
  }
  // Refused, or no clear answer. Either way the list decides: an order under our id is ours whatever the reply said.
  const refused = reply?.success === false && !UNCLEAR.has(Number(reply.code));
  let read = false;
  for (let i = 0; i < (refused || io.away?.() ? 1 : LOOKUP_POLLS); i++) {
    if (!refused) await io.sleep(LOOKUP_WAIT_MS);
    const l = refused ? findByCid(await tryRead(() => io.list()), cid) : await lookUp(io, cid);
    if (l?.found) return settle(io, l.order, cid);
    if (l) read = true;
  }
  if (refused && read) {
    try { await claim?.release(); } catch { /* it runs out on its own */ }
    return { state: "refused", why: String(reply.message || reply.code || "refused") };
  }
  return { state: "unknown", why: why || String(reply?.message || reply?.code || "no clear answer") };
}
