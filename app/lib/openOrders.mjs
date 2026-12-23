// ── Simple Trade's open orders (borst 2026-12-23, PR 2 of the /perp redesign) ──────────────────────────────────────────
// Orderly's working orders as one short line each, with what a Cancel tap sends. A stop is named as a stop, so cancelling
// your protection never looks like cancelling an entry. Finished strings only. Pure, tested (openOrders.test.mjs).

import { sizeUsd } from "./simpleTicket.mjs";
import { coinLabel } from "./ticker.mjs";
import { tickPrice } from "./tickPrice.mjs";

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const EXITS = new Set(["TP_SL", "POSITIONAL_TP_SL"]);

/** The TP / SL legs still armed under an order, as text; null = none. */
function exitsText(o, tick) {
  const legs = [], walk = (c) => { if (!c) return; if (["TAKE_PROFIT", "STOP_LOSS"].includes(c.algo_type)) legs.push(c); (c.child_orders ?? []).forEach(walk); };
  (o?.child_orders ?? []).forEach(walk);
  const armed = legs.filter((l) => num(l.trigger_price) > 0 && !["CANCELLED", "REJECTED", "FILLED"].includes(String(l.algo_status ?? "").toUpperCase()));
  const say = (type, word) => { const l = armed.find((x) => x.algo_type === type); return l ? `${word} ${tickPrice(l.trigger_price, tick)}` : null; };
  return [say("TAKE_PROFIT", "TP"), say("STOP_LOSS", "SL")].filter(Boolean).join(" · ") || null;
}

export function orderCard(o, tick = null) {
  if (!o || !/^PERP_/i.test(String(o.symbol))) return null;
  const algo = o.algo_order_id != null, kind = String(o.algo_type ?? ""), coin = coinLabel(o.symbol);
  const id = algo ? (o.root_algo_order_id || o.algo_order_id) : o.order_id;
  if (!id) return null;
  const buy = String(o.side).toUpperCase() === "BUY", way = buy ? "buy" : "sell";
  const qty = num(o.quantity) ?? 0, done = num(o.total_executed_quantity) ?? num(o.executed) ?? 0;
  const price = num(o.price), trigger = num(o.trigger_price);
  const exits = exitsText(o, tick);
  let title, detail;
  if (EXITS.has(kind)) {
    title = "TP / SL";
    detail = [exits, kind === "POSITIONAL_TP_SL" ? "closes the position" : qty > 0 ? `closes ${qty} ${coin}` : "closes part of the position"];
  } else {
    const stop = kind === "STOP" || kind === "TRAILING_STOP";
    const type = String(o.type ?? "").toUpperCase();
    title = kind === "TRAILING_STOP" ? `Trailing stop ${way}` : stop ? `Stop ${way}` : type === "MARKET" ? `Market ${way}` : `Limit ${way}`;
    const at = stop ? trigger : price;
    const value = qty * (price ?? trigger ?? 0);
    detail = [at > 0 ? `at ${tickPrice(at, tick)}` : null, value > 0 ? sizeUsd(value) : `${qty} ${coin}`, done > 0 && qty > 0 ? `${Math.floor((done / qty) * 100)}% filled` : null,
      o.reduce_only ? "reduce only" : null, exits];
  }
  return { key: `${algo ? "algo" : "order"}:${id}`, coin, symbol: o.symbol, title, detail: detail.filter(Boolean).join(" · "), cancel: { algo, id, symbol: o.symbol } };
}

/**
 * The market on screen first, then the newest.
 * @param {object[]|null|undefined} rows @param {{ symbol?: string, ticks?: Record<string, number> }} [o]
 */
export function orderCards(rows, { symbol, ticks = {} } = {}) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .map((/** @type {any} */ o) => ({ card: orderCard(o, ticks[o?.symbol] ?? null), at: num(o?.created_time) ?? 0 }))
    .filter((x) => x.card && !seen.has(x.card.key) && seen.add(x.card.key))
    .sort((a, b) => Number(b.card.symbol === symbol) - Number(a.card.symbol === symbol) || b.at - a.at)
    .map((x) => /** @type {NonNullable<ReturnType<typeof orderCard>>} */ (x.card));
}

/** Why there is no list, in words; null = show it. The section is not there at all until the account can trade. */
export function ordersNote({ loading, failed, rows, count }) {
  if (failed && !Array.isArray(rows)) return "Couldn’t read your open orders. Pro has them.";
  if (loading || !Array.isArray(rows)) return "Reading your open orders…";
  return count ? null : "No open orders.";
}
