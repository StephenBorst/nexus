// ── Limit orders from chat: placing, reading, cancelling (borst 2026-12-26, step 3B) ──────────────────────────────────
// The rules of tradeRun.mjs hold here too. What is different about an order that waits:
//   • The stop and target wait inside it (a BRACKET) and switch on when it fills. While it waits they are "attached",
//     never "on". An order that doesn't show the stop it was asked for is cancelled again.
//   • A limit order can fill days later and nothing here is watching: /order-status is how anyone finds out, and it says
//     loudly when something filled with no stop to be seen.
//   • Part filled at once with no stop seen on that part = the rest is cancelled, then tradeRun's rule: closed again.
//   • Reading and cancelling never open or close a position, and never cancel a stop.
import { prepare, entryBody, takeBack, tradeReply, earlierTrade, findByOurId, bracketAsOrder, asCreated, lookForExits, workingExits,
  positionRows, signedQty, rowsOf, plainRows, algoRows, attempt, words, cancelAlgo, answer, refuse, nothing, sizeText,
  num, up, same, OVER, REPEAT_MS, NO_STOP } from "./tradeRun.mjs";
import { orderView, trimQty } from "../nexus-agent-exec/liveOrder.mjs";
import { restingBackstop, restingListPath } from "../nexus-agent-exec/backstop.mjs";
import { armedExits } from "../../app/lib/openOrders.mjs";
import { trailOn } from "../../app/lib/trailStop.mjs";
import { tickPrice } from "../../app/lib/tickPrice.mjs";
import { coinLabel } from "../../app/lib/ticker.mjs";

export const FIND_TRIES = 4, FIND_WAIT_MS = 600;
const q = encodeURIComponent;
export const NO_STOP_LIMIT = "No stop set. If it fills, nothing closes it for you if the price goes against you.";
const ON_TRADE_PAGE = "Check your open orders and positions on the Trade page before you do anything else.";
const checkOrders = (message, more) => refuse(502, "check_orders", `${message} ${ON_TRADE_PAGE}`, more);
const sideName = (side) => (side === "BUY" ? "buy" : "sell");

// ── Reading one order ──
/** The order as Orderly shows it now, by its id. null = no clear answer · false = Orderly has no such order of this kind. */
async function byId(io, id, bracket) {
  const r = await attempt(() => io.call("GET", bracket ? `/v1/algo/order/${q(id)}` : `/v1/order/${q(id)}`));
  if (!r.reply) return null;
  return r.reply.success === true && r.reply.data?.[bracket ? "algo_order_id" : "order_id"] !== undefined ? r.reply.data : false;
}
const viewOf = (row, bracket) => orderView(bracket ? bracketAsOrder(row) : row);

/** The TP / SL an order carries with it, wherever Orderly lists them. */
async function attachedTo(io, symbol, id) {
  const rows = await algoRows(io, symbol), one = await byId(io, id, true);
  const own = [rows?.find((r) => num(r?.algo_order_id) === id), one || null].flatMap((r) => r?.child_orders ?? []);
  const beside = (rows ?? []).filter((r) => r?.algo_type === "TP_SL" && num(r.root_algo_order_id) === id);
  return armedExits({ child_orders: [...own, ...beside] });
}
const carries = (p, at) => (!p.stop || (at.SL !== null && same(at.SL, p.stop))) && (!p.target || (at.TP !== null && same(at.TP, p.target)));

/** Look several times for the stop (and target) waiting inside a resting order. */
async function lookAttached(io, p, id) {
  let at = { TP: null, SL: null };
  for (let i = 0; i < FIND_TRIES; i++) {
    if (i) await io.sleep(FIND_WAIT_MS);
    at = await attachedTo(io, p.symbol, id);
    if (carries(p, at)) break;
  }
  return at;
}

