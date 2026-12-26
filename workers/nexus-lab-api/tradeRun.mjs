// ── One trade from chat, start to finish (borst 2026-12-26, step 3A) ─────────────────────────────────────────────────
// What POST /trade and POST /close-position do once the wallet is proven and the request is checked (routes-trade.mjs).
// Before this: the reply said "ok" when Orderly refused the stop, a lost reply could be sent twice, a refused leverage
// change was ignored, and a close was sized from the dollars typed instead of the position.
//
// The rules:
//   1. The stop and target ride INSIDE the entry (Orderly's BRACKET, as the Trade page sends it), so Orderly never holds
//      one without the other. Then the stop is looked for in Orderly's own list.
//   2. Not there after several reads = this trade is closed again: reduce-only, never more than this trade added.
//   3. One trade, once. The id comes from the wallet and the trade itself, a lease on it is held for 10 minutes, and
//      Orderly's lists are searched for it first. No clear answer = looked up (orders, then the position), never sent again.
//   4. A refused or unanswered leverage change = nothing is placed.
//   5. "Done" is only said about something Orderly showed us. Otherwise the answer is "check your positions".
// Pure orchestration: the network, the lock and the clock come in through `io`. Tests: tradeRun.test.mjs, routes-trade.test.mjs.
import { sendOrder, clientOrderId, orderView, trimQty, CLAIM_TTL_MS } from "../nexus-agent-exec/liveOrder.mjs";
import { exchangePositionRows } from "../nexus-agent-exec/logic.mjs";
import { algoOrderIdFrom } from "../nexus-agent-exec/backstop.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { tickPrice } from "../../app/lib/tickPrice.mjs";

export const REPEAT_MS = CLAIM_TTL_MS; // the same trade asked again inside this is a retry, not a second trade
export const STOP_READS_MS = [300, 500, 800, 1200, 1600, 2000]; // waits before each look for the stop
export const CLOSE_TRIES = 3;
const MAX_REPEATS = 5; // ids tried when an earlier one is spent on an order that never filled

export const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
export const up = (v) => String(v ?? "").toUpperCase();
export const attempt = async (fn) => { try { return { reply: await fn(), why: null }; } catch (e) { return { reply: null, why: String(e?.message || "no answer") }; } };
export const words = (r) => String(r.reply?.message || r.reply?.code || r.why || "no answer");
export const modeOf = (o) => (up(o?.margin_mode) === "ISOLATED" ? "ISOLATED" : "CROSS");
const q = encodeURIComponent;
/** An order or exit still working at Orderly: the statuses the agent (backstop.mjs) and the Trade page read as live. */
export const LIVE = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);

/** @typedef {{ call: (method: string, path: string, body?: object) => Promise<any>, lease: (key: string, ttlMs: number) => Promise<null | { release: () => Promise<void> }>,
 *   sleep: (ms: number) => Promise<any>, now: () => number }} Io `call` throws when there was no clear answer (timeout, 5xx, not JSON) */

// ── Reading Orderly ──
/** This market's open rows, or null when the positions can't be read (never "flat"). */
export async function positionRows(io, symbol, tries = 2) {
  for (let i = 0; i < tries; i++) {
    if (i) await io.sleep(500);
    const rows = exchangePositionRows((await attempt(() => io.call("GET", "/v1/positions"))).reply);
    if (rows) return rows.filter((r) => r?.symbol === symbol && Number.isFinite(num(r.position_qty)) && num(r.position_qty) !== 0);
  }
  return null;
}
export const signedQty = (rows, mode) => rows.filter((r) => modeOf(r) === mode).reduce((s, r) => s + num(r.position_qty), 0);

export const rowsOf = (reply) => (reply?.success === true && Array.isArray(reply.data?.rows) ? reply.data.rows : null);
export const algoRows = async (io, symbol) => rowsOf((await attempt(() => io.call("GET", `/v1/algo/orders?symbol=${q(symbol)}&page=1&size=100`))).reply);
export const plainRows = async (io, symbol) => rowsOf((await attempt(() => io.call("GET", `/v1/orders?symbol=${q(symbol)}&page=1&size=100`))).reply);

