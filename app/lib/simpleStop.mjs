// ── A stop or a take profit on a position that is already open, from its card on Simple (borst 2026-12-23) ───────────────
// Set one where there is none, move the one that covers the position, or put the stop at breakeven. Pure, tested
// (simpleStop.test.mjs, simpleProfit.test.mjs). This file is what the card needs; the box and the run are in simpleStopRun.mjs, which loads on the
// first tap. StopBox.tsx formats nothing and useSimpleOrders.ts only connects this to Orderly. In order:
//   • breakeven = the price that pays back BOTH taker fees, not the entry: a stop at the entry still loses the fees;
//   • what is resting is read from Orderly again right before anything is sent, so a stop the screen missed is moved, never doubled;
//   • a stop that covers the position is EDITED in place (the position is never without one in between); else Orderly's own
//     position stop is placed, which closes whatever is left of the position at market. Bodies as the SDK builds them (test-pinned);
//   • Orderly keeps ONE position TP / SL a position and never lets a missing leg be added to an order. So an exit that has no leg
//     to move goes in as an order of its own, sized to the position, BESIDE what rests there: setting one never cancels, replaces or edits the other;
//   • then it is read back. A lost reply is never "nothing happened", and a refusal says what still protects the position.

import { positionRisk, restingExit, usd } from "./riskDesk.mjs";
import { snap } from "./simpleTicket.mjs";
import { inputPrice, tickPrice } from "./tickPrice.mjs";
import { isWorking, modeOf, trailOn } from "./trailStop.mjs";

/** @typedef {{ symbol: string, side: "LONG"|"SHORT", mode: "CROSS"|"ISOLATED", size: number, price: number, exit?: "TP" }} StopPlan a stop, unless `exit` says it is the take profit */
/** @typedef {{ symbol: string, side: "LONG"|"SHORT", mode: "CROSS"|"ISOLATED", size: number, by: "pct"|"usd", n: number, tick: number, mark: number, exit: "TRAIL" }} TrailPlan the trailing stop: how far behind */

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const upper = (v) => String(v ?? "").toUpperCase();

/** Where closing the whole position pays back the taker fee on the way in and out, snapped so it never falls short. null = not read. */
export function breakevenPrice({ side, entry, takerBps, tick }) {
  const e = num(entry), f = num(takerBps) == null ? null : num(takerBps) / 10_000;
  if (!(e > 0) || f == null || f < 0 || !(num(tick) > 0)) return null;
  return side === "LONG" ? snap((e * (1 + f)) / (1 - f), tick, Math.ceil) : snap((e * (1 - f)) / (1 + f), tick, Math.floor);
}

/** What closing at `price` leaves, against the entry, with both taker fees when the rate is read. */
export function pnlAt({ side, entry, size, price, takerBps }) {
  const e = num(entry), f = num(takerBps);
  if (!(e > 0) || !(price > 0)) return null;
  const v = Math.round((size * ((side === "LONG" ? 1 : -1) * (price - e) - ((f ?? 0) / 10_000) * (e + price))) * 100) / 100;
  return { text: v === 0 ? "$0.00" : `${v > 0 ? "+" : ""}${usd(v)}`, tone: v === 0 ? "flat" : v > 0 ? "up" : "down", tail: f == null ? " before fees." : " after fees." };
}

// ── What is resting ──
const FINISHED = new Set(["CANCELLED", "CANCELED", "FILLED", "PARTIAL_FILLED", "REJECTED", "EXPIRED"]);
const typeOf = (p) => (p.exit === "TP" ? "TAKE_PROFIT" : "STOP_LOSS");
const legOf = (o, type) => (Array.isArray(o?.child_orders) ? o.child_orders.find((c) => c?.algo_type === type) : null) ?? null;
const activeAt = (o, type) => { const l = legOf(o, type); return l && l.is_activated !== false && num(l.trigger_price) > 0 ? num(l.trigger_price) : null; };
const fired = (o) => o?.is_triggered === true || o?.triggered === true || num(o?.trigger_time) > 0 || num(o?.total_executed_quantity) > 0;
/** Can Simple move this leg by its trigger alone? Not one that fired or finished, nor one with a limit price of its own. */
const movable = (o, type) => { const l = legOf(o, type); return !!l && Number.isSafeInteger(num(l.algo_order_id)) && Number.isSafeInteger(num(o.algo_order_id)) && !fired(o) && !fired(l) && !FINISHED.has(upper(l.algo_status)) && upper(l.type) !== "LIMIT"; };