/** Is a stop on, right now, for `qty` of this market? `price` null = none seen · null = couldn't read. */
export async function stopOn(io, symbol, qty, long) {
  const sized = await attempt(() => io.call("GET", `/v1/algo/orders?symbol=${q(symbol)}&page=1&size=100`));
  const rows = rowsOf(sized.reply);
  if (!rows) return null;
  const hit = workingExits(rows, symbol).find((x) => x.stop !== null && !x.waiting && x.mode === "CROSS" && (!Number.isFinite(x.qty) || x.qty >= qty * 0.999));
  if (hit) return { price: hit.stop };
  // A whole-position stop (set on the Trade page or by /set-sl-tp), read the way the agent reads its own.
  const whole = restingBackstop((await attempt(() => io.call("GET", restingListPath(symbol)))).reply, { symbol, trigger: null });
  if (!whole) return null; // unread is never "no stop"
  if (whole.found && whole.trigger !== null) return { price: whole.trigger };
  const trail = trailOn(rows, { symbol, long, size: qty, mode: "CROSS" }); // a trailing stop that covers it is a stop too
  return trail?.covers && trail.level !== null ? { price: trail.level, trailing: true } : { price: null };
}

// ── Cancelling one order ──
/** Send the cancel, then read the order until Orderly shows it finished. null = couldn't confirm it is. */
async function cancelAndConfirm(io, { id, symbol, bracket }) {
  await attempt(() => io.call("DELETE", `${bracket ? "/v1/algo/order" : "/v1/order"}?order_id=${q(id)}&symbol=${q(symbol)}`));
  let row = null, o = null;
  for (let i = 0; i < FIND_TRIES; i++) {
    await io.sleep(FIND_WAIT_MS);
    row = await byId(io, id, bracket);
    o = row ? viewOf(row, bracket) : null;
    if (o?.done) return { o, row };
  }
  return null;
}

/** After a cancel that filled nothing: nothing of the order's may be left waiting. true = something may be. */
async function clearLeft(io, symbol, id) {
  // By its status alone: a leftover whose legs never switched on would still be listed, and could still switch on.
  const mine = async () => {
    const rows = await algoRows(io, symbol);
    return rows && rows.flatMap((r) => (num(r?.algo_order_id) === id ? r.child_orders ?? [] : num(r?.root_algo_order_id) === id ? [r] : []))
      .filter((g) => g?.algo_type === "TP_SL" && !OVER.has(up(g.algo_status)));
  };
  const found = await mine();
  if (!found) return true;
  if (!found.length) return false;
  for (const g of found) await cancelAlgo(io, num(g.algo_order_id), symbol);
  const left = await mine();
  return !left || left.length > 0;
}

// ── Placing ──
const restingWords = (p, id, attached) => {
  const parts = [`Limit ${sideName(p.side)} placed: ${sizeText(p.qty, p.coin)} at ${tickPrice(p.price, p.tick)}. It hasn’t filled yet.`];
  if (p.stop) parts.push(`A stop at ${tickPrice(p.stop, p.tick)}${p.target && attached.TP !== null ? ` and a target at ${tickPrice(p.target, p.tick)}` : ""} ${p.target && attached.TP !== null ? "are" : "is"} attached to the order and ${p.target && attached.TP !== null ? "switch" : "switches"} on when it fills.`);
  else if (p.target && attached.TP !== null) parts.push(`A target at ${tickPrice(p.target, p.tick)} is attached and switches on when it fills.`);
  parts.push(`Nexus doesn’t watch it after this reply: ask for order ${id}’s status once it fills.`);
  return parts.join(" ");
};