/** A BRACKET's own row, in the shape sendOrder reads a plain order. */
export function bracketAsOrder(o) {
  const asked = num(o.quantity), read = [o.total_executed_quantity, o.executed_quantity].map(num).find(Number.isFinite);
  const ex = up(o.algo_status) === "FILLED" && !(read > 0) ? undefined : read; // FILLED with nothing executed = the field isn't kept there, never "0 filled"
  return { order_id: o.algo_order_id, client_order_id: o.client_order_id, quantity: o.quantity, side: o.side, created_time: o.created_time,
    status: ex > 0 && ex >= asked * 0.999 ? "FILLED" : up(o.algo_status), total_executed_quantity: ex, average_executed_price: o.average_executed_price };
}

/** The order sent under `cid`, plain or bracket. null = can't tell · { row: null } = Orderly answered and it isn't there. */
export async function findByOurId(io, cid, plain, algos) {
  if (!plain || !algos) return null;
  const p = plain.find((r) => r?.client_order_id === cid);
  const brackets = algos.filter((o) => o?.algo_type === "BRACKET");
  const a = brackets.find((o) => o.client_order_id === cid);
  // The bracket's row first: the entry it triggers may be listed as a plain order too.
  if (a) return { row: bracketAsOrder(a), bracket: true };
  if (p) return { row: p, bracket: false };
  if (brackets.every((o) => o.client_order_id !== undefined && o.client_order_id !== null)) return { row: null };
  // Some brackets are listed without our id (Orderly's docs don't promise it): ask for this one by name.
  const { reply } = await attempt(() => io.call("GET", `/v1/algo/client/order/${q(cid)}`));
  if (!reply) return null;
  return reply.success === true && reply.data?.algo_order_id ? { row: bracketAsOrder({ ...reply.data, client_order_id: cid }), bracket: true } : { row: null };
}

export const OVER = new Set(["CANCELLED", "CANCELED", "REJECTED", "FILLED", "COMPLETED", "EXPIRED"]);
const DEAD_ROOT = new Set(["CANCELLED", "CANCELED", "REJECTED"]);
/**
 * Every sized TP / SL group still working in this market, with where its legs sit. A group inside a bracket whose entry
 * filled counts as working; one whose bracket was cancelled or refused before anything filled doesn't.
 */
export function workingExits(rows, symbol) {
  const out = [];
  // Entries still waiting to fill: an exit that belongs to one of them isn't protecting anything yet, and closing a position must leave it.
  const waiting = new Set((rows ?? []).filter((o) => o?.algo_type === "BRACKET" && LIVE.has(up(o.algo_status ?? o.root_algo_status))).map((o) => num(o.algo_order_id)));
  const walk = (o, root) => {
    if (!o || o.symbol !== symbol) return;
    if (o.algo_type === "TP_SL") {
      // Its own status decides; the root's only when it has none (a part-filled market bracket ends CANCELLED with its stop live).
      if (!LIVE.has(up(o.algo_status ?? o.root_algo_status ?? o.root_algo_order_status))) return;
      const leg = (type) => {
        const l = (o.child_orders ?? []).find((c) => c?.algo_type === type);
        return l && String(l.is_activated) !== "false" && !OVER.has(up(l.algo_status)) && num(l.trigger_price) > 0 ? num(l.trigger_price) : null;
      };
      const stop = leg("STOP_LOSS"), target = leg("TAKE_PROFIT");
      const rootId = num(root?.algo_order_id ?? o.root_algo_order_id ?? o.algo_order_id);
      // resting = it belongs to an entry still waiting (a close must leave it) · waiting = it also still sits inside that order, so it isn't on.
      if (stop !== null || target !== null) out.push({ id: num(o.algo_order_id), rootId, inBracket: !!root, resting: waiting.has(rootId), waiting: !!root && waiting.has(rootId), mode: modeOf(root ?? o), qty: num(o.quantity ?? root?.quantity), stop, target });
      return;
    }
    if (o.algo_type === "BRACKET" && (!DEAD_ROOT.has(up(o.algo_status)) || num(o.total_executed_quantity ?? o.executed_quantity) > 0)) (o.child_orders ?? []).forEach((c) => walk({ symbol: o.symbol, ...c }, o));
  };
  (rows ?? []).forEach((o) => walk(o, null));
  return out;
}
export const same = (a, b) => a === b || Math.abs(a - b) <= Math.abs(b) * 1e-9;