export const exitsOf = (rows, { symbol, mode }) => rows.filter((o) => o?.symbol === symbol && ["POSITIONAL_TP_SL", "TP_SL"].includes(o.algo_type) && modeOf(o) === mode && isWorking(o));

/** The order whose leg this exit is: the position's own, else the sized one that covers the position (for a take profit the newest, the one the card reads). */
function targetOf(exits, p) {
  const type = typeOf(p), whole = exits.find((o) => o.algo_type === "POSITIONAL_TP_SL") ?? null; // Orderly keeps one of these a position
  const sized = exits.filter((o) => o.algo_type === "TP_SL" && activeAt(o, type) != null);
  const covering = sized.filter((o) => Math.abs(num(o.quantity) ?? 0) >= p.size * 0.999).sort((a, b) => (num(b.created_time) ?? 0) - (num(a.created_time) ?? 0));
  const only = p.exit === "TP" || sized.length === 1 ? covering[0] ?? null : null;
  const target = activeAt(whole, type) != null ? whole : only ?? (whole && movable(whole, type) ? whole : null); // the last: a leg that was switched off
  return { type, whole, target, others: sized.length - (target && sized.includes(target) ? 1 : 0) };
}
const childOf = (p, type, o) => ({ algo_type: type, reduce_only: true, side: p.side === "LONG" ? "SELL" : "BUY", trigger_price: p.price, symbol: p.symbol, is_activated: true, ...o });

/**
 * What setting this stop or take profit means, given what is resting.
 * @param {any[]} exits @param {StopPlan} p
 * @returns {{ how: "place"|"move"|"same"|"pro", body?: any, was?: number|null, others: number, sized?: boolean }}
 */
export function stopRequest(exits, p) {
  const { type, whole, target, others } = targetOf(exits, p);
  if (target) {
    const was = activeAt(target, type);
    if (was === p.price) return { how: "same", was, others };
    if (!movable(target, type)) return { how: "pro", was, others };
    return { how: "move", was, others, body: { order_id: num(target.algo_order_id), child_orders: [{ order_id: num(legOf(target, type).algo_order_id), trigger_price: p.price }] } };
  }
  if (whole && fired(whole)) return { how: "pro", was: null, others };
  // The position's own order closes whatever is left, so a stop takes it when it is free; a take profit leaves it to the stop,
  // unless a stop already rests in a sized order (two sized ones and the SDK shows the newest only: the stop would drop off the card).
  const sized = !!whole || (p.exit === "TP" && !exits.some((o) => o.algo_type === "TP_SL" && activeAt(o, "STOP_LOSS") != null));
  const base = { trigger_price_type: "MARK_PRICE", symbol: p.symbol, margin_mode: p.mode };
  return {
    how: "place", was: null, others, ...(sized ? { sized } : {}),
    body: sized
      ? { algo_type: "TP_SL", ...base, reduce_only: true, quantity: p.size, child_orders: [childOf(p, type, { type: "MARKET" })] }
      : { algo_type: "POSITIONAL_TP_SL", ...base, child_orders: [childOf(p, type, { type: "CLOSE_POSITION", trigger_price_type: "MARK_PRICE" })] },
  };
}

/**
 * Taking the exit off: its order is cancelled when nothing else is armed in it, else that leg alone is switched off, as Pro does.
 * @param {any[]} exits @param {StopPlan} p @returns {{ how: "cancel"|"off"|"gone"|"pro", id?: number, body?: any }}
 */
export function removeRequest(exits, p) {
  const { type, target } = targetOf(exits, p);
  if (!target || activeAt(target, type) == null) return { how: "gone" };
  const leg = legOf(target, type), id = num(target.algo_order_id);
  if (!Number.isSafeInteger(id) || !Number.isSafeInteger(num(leg.algo_order_id)) || fired(target) || fired(leg)) return { how: "pro" };
  return target.child_orders.some((c) => c !== leg && c?.is_activated !== false) ? { how: "off", body: { order_id: id, child_orders: [{ order_id: num(leg.algo_order_id), is_activated: false }] } } : { how: "cancel", id };
}