/** The reply for an order that is waiting (fully, or for the rest of it). */
function restingReply(p, { id, bracket, filled = 0, price = null, attached = { TP: null, SL: null }, on = null, already = false }) {
  const warnings = [];
  if (!p.reduce && !p.stop) warnings.push(filled > 0 ? NO_STOP : NO_STOP_LIMIT);
  if (p.target && attached.TP === null && !on?.target) warnings.push(`The target at ${tickPrice(p.target, p.tick)} couldn’t be seen with the order. Check it on the Trade page.`);
  const head = filled > 0
    ? `Part filled: ${sizeText(filled, p.coin)}${price ? ` at ${tickPrice(price, p.tick)}` : ""}. The rest is still waiting at ${tickPrice(p.price, p.tick)}.${p.stop ? ` Stop at ${tickPrice(p.stop, p.tick)}, seen on for the filled part.` : ""}`
    : restingWords(p, id, attached);
  return answer(200, {
    message: [already ? "This order is already placed, so it wasn’t sent again (a new `clientOrderId` places a second one on purpose)." : null, head, ...warnings].filter(Boolean).join(" "),
    ...(warnings.length ? { warning: warnings.join(" ") } : {}), ...(already ? { alreadyPlaced: true } : {}),
    orderId: id, orderKind: bracket ? "bracket" : "limit", status: filled > 0 ? "part_filled" : "resting", filledQty: filled, avgPrice: price, limitPrice: p.price,
    stop: p.stop ? { price: p.stop, confirmed: filled > 0, attached: true } : null, target: p.target ? { price: p.target, confirmed: !!on?.target, attached: attached.TP !== null || !!on?.target } : null,
  });
}

/** What happened to an order that is in Orderly's list: it filled, waits, part of each, or died. */
async function settleLimit(p, io, hit, ctx) {
  const { dir, base, before, cid, lease } = ctx, done = async (r) => { await lease.release(); return r; }; // Orderly lists it now: a retry finds it there
  const bracket = hit.bracket;
  let o = orderView(hit.row);
  if (!o) return checkOrders("Orderly listed the order in a way that couldn’t be read.");
  const id = o.id, ref = { id, symbol: p.symbol, bracket };
  const dead = () => done(nothing(400, "not_filled", "Orderly took the order and cancelled it without filling any of it.", { orderId: id }));
  if (o.done && o.executed === 0) return dead();

  if (!o.done && o.executed > 0) {
    if (!p.stop) return done(restingReply(p, { id, bracket, filled: o.executed, price: o.price, attached: bracket ? await attachedTo(io, p.symbol, id) : undefined }));
    const on = await lookForExits(io, p, o.executed, before);
    if (on.seen) return done(restingReply(p, { id, bracket, filled: o.executed, price: o.price, attached: { TP: on.target ? p.target ?? null : null, SL: p.stop }, on }));
    const off = await cancelAndConfirm(io, ref); // no stop seen on the part that filled: stop the rest, then look again
    if (!off) return checkOrders(`Part of this ${p.coin} limit order filled (${sizeText(o.executed, p.coin)}) with no stop to be seen, and cancelling the rest couldn’t be confirmed. THAT PART MAY BE OPEN WITH NO STOP.`, { orderId: id });
    o = off.o;
  } else if (!o.done) {
    if (!p.stop && !p.target) return done(restingReply(p, { id, bracket }));
    const attached = await lookAttached(io, p, id);
    if (!p.stop || (attached.SL !== null && same(attached.SL, p.stop))) return done(restingReply(p, { id, bracket, attached }));
    const off = await cancelAndConfirm(io, ref);
    if (!off) return checkOrders(`Your ${p.coin} limit order is in, but its stop can’t be seen with it, and cancelling it couldn’t be confirmed. IT COULD FILL WITH NO STOP.`, { orderId: id });
    if (off.o.executed === 0) {
      const left = await clearLeft(io, p.symbol, id);
      return done(nothing(409, "stop_not_attached", `Orderly didn’t show the stop with your limit order, so the order was cancelled. Nothing filled.${left ? " Something from it may still be listed under Open orders: cancel it there." : ""}`, { orderId: id, stop: { price: p.stop, confirmed: false } }));
    }
    o = off.o; // it filled while we were cancelling
  }

  // Filled, fully or in part, and nothing of it is waiting any more.
  if (o.done && o.executed === 0) return dead();
  if (!(o.executed > 0)) return checkOrders(`Orderly didn’t say how much of this ${p.coin} limit order filled.`, { orderId: id });
  const fill = { qty: o.executed, price: o.price };
  if (!p.stop && !p.target) return done(tradeReply(p, { ...fill, orderId: id }));
  const exits = await lookForExits(io, p, fill.qty, before);
  if (exits.seen || !p.stop) return done(tradeReply(p, { ...fill, orderId: id, exits }));
  return takeBack(p, io, { fill, orderId: id, exits, dir, base, before, cid });
}