/** Look for our stop (and target) in Orderly's list, several times. `skip` = exits that were there before this trade. */
export async function lookForExits(io, p, qty, skip = new Set()) {
  let read = false;
  for (const ms of STOP_READS_MS) {
    await io.sleep(ms);
    const rows = await algoRows(io, p.symbol);
    if (!rows) continue;
    read = true;
    const ours = workingExits(rows, p.symbol).filter((x) => x.mode === "CROSS" && !x.waiting && !skip.has(x.id) && (!Number.isFinite(x.qty) || x.qty >= qty * 0.999));
    const hit = ours.find((x) => (p.stop ? x.stop !== null && same(x.stop, p.stop) : x.target !== null && same(x.target, p.target)));
    if (hit) return { seen: true, target: !p.target || ours.some((x) => x.target !== null && same(x.target, p.target)) };
  }
  return { seen: false, target: false, read };
}

// ── Closing ──
/**
 * Close up to `qty` of what sits above `base`, reduce-only, and keep going until Orderly shows it closed.
 * @returns {Promise<{ closed: boolean, left: number|null, qty: number, price: number|null, why: string|null, unsure: boolean }>} left null = can't say ·
 *   unsure = some close went unanswered, so it may still arrive
 */
export async function closeDown(io, { symbol, dir, qty, base = 0, mode = "CROSS", seed }) {
  const opened = async () => { const rows = await positionRows(io, symbol); return rows ? trimQty(dir * (signedQty(rows, mode) - base)) : null; };
  let left = trimQty(qty), done = 0, cost = 0, priced = true, unsure = false, doubt = false, why = null;
  const result = (closed, l) => ({ closed, left: l, qty: trimQty(done), price: done > 0 && priced ? cost / done : null, why, unsure: doubt });
  for (let i = 0; i < CLOSE_TRIES; i++) {
    if (i) await io.sleep(500);
    const now = await opened();
    if (now === 0) return result(true, 0);
    // After a close nobody answered for: only go on when the position says what is left, and never into a position that was there before.
    if (unsure && (now === null || base * dir > 0)) break;
    const size = now === null ? left : Math.min(left, now);
    const cid = await clientOrderId("close", seed, i);
    const r = await sendOrder({ cid, fresh: true, io: plainIo(io, symbol),
      body: { symbol, order_type: "MARKET", side: dir > 0 ? "SELL" : "BUY", order_quantity: size, reduce_only: true, margin_mode: mode } });
    unsure = r.state === "unknown" || r.state === "unread";
    doubt ||= unsure;
    if (r.why) why = r.why;
    if (r.qty > 0) {
      left = trimQty(left - r.qty); done += r.qty;
      if (r.price > 0) cost += r.qty * r.price; else priced = false;
      if (left <= 0) return result(true, 0);
    }
  }
  const end = await opened();
  if (end === 0) return result(true, 0);
  return result(false, end === null ? null : Math.min(end, trimQty(qty)));
}

const plainIo = (io, symbol) => ({
  list: () => io.call("GET", `/v1/orders?symbol=${q(symbol)}&page=1&size=100`),
  get: (id) => io.call("GET", `/v1/order/${id}`),
  cancel: (id) => io.call("DELETE", `/v1/order?order_id=${q(id)}&symbol=${q(symbol)}`),
  post: (body) => io.call("POST", "/v1/order", body),
  sleep: io.sleep,
});
export const cancelAlgo = (io, id, symbol) => attempt(() => io.call("DELETE", `/v1/algo/order?order_id=${q(id)}&symbol=${q(symbol)}`));

