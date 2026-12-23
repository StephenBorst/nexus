// ── A stop on a position that is already open, from its card on Simple (borst 2026-12-23) ───────────────────────────────
// Set one where there is none, move the one that covers the position, or put it at breakeven. Pure, tested
// (simpleStop.test.mjs). This file is what the card needs; the box and the run are in simpleStopRun.mjs, which loads on the
// first tap. StopBox.tsx formats nothing and useSimpleOrders.ts only connects this to Orderly. In order:
//   • breakeven = the price that pays back BOTH taker fees, not the entry: a stop at the entry still loses the fees;
//   • what is resting is read from Orderly again right before anything is sent, so a stop the screen missed is moved, never doubled;
//   • a stop that covers the position is EDITED in place (the position is never without one in between); else Orderly's own
//     position stop is placed, which closes whatever is left of the position at market. Bodies as the SDK builds them (test-pinned);
//   • then it is read back. A lost reply is never "nothing happened", and a refusal says what still protects the position.

import { positionRisk, usd } from "./riskDesk.mjs";
import { snap } from "./simpleTicket.mjs";
import { inputPrice, tickPrice } from "./tickPrice.mjs";

/** @typedef {{ symbol: string, side: "LONG"|"SHORT", mode: "CROSS"|"ISOLATED", size: number, price: number }} StopPlan */

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const upper = (v) => String(v ?? "").toUpperCase();
export const modeOf = (o) => (upper(o?.margin_mode) === "ISOLATED" ? "ISOLATED" : "CROSS");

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
const LIVE = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);
const FINISHED = new Set(["CANCELLED", "CANCELED", "FILLED", "PARTIAL_FILLED", "REJECTED", "EXPIRED"]);
const stopLeg = (o) => (Array.isArray(o?.child_orders) ? o.child_orders.find((c) => c?.algo_type === "STOP_LOSS") : null) ?? null;
const activeStop = (o) => { const l = stopLeg(o); return l && l.is_activated !== false && num(l.trigger_price) > 0 ? num(l.trigger_price) : null; };
const fired = (o) => o?.is_triggered === true || o?.triggered === true || num(o?.trigger_time) > 0 || num(o?.total_executed_quantity) > 0;
/** Can Simple move this leg by its trigger alone? Not one that fired or finished, nor one with a limit price of its own. */
const movable = (o) => { const l = stopLeg(o); return !!l && Number.isSafeInteger(num(l.algo_order_id)) && Number.isSafeInteger(num(o.algo_order_id)) && !fired(o) && !fired(l) && !FINISHED.has(upper(l.algo_status)) && upper(l.type) !== "LIMIT"; };

export const exitsOf = (rows, { symbol, mode }) => rows.filter((o) => o?.symbol === symbol && ["POSITIONAL_TP_SL", "TP_SL"].includes(o.algo_type) && modeOf(o) === mode && LIVE.has(upper(o.root_algo_status ?? o.algo_status)));

/**
 * What setting this stop means, given what is resting.
 * @param {any[]} exits @param {StopPlan} p
 * @returns {{ how: "place"|"move"|"same"|"pro", body?: any, was?: number|null, others: number }}
 */
export function stopRequest(exits, p) {
  const whole = exits.find((o) => o.algo_type === "POSITIONAL_TP_SL"); // Orderly keeps one of these a position
  const sized = exits.filter((o) => o.algo_type === "TP_SL" && activeStop(o) != null);
  const only = !whole && sized.length === 1 && Math.abs(num(sized[0].quantity) ?? 0) >= p.size * 0.999 ? sized[0] : null;
  const target = whole ?? only, others = sized.length - (only ? 1 : 0);
  if (target) {
    const was = activeStop(target);
    if (was === p.price) return { how: "same", was, others };
    if (!movable(target)) return { how: "pro", was, others };
    return { how: "move", was, others, body: { order_id: num(target.algo_order_id), child_orders: [{ order_id: num(stopLeg(target).algo_order_id), trigger_price: p.price }] } };
  }
  return {
    how: "place", was: null, others,
    body: {
      algo_type: "POSITIONAL_TP_SL", trigger_price_type: "MARK_PRICE", symbol: p.symbol, margin_mode: p.mode,
      child_orders: [{ algo_type: "STOP_LOSS", reduce_only: true, side: p.side === "LONG" ? "SELL" : "BUY", type: "CLOSE_POSITION", trigger_price: p.price, trigger_price_type: "MARK_PRICE", symbol: p.symbol, is_activated: true }],
    },
  };
}

// ── The card and the box ──
/** @returns {{ entry: number|null, breakeven: number|null, risk: NonNullable<ReturnType<typeof positionRisk>>, ahead: (price: number) => boolean } | null} */
export function readPosition(row, { tick, takerBps }) {
  const risk = positionRisk(row);
  if (!risk) return null;
  const entry = num(row.average_open_price), dir = risk.side === "LONG" ? 1 : -1;
  return { entry, risk, breakeven: breakevenPrice({ side: risk.side, entry, takerBps, tick }), ahead: (price) => (risk.mark - price) * dir > 0 };
}

/**
 * The stop on a position card: where it rests and what it leaves, the button's words, and whether breakeven is one tap away.
 * `pro` = the button that opens Pro, when Orderly holds it in an order only Pro can change.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null }} [o]
 */
export function stopCard(row, { tick = null, takerBps = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return null;
  const { risk, breakeven } = r, price = risk.stop.kind === "full" ? risk.stop.price : null;
  const seen = exitsOf([row.full_tp_sl?.algo_order, row.partial_tp_sl?.algo_order].filter(Boolean), { symbol: row.symbol, mode: modeOf(row) });
  const how = stopRequest(seen, { symbol: row.symbol, side: risk.side, mode: modeOf(row), size: risk.size, price: 0 }).how;
  const better = breakeven != null && (price == null || (breakeven - price) * (risk.side === "LONG" ? 1 : -1) > 0);
  const p = price == null ? null : pnlAt({ side: risk.side, entry: r.entry, size: risk.size, price, takerBps });
  return {
    pro: how === "pro" ? `${price != null ? "Change the" : "Set a"} stop in Pro →` : null, label: price != null ? "Move stop" : "Set a stop",
    line: price == null ? null : { lead: `Stop at ${tickPrice(price, tick)}`, pnl: p && { ...p, lead: ": about ", tail: p.tail.slice(0, -1) } },
    // offered only when it can rest right now and is better than the stop already there
    breakeven: better && r.ahead(breakeven) ? inputPrice(breakeven, tick) : null,
  };
}