/** The same limit order asked for again: say how it stands. Sends nothing and cancels nothing. */
async function sayEarlierLimit(p, io) {
  const e = await earlierTrade(p, io, io.now());
  const still = () => refuse(409, "still_checking", `The same order was sent in the last ${REPEAT_MS / 60_000} minutes and Orderly hasn’t shown how it stands, so it wasn’t sent again. Check your open orders, then ask again in a minute.`);
  if (!e?.found) return still();
  const { id, executed, price, done } = e.found, bracket = e.bracket;
  if (!done) {
    const attached = bracket ? await attachedTo(io, p.symbol, id) : { TP: null, SL: null };
    if (executed > 0) {
      const on = p.stop ? await stopOn(io, p.symbol, executed, p.side === "BUY") : null;
      if (p.stop && !on?.price) return checkOrders(`This order is already placed, so it wasn’t sent again. ${sizeText(executed, p.coin)} of it has filled and no stop can be seen on that part.`, { alreadyPlaced: true, orderId: id });
      return restingReply(p, { id, bracket, filled: executed, price, attached, already: true });
    }
    if (p.stop && !(attached.SL !== null && same(attached.SL, p.stop))) return checkOrders("This order is already placed, so it wasn’t sent again, but the stop you asked for can’t be seen with it.", { alreadyPlaced: true, orderId: id });
    return restingReply(p, { id, bracket, attached, already: true });
  }
  if (!(executed > 0)) return still();
  const on = p.stop ? await stopOn(io, p.symbol, executed, p.side === "BUY") : null;
  const rows = p.reduce ? [] : await positionRows(io, p.symbol);
  if (!p.reduce && rows && !((p.side === "BUY" ? 1 : -1) * signedQty(rows, "CROSS") > 0)) return refuse(409, "already_placed", "This order already filled and isn’t open any more, so it wasn’t sent again. To place it again on purpose, send a new `clientOrderId`.", { alreadyPlaced: true, orderId: id });
  if (p.stop && !on?.price) return checkOrders("This order already filled, so it wasn’t sent again, but no stop can be seen on it.", { alreadyPlaced: true, orderId: id });
  return tradeReply(p, { qty: executed, price, orderId: id, exits: { target: false }, already: true });
}

/**
 * Put a limit order in. `plan` as tradeRun's runTrade, with `price`.
 * @param {any} plan @param {any} io
 */
export async function runLimit(plan, io) {
  const p = { ...plan };
  const ready = await prepare(p, io, sayEarlierLimit);
  if (ready.done) return ready.done;
  const { added, cid, giveBack } = ready;
  const { algo, body } = entryBody(p);
  const sent = await attempt(async () => { const r = await io.call("POST", algo ? "/v1/algo/order" : "/v1/order", { ...body, client_order_id: cid }); return algo ? asCreated(r) : r; });
  const refused = sent.reply?.success === false;
  let hit = null, read = false;
  for (let i = 0; i < (refused ? 1 : FIND_TRIES); i++) {
    if (!refused) await io.sleep(FIND_WAIT_MS);
    const h = await findByOurId(io, cid, await plainRows(io, p.symbol), await algoRows(io, p.symbol));
    if (h?.row) { hit = h; break; }
    if (h) read = true;
  }
  if (hit) return settleLimit(p, io, hit, ready);
  if (refused && read) return giveBack(nothing(400, "order_rejected", `Orderly refused the order: ${words(sent)}.`));
  const grew = await added(), filled = grew > 0 ? ` ${sizeText(Math.min(grew, p.qty), p.coin)} shows as filled${p.stop ? " and its stop hasn’t been checked" : ""}.` : "";
  return checkOrders(`Orderly didn’t show this ${p.coin} limit order after it was sent.${filled} It won’t be sent twice: the same request only looks it up for the next ${REPEAT_MS / 60_000} minutes.`, { orderId: sent.reply?.data?.order_id ?? null });
}