/** Orderly's "created" reply for an algo order: the id in `data`, or in `data.rows`, as the agent (backstop.mjs) reads it. */
export function asCreated(reply) {
  if (reply?.success !== true) return reply;
  const row = reply.data?.rows?.find((r) => r?.algo_type === "BRACKET");
  const id = algoOrderIdFrom(row ? { success: true, data: row } : reply);
  return id ? { success: true, data: { order_id: id } } : reply;
}

/** The same for a BRACKET. `stillFlat()` true = the entry added nothing, so cancelling it can't take a live stop away. */
const bracketIo = (io, symbol, cid, stillFlat) => ({
  list: async () => {
    const hit = await findByOurId(io, cid, [], await algoRows(io, symbol));
    return hit ? { success: true, data: { rows: hit.row ? [hit.row] : [] } } : null;
  },
  get: async (id) => { const r = await io.call("GET", `/v1/algo/order/${id}`); return r?.success === true && r.data ? { success: true, data: bracketAsOrder(r.data) } : r; },
  cancel: async (id) => { if (await stillFlat()) await cancelAlgo(io, id, symbol); },
  post: async (body) => asCreated(await io.call("POST", "/v1/algo/order", body)),
  sleep: io.sleep,
});

// ── The order ──
/** The entry (`price` = a limit order). With a stop or target it is one BRACKET order, as the Trade page sends it (pinned to simpleTicket.mjs by test). */
export function entryBody(p) {
  const buy = p.side === "BUY";
  const type = p.price ? "LIMIT" : "MARKET";
  const body = { symbol: p.symbol, order_type: type, side: p.side, reduce_only: !!p.reduce, order_quantity: p.qty, margin_mode: p.mode ?? "CROSS", ...(p.price ? { order_price: p.price } : {}) };
  if (!p.stop && !p.target) return { algo: false, body };
  const child = (algo_type, trigger_price) => ({ algo_type, side: buy ? "SELL" : "BUY", type: "MARKET", trigger_price, symbol: p.symbol, reduce_only: true });
  return { algo: true, body: { ...body, algo_type: "BRACKET", quantity: p.qty, type, ...(p.price ? { price: p.price } : {}),
    child_orders: [{ symbol: p.symbol, algo_type: "TP_SL", child_orders: [p.target && child("TAKE_PROFIT", p.target), p.stop && child("STOP_LOSS", p.stop)].filter(Boolean) }] } };
}

// ── What we say ──
export const NO_STOP = "No stop set. Nothing closes this position for you if the price goes against you.";
export const answer = (status, body) => ({ status, body: { ok: status === 200, ...body } });
export const refuse = (status, error, message, more = {}) => answer(status, { error, message, ...more });
export const nothing = (status, error, why, more) => refuse(status, error, `Nothing was placed this time. ${why}`, more);
const AGAIN = "To place it a second time on purpose, send the same request with a new `clientOrderId` (any text you haven’t used).";

export const sizeText = (qty, coin) => `${Number(qty).toLocaleString("en-US", { maximumFractionDigits: 8 })} ${coin}`;

/** The trade as it stands, after a fill. */
export function tradeReply(p, { qty, price, orderId, exits, already = false }) {
  const verb = p.reduce ? "Closed" : p.side === "BUY" ? "Bought" : "Sold";
  const head = already ? `This trade is already on, so it wasn’t placed again: ${verb.toLowerCase()} ${sizeText(qty, p.coin)}` : `${verb} ${sizeText(qty, p.coin)}`;
  const parts = [`${head}${price ? ` at ${tickPrice(price, p.tick)}` : ""}.`];
  if (!already && !p.reduce && qty < p.qty * 0.999) parts.push("The rest didn’t fill.");
  const warnings = [];
  if (p.stop) parts.push(`Stop at ${tickPrice(p.stop, p.tick)}, seen resting on Orderly.`);
  if (p.target && exits?.target) parts.push(`Target at ${tickPrice(p.target, p.tick)}, seen resting on Orderly.`);
  if (p.target && !exits?.target) warnings.push(`The target at ${tickPrice(p.target, p.tick)} couldn’t be seen on Orderly. Check it on the Trade page.`);
  if (!p.reduce && !p.stop) warnings.push(NO_STOP);
  if (already) parts.push(AGAIN);
  return answer(200, {
    message: [...parts, ...warnings].join(" "), ...(warnings.length ? { warning: warnings.join(" ") } : {}), ...(already ? { alreadyPlaced: true } : {}),
    orderId: orderId ?? null, filledQty: qty, avgPrice: price ?? null,
    stop: p.stop ? { price: p.stop, confirmed: true } : null, target: p.target ? { price: p.target, confirmed: !!exits?.target } : null,
  });
}
export const checkPositions = (message, more) => refuse(502, "check_positions", `${message} Check your positions on the Trade page before you do anything else.`, more);