// ── The card and the box ──
/** @returns {{ entry: number|null, breakeven: number|null, risk: NonNullable<ReturnType<typeof positionRisk>>, ahead: (price: number) => boolean } | null} */
export function readPosition(row, { tick, takerBps }) {
  const risk = positionRisk(row);
  if (!risk) return null;
  const entry = num(row.average_open_price), dir = risk.side === "LONG" ? 1 : -1;
  return { entry, risk, breakeven: breakevenPrice({ side: risk.side, entry, takerBps, tick }), ahead: (price) => (risk.mark - price) * dir > 0 };
}

/** What setting it would take, from the orders the card can see. */
const seenHow = (row, risk, exit) => stopRequest(exitsOf([row.full_tp_sl?.algo_order, row.partial_tp_sl?.algo_order].filter(Boolean), { symbol: row.symbol, mode: modeOf(row) }), { symbol: row.symbol, side: risk.side, mode: modeOf(row), size: risk.size, price: 0, exit }).how;
const leaves = (r, price, takerBps) => { const p = pnlAt({ side: r.risk.side, entry: r.entry, size: r.risk.size, price, takerBps }); return p && { ...p, lead: ": about ", tail: p.tail.slice(0, -1) }; };

/**
 * The stop on a position card: where it rests and what it leaves, the button's words, and whether breakeven is one tap away.
 * `pro` = the button that opens Pro, when Orderly holds it in an order only Pro can change.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null }} [o]
 */
export function stopCard(row, { tick = null, takerBps = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return null;
  const { risk, breakeven } = r, price = risk.stop.kind === "full" ? risk.stop.price : null;
  const how = seenHow(row, risk);
  const better = breakeven != null && (price == null || (breakeven - price) * (risk.side === "LONG" ? 1 : -1) > 0);
  return {
    pro: how === "pro" ? `${price != null ? "Change the" : "Set a"} stop in Pro →` : null, label: price != null ? "Move stop" : "Set a stop",
    line: price == null ? null : { lead: `Stop at ${tickPrice(price, tick)}`, pnl: leaves(r, price, takerBps) },
    // offered only when it can rest right now and is better than the stop already there
    breakeven: better && r.ahead(breakeven) ? inputPrice(breakeven, tick) : null,
  };
}

/** The take profit on a position card, the same way. @param {any} row @param {{ tick?: number|null, takerBps?: number|null }} [o] */
export function profitCard(row, { tick = null, takerBps = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return null;
  const { price, kind, part } = restingExit(row, r.risk.size, "tp");
  return {
    pro: seenHow(row, r.risk, "TP") === "pro" ? `${price != null ? "Change the" : "Set a"} take profit in Pro →` : null, label: price != null ? "Move TP" : "Take profit",
    line: price != null ? { lead: `Take profit at ${tickPrice(price, tick)}`, pnl: leaves(r, price, takerBps) }
      : kind === "partial" ? { lead: `Take profit at ${tickPrice(part, tick)} on part of the position`, pnl: null }
      : kind === "several" && r.risk.stop.kind !== "several" ? { lead: "More than one TP / SL order is resting: see Open orders", pnl: null } : null,
  };
}

const trimmed = (v, dp) => v.toLocaleString("en-US", { maximumFractionDigits: dp });
/** "2%" / "$30.00" @param {import("./trailStop.mjs").Trail} t @param {number|null} [tick] */
export const trailText = ({ by, n }, tick = null) => (by === "pct" ? `${trimmed(n, 4)}%` : tickPrice(n, tick));
/** "2% under the high", "$30.00 over the low" */
export const trailWords = (t, tick = null) => `${trailText(t, tick)} ${t.long ? "under the high" : "over the low"}`;

/**
 * The trailing stop on a position card. `orders` = Orderly's working orders; the position row doesn't carry this one.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null, orders?: any[]|null }} [o]
 */
export function trailCard(row, { tick = null, takerBps = null, orders = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return null;
  const t = trailOn(orders, { symbol: row.symbol, long: r.risk.side === "LONG", size: r.risk.size, mode: modeOf(row), mark: r.risk.mark });
  if (!t) return { label: "Trail", line: null };
  const part = t.covers ? "" : " on part of the position", level = t.level == null ? null : `, now at ${tickPrice(t.level, tick)}`;
  return {
    label: "Move trail",
    line: t.started ? { lead: `Trailing stop ${trailWords(t, tick)}${level ?? ""}${part}`, pnl: t.covers && t.level != null ? leaves(r, t.level, takerBps) : null }
      : { lead: `Trailing stop ${trailText(t, tick)} behind${part}, once the price reaches ${tickPrice(t.from, tick)}`, pnl: null },
  };
}