// ── /order-status and /cancel ──
/** Which order is this id? Entry orders are plain (limit / market) or a BRACKET; anything else is a stop or target. */
async function findOrder(io, id, { kind = null, symbol = null }) {
  const plain = kind === "bracket" ? false : await byId(io, id, false);
  const algo = kind === "limit" ? false : await byId(io, id, true);
  if (plain === null || algo === null) return { unread: true };
  const hits = [plain && { row: plain, bracket: false, entry: true }, algo && { row: algo, bracket: true, entry: algo.algo_type === "BRACKET" }]
    .filter(Boolean).filter((h) => !symbol || h.row.symbol === symbol);
  if (!hits.length) return { missing: true };
  if (hits.length === 1) return hits[0];
  const open = hits.filter((h) => viewOf(h.row, h.bracket)?.done === false); // the two kinds number their orders apart: the same id can be both
  return open.length === 1 ? open[0] : { ambiguous: true };
}
const notFound = (hit, id) => (hit.unread ? refuse(502, "orderly_unread", "Orderly didn’t answer. Nothing was changed. Try again in a moment.")
  : hit.ambiguous ? refuse(409, "two_orders", `Two orders carry the id ${id}. Send \`symbol\` or \`orderKind\` ("limit" or "bracket") as well. Nothing was changed.`)
  : refuse(404, "order not found", `Orderly didn’t show an order with the id ${id}.`, { orderId: id }));

const factsOf = (row, o) => ({
  symbol: row.symbol, status: up(row.status ?? row.algo_status), side: row.side, type: up(row.type ?? row.order_type), price: num(row.price ?? row.order_price) || null,
  quantity: num(row.quantity ?? row.order_quantity) || null, executedQty: o.executed, avgPrice: o.price,
});

/** A filled part: is it still open, and is a stop on it? */
async function stopOfFill(io, row, o) {
  const coin = coinLabel(row.symbol), dir = row.side === "BUY" ? 1 : -1, rows = await positionRows(io, row.symbol);
  if (!rows) return { state: "unread", price: null, words: `Your positions couldn’t be read, so whether a stop is on the filled ${coin} isn’t known.` };
  const held = trimQty(Math.max(0, dir * rows.reduce((s, r) => s + num(r.position_qty), 0)));
  if (!(held > 0)) return { state: "closed", price: null, words: `What filled isn’t open any more.` };
  const on = await stopOn(io, row.symbol, Math.min(held, o.executed), dir > 0);
  if (!on) return { state: "unread", price: null, words: `Your stops couldn’t be read, so whether one is on your ${coin} isn’t known.` };
  if (!on.price) return { state: "not_seen", price: null, words: `NO STOP SEEN on your ${coin}. Close it with /close-position, or add a stop with /set-sl-tp.` };
  return { state: "on", price: on.price, words: on.trailing ? `A trailing stop is on, now at ${tickPrice(on.price, null)}.` : `A stop is on at ${tickPrice(on.price, null)}.` };
}