/** The id this trade goes by: the caller's own, else the trade itself. Leverage, stop and target aren't in it: the same size and side again is a retry. */
const tradeKey = (p) => (p.clientOrderId ? `id|${p.clientOrderId}` : `auto|${p.symbol}|${p.side}|${p.notional}|${p.reduce ? "reduce" : "open"}${p.price ? `|at|${p.price}` : ""}`);

/** Was this trade already sent? `fresh` = the first unused id. null = can't tell. */
export async function earlierTrade(p, io, now) {
  const [plain, algos] = [await plainRows(io, p.symbol), await algoRows(io, p.symbol)];
  if (!plain || !algos) return null;
  // A limit order can wait for days: the same one still resting is the same trade, however long ago it was sent.
  if (p.price && !p.clientOrderId) {
    // A row Orderly lists with no id at all can't be told apart from ours, so it counts: better asked twice than placed twice.
    const twin = (r, price) => (!r?.client_order_id || String(r.client_order_id).startsWith("nx")) && r.side === p.side && LIVE.has(up(r.status ?? r.algo_status)) && same(num(price), p.price) && same(num(r.quantity ?? r.order_quantity), p.qty);
    const a = algos.find((r) => r?.algo_type === "BRACKET" && twin(r, r.price)), one = a ? null : plain.find((r) => twin(r, r.price ?? r.order_price));
    const row = a ? bracketAsOrder(a) : one, o = row && orderView(row);
    if (o) return { found: o, bracket: !!a, row };
  }
  const slot = Math.floor(now / REPEAT_MS), slots = p.clientOrderId ? ["always"] : [slot, slot - 1];
  let fresh = null;
  for (const s of slots) for (let n = 0; n < MAX_REPEATS; n++) {
    const cid = await clientOrderId("trade", p.wallet, tradeKey(p), s, n);
    const hit = await findByOurId(io, cid, plain, algos);
    if (!hit) return null;
    if (!hit.row) { if (s === slots[0]) fresh ??= cid; break; }
    const o = orderView(hit.row);
    if (!o) return null;
    if (o.done && o.executed === 0) continue; // it never filled, so it isn't a trade
    const at = num(hit.row.created_time);
    if (!p.clientOrderId && at > 0 && now - at >= REPEAT_MS) continue;
    return { found: o, bracket: hit.bracket, row: hit.row };
  }
  return { found: null, fresh };
}

/** The same trade asked for again: say how the first one stands. Sends nothing. */
async function sayEarlier(p, io) {
  const until = `The same trade was sent in the last ${REPEAT_MS / 60_000} minutes`;
  const e = await earlierTrade(p, io, io.now());
  if (!e?.found || !(e.found.executed > 0)) {
    return refuse(409, "still_checking", `${until} and Orderly hasn’t shown how it ended, so it wasn’t sent again. Check your positions, then ask again in a minute.`);
  }
  const { executed: qty, price, id: orderId } = e.found;
  if (p.reduce) return tradeReply(p, { qty, price, orderId, already: true });
  const dir = p.side === "BUY" ? 1 : -1, rows = await positionRows(io, p.symbol);
  if (!rows) return checkPositions("This trade was already placed, so it wasn’t sent again, but your positions couldn’t be read.");
  if (!(dir * signedQty(rows, "CROSS") > 0)) return refuse(409, "already_placed", `This trade was already placed and isn’t open any more, so it wasn’t sent again. ${AGAIN}`, { alreadyPlaced: true, orderId });
  const exits = p.stop || p.target ? await lookForExits(io, p, qty) : null;
  if (p.stop && !exits.seen) return checkPositions(`This trade was already placed, so it wasn’t sent again, but its stop at ${tickPrice(p.stop, p.tick)} can’t be seen on Orderly.`, { alreadyPlaced: true, orderId, stop: { price: p.stop, confirmed: false } });
  return tradeReply(p, { qty, price, orderId, exits, already: true });
}

/**
 * Everything before an entry goes out: the position, the lock, "was this already sent?", the last refusals, the leverage.
 * @param {(p: any, io: Io) => Promise<any>} again what to answer when the same trade was already sent
 * @returns {Promise<any>} `{ done }` = answer now · else what the send needs
 */
export async function prepare(p, io, again) {
  const dir = p.side === "BUY" ? 1 : -1;
  const rows = await positionRows(io, p.symbol);
  if (!rows) return { done: nothing(502, "positions_unread", "Orderly didn’t show your open positions. Try again in a moment.") };

  if (p.reduce) {
    const row = rows.find((r) => dir * num(r.position_qty) < 0);
    if (row) { p.mode = modeOf(row); p.qty = Math.min(p.qty, Math.abs(num(row.position_qty))); } // reduce-only, and never more than is open
    p.noRow = !row;
  }

  // One trade, once.
  let lease;
  try { lease = await io.lease(LOCK_KEYS.trade(await clientOrderId("trade", p.wallet, tradeKey(p))), REPEAT_MS); }
  catch { return { done: nothing(503, "lock_unavailable", "The check that stops a trade going out twice isn’t answering. Try again in a moment.") }; }
  if (!lease) return { done: await again(p, io) };
  const giveBack = async (r) => { await lease.release(); return r; }; // only when it is certain nothing is on its way
  const stop = async (r) => ({ done: await giveBack(r) });
  const earlier = await earlierTrade(p, io, io.now());
  if (!earlier) return stop(nothing(502, "orders_unread", "Orderly didn’t show your recent orders, so it can’t be ruled out that this trade already went through. Try again in a moment."));
  if (earlier.found) return stop(await again(p, io));
  if (p.noRow) return stop(nothing(400, "no_open_position", `There’s no ${p.coin} ${dir > 0 ? "short" : "long"} open to close.`));
  // Only now the checks a retry could trip over because the first one went through (its margin is in use, the price has moved).
  const refusal = await p.check?.();
  if (refusal) return stop(refusal);
  let before = new Set();
  if (p.stop || p.target) {
    if (dir * signedQty(rows, "CROSS") < 0) {
      const held = dir > 0 ? "short" : "long";
      return stop(nothing(409, "opposite_position", `You have a ${p.coin} ${held} open, and this trade would shrink it, so its stop would sit on the wrong side. Close the ${held} first.`));
    }
    const resting = await algoRows(io, p.symbol);
    if (!resting) return stop(nothing(502, "orders_unread", "Orderly didn’t show your open orders. Try again in a moment."));
    before = new Set(workingExits(resting, p.symbol).map((x) => x.id));
  }
  const cid = earlier.fresh;
  if (!cid) return stop(nothing(409, "too_many_tries", "This same trade has been tried several times in a few minutes and never filled. Wait ten minutes, or change the size."));

  if (!p.reduce && !rows.some((r) => modeOf(r) === "CROSS" && num(r.leverage) === p.leverage)) {
    const lev = await attempt(() => io.call("POST", "/v1/client/leverage", { symbol: p.symbol, leverage: p.leverage }));
    if (lev.reply?.success !== true) return stop(nothing(400, "leverage_refused", `Orderly didn’t set ${p.coin} to ${p.leverage}x: ${words(lev)}.`, { leverage: p.leverage }));
  }

  const base = signedQty(rows, p.mode ?? "CROSS");
  /** How much of this trade is in the position now (null = can't read it). */
  const added = async () => { const now = await positionRows(io, p.symbol); return now ? trimQty(dir * (signedQty(now, p.mode ?? "CROSS") - base)) : null; };
  return { dir, base, added, before, cid, lease, giveBack };
}