/** How one order stands. Reads only. `p` = { id, kind?, symbol? } */
export async function runStatus(p, io) {
  const hit = await findOrder(io, p.id, p);
  if (!hit.row) return notFound(hit, p.id);
  const { row, bracket, entry } = hit, o = viewOf(row, bracket);
  if (!o) return refuse(502, "orderly_unread", "Orderly answered in a way that couldn’t be read.");
  const coin = coinLabel(row.symbol), facts = factsOf(row, o);
  const base = { orderId: o.id, orderKind: !entry ? "exit" : bracket ? "bracket" : "limit", ...facts, filled: o.done && facts.status !== "CANCELLED" && facts.status !== "REJECTED", cancelled: facts.status === "CANCELLED", raw: row };
  if (!entry) return answer(200, { ...base, message: `Order ${o.id} is a stop or target on ${coin}, status ${facts.status}.`, stop: null });
  const open = !o.done, filled = o.executed > 0;
  let stop = null, line = "";
  if (filled && !row.reduce_only) { stop = await stopOfFill(io, row, o); line = ` ${stop.words}`; }
  else if (!filled && open && bracket) {
    const at = await attachedTo(io, row.symbol, o.id);
    if (at.SL !== null) { stop = { state: "waiting", price: at.SL }; line = ` Its stop at ${tickPrice(at.SL, null)} is attached and switches on when it fills.`; }
    else { stop = { state: "not_seen", price: null }; line = " No stop can be seen attached to it."; }
  }
  const what = open ? (filled ? `Part filled (${sizeText(o.executed, coin)}), the rest is waiting` : "Waiting, nothing filled yet")
    : filled ? `${base.cancelled ? "Cancelled after" : "Filled"} ${sizeText(o.executed, coin)}${o.price ? ` at ${tickPrice(o.price, null)}` : ""}`
    : o.executed === 0 ? `${base.cancelled ? "Cancelled" : "Ended"}, nothing filled` : `Status ${facts.status}; how much filled couldn’t be read`;
  return answer(200, { ...base, message: `${what}.${line}`, stop: stop && { state: stop.state, price: stop.price } });
}

/** Cancel an entry order that is waiting. Never a stop, never a position. `p` = { id, kind?, symbol? } */
export async function runCancel(p, io) {
  const hit = await findOrder(io, p.id, p);
  if (!hit.row) return notFound(hit, p.id);
  const { row, bracket, entry } = hit, before = viewOf(row, bracket), symbol = row.symbol, coin = coinLabel(symbol);
  if (!entry) return refuse(409, "not_an_order", `Nothing was cancelled. ${p.id} is a stop or target on ${coin}, not a waiting order: cancelling it here would take away protection. Do that on the Trade page.`, { orderId: num(p.id) });
  if (!before) return checkOrders("Nothing was cancelled: Orderly answered in a way that couldn’t be read.");
  const id = before.id;
  let o = before;
  if (!before.done) {
    const off = await cancelAndConfirm(io, { id, symbol, bracket });
    if (!off) return checkOrders(`The cancel was sent but Orderly doesn’t show it done: your ${coin} order MAY STILL BE WAITING.`, { orderId: id });
    o = off.o;
  }
  const more = { orderId: id, orderKind: bracket ? "bracket" : "limit", symbol, filledQty: o.executed };
  const cancelled = o.status === "CANCELLED" || o.status === "REJECTED";
  if (o.executed === 0) {
    const left = bracket ? await clearLeft(io, symbol, id) : false;
    return answer(200, { ...more, cancelled: true, message: `${before.done ? "That order was already cancelled" : "Cancelled"}. Nothing filled.${left ? " Its stop or target may still be listed under Open orders: cancel it there." : ""}`, ...(left ? { leftoverExit: true } : {}) });
  }
  if (!(o.executed > 0)) return checkOrders(`The order is no longer waiting, but how much of it filled couldn’t be read.`, more);
  const stop = row.reduce_only ? null : await stopOfFill(io, row, o);
  const text = cancelled
    ? `${before.done ? "That order was already cancelled" : "Cancelled the rest"}. ${sizeText(o.executed, coin)} had already filled.`
    : `It filled before the cancel got there: ${sizeText(o.executed, coin)}. Nothing was cancelled.`;
  const body = { ...more, cancelled, stop: stop && { state: stop.state, price: stop.price }, message: `${text}${stop ? ` ${stop.words}` : ""}` };
  return cancelled ? answer(200, body) : refuse(409, "already_filled", body.message, { ...more, cancelled: false, stop: body.stop });
}