/**
 * Open a market trade, or take part of one off (`reduce`). Limit orders: limitRun.mjs.
 * @param {{ wallet: string, symbol: string, coin: string, side: "BUY"|"SELL", notional: number, qty: number, leverage: number, stop?: number|null,
 *   target?: number|null, reduce?: boolean, clientOrderId?: string|null, tick?: number|null, mode?: string, price?: number|null,
 *   check?: () => Promise<null | { status: number, body: object }> }} plan check = the caller's last refusals, asked once it is known this isn't a retry
 * @param {Io} io
 */
export async function runTrade(plan, io) {
  const p = { ...plan };
  const ready = await prepare(p, io, sayEarlier);
  if (ready.done) return ready.done;
  const { dir, base, added, before, cid, giveBack } = ready;
  const { algo, body } = entryBody(p);
  const sent = await sendOrder({ cid, body, fresh: true, io: algo ? bracketIo(io, p.symbol, cid, async () => (await added()) === 0) : plainIo(io, p.symbol) });
  if (sent.state === "refused") return giveBack(nothing(400, "order_rejected", `Orderly refused the order: ${sent.why}.`));

  // Nothing filled, or no clear answer: the position itself is the last witness.
  let fill = sent.qty > 0 ? { qty: sent.qty, price: sent.price ?? null } : null;
  if (!fill) {
    const grew = await added();
    if (sent.state === "none" && (grew === 0 || (grew === null && !algo))) return giveBack(nothing(400, "not_filled", "Orderly took the order but none of it filled."));
    if (grew > 0) fill = { qty: Math.min(grew, p.qty), price: null };
  }
  const orderId = sent.orderId ?? null;
  if (!fill) return checkPositions(`Orderly didn’t say whether this ${p.coin} trade went through. It won’t be sent twice: the same request only looks it up for the next ${REPEAT_MS / 60_000} minutes.`, { orderId });
  if (!p.stop && !p.target) return tradeReply(p, { ...fill, orderId });

  const exits = await lookForExits(io, p, fill.qty, before);
  if (exits.seen || !p.stop) return tradeReply(p, { ...fill, orderId, exits });

  return takeBack(p, io, { fill, orderId, exits, dir, base, before, cid });
}

/** The stop that was asked for isn't there: take this trade off again, and say what happened. */
export async function takeBack(p, io, { fill, orderId, exits, dir, base, before, cid }) {
  // The stop that was asked for isn't there: take this trade off again.
  console.warn(`[trade] ${p.symbol} stop not seen (list ${exits.read ? "read" : "unread"}), closing what this trade added`);
  const out = await closeDown(io, { symbol: p.symbol, dir, qty: fill.qty, base, seed: cid });
  const why = exits.read ? "Orderly’s list never showed the stop" : "Orderly’s list of stops couldn’t be read";
  const facts = { orderId, filledQty: fill.qty, avgPrice: fill.price, closedQty: out.qty, stop: { price: p.stop, confirmed: false } };
  if (!out.closed) {
    return checkPositions(`YOUR ${p.coin} ${dir > 0 ? "LONG" : "SHORT"} MAY BE OPEN WITH NO STOP. It filled, ${why}, and closing it again couldn’t be confirmed${out.why ? ` (${out.why})` : ""}${out.left ? `: ${sizeText(out.left, p.coin)} still open` : ""}.`, { ...facts, openQty: out.left });
  }
  const left = await cancelOurs(io, p, orderId, before);
  if (!(out.qty > 0)) return refuse(409, "closed_no_stop", `The ${p.coin} trade filled and was already closed again when its stop was looked for: the stop may have hit at once. Nothing from this trade is open.`, facts);
  return refuse(409, "closed_no_stop", `The ${p.coin} trade filled, but ${why}, so it was closed again${out.price ? ` at ${tickPrice(out.price, p.tick)}` : ""}. Nothing from this trade is open. You paid the fees on both sides.${left ? ` An old stop may still be listed under Open orders: cancel it there.` : ""}`,
    { ...facts, exitPrice: out.price, ...(left ? { leftoverExit: true } : {}) });
}

/** After closing: a stop that landed late must not wait there for the next position. true = one may still be there. */
async function cancelOurs(io, p, bracketId, before) {
  if (bracketId) await cancelAlgo(io, bracketId, p.symbol);
  const ours = async () => { const rows = await algoRows(io, p.symbol); return rows && workingExits(rows, p.symbol).filter((x) => !before.has(x.id) && ((x.stop !== null && same(x.stop, p.stop)) || (p.target && x.target !== null && same(x.target, p.target)))); };
  const found = await ours();
  if (!found) return true;
  if (!found.length) return false;
  for (const x of found) await cancelAlgo(io, x.inBracket ? x.rootId : x.id, p.symbol);
  const again = await ours();
  return !again || again.length > 0;
}

/**
 * Close a whole open position at market, sized from the position itself.
 * @param {{ wallet: string, symbol: string, coin: string, side?: "BUY"|"SELL"|null, tick?: number|null }} p side = the closing side the caller expects, if it said one
 * @param {Io} io
 */
export async function runClose(p, io) {
  const rows = await positionRows(io, p.symbol);
  if (!rows) return refuse(502, "positions_unread", "Nothing was sent. Orderly didn’t show your open positions. Try again in a moment.");
  const row = rows[0];
  if (!row) return refuse(400, "no_open_position", `There’s no ${p.coin} position open.`, { symbol: p.symbol, hint: "No open position found for this symbol." });
  const held = num(row.position_qty), dir = held > 0 ? 1 : -1, qty = Math.abs(held), mode = modeOf(row), closeSide = dir > 0 ? "SELL" : "BUY";
  if (p.side && p.side !== closeSide) return refuse(400, "wrong_side", `Nothing was sent. You hold a ${p.coin} ${dir > 0 ? "long" : "short"}, and closing it is a ${closeSide}, not a ${p.side}.`);
  const listed = await algoRows(io, p.symbol);
  const resting = workingExits(listed, p.symbol).filter((x) => !x.resting && x.mode === mode); // [] when unread
  const trails = (listed ?? []).filter((o) => o?.algo_type === "TRAILING_STOP" && o.symbol === p.symbol && o.reduce_only !== false && LIVE.has(up(o.algo_status ?? o.root_algo_status)) && modeOf(o) === mode);
  const out = await closeDown(io, { symbol: p.symbol, dir, qty, mode, seed: `${p.wallet}|${p.symbol}|${io.now()}` });
  const facts = { symbol: p.symbol, closeSide, quantity: qty, closedQty: out.qty, avgPrice: out.price, markPrice: row.mark_price, entryPrice: row.average_open_price, unrealizedPnl: row.unsettled_pnl };
  if (!out.closed) {
    if (out.left !== null && out.qty > 0) return refuse(502, "partly_closed", `Only part of your ${p.coin} ${dir > 0 ? "long" : "short"} closed: ${sizeText(out.qty, p.coin)} is out, ${sizeText(out.left, p.coin)} is still open. Check your positions, then close again.`, { ...facts, openQty: out.left });
    return checkPositions(`Closing your ${p.coin} ${dir > 0 ? "long" : "short"} couldn’t be confirmed${out.why ? `: ${out.why}` : ""}.`, { ...facts, openQty: out.left });
  }
  // A sized TP / SL or a trailing stop doesn't go with its position. Only the ones there before the close, and only once it reads flat.
  if ((resting.length || trails.length) && (await positionRows(io, p.symbol))?.length === 0) {
    for (const x of resting) await cancelAlgo(io, x.inBracket ? x.rootId : x.id, p.symbol);
    for (const o of trails) await cancelAlgo(io, num(o.algo_order_id), p.symbol);
  }
  return answer(200, { message: `Closed ${sizeText(qty, p.coin)}${out.price ? ` at ${tickPrice(out.price, p.tick)}` : ""}.${rows.length === 1 ? ` Nothing is open in ${p.coin} now.` : ""}`, ...facts });
}
