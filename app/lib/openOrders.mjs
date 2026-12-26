// ── Simple Trade's open orders (borst 2026-12-23, PR 2 of the /perp redesign) ──────────────────────────────────────────
// Orderly's working orders as one short line each, with what a Cancel tap sends. A stop is named as a stop, so cancelling
// your protection never looks like cancelling an entry. Finished strings only. Pure, tested (openOrders.test.mjs).

import { sizeUsd } from "./simpleTicket.mjs";
import { coinLabel } from "./ticker.mjs";
import { tickPrice } from "./tickPrice.mjs";
import { readTrail } from "./trailStop.mjs";
import { trailText, trailWords } from "./simpleStop.mjs";

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
/** How far a trailing stop hangs behind and where that puts it now (the live mark counts: Orderly's list keeps the high it had when read), or the price it is waiting for. */
function trailDetail(o, tick, mark) {
  const t = readTrail(o, mark);
  if (!t) return null;
  return t.started ? `${trailWords(t, tick)}${t.level ? ` · now ${tickPrice(t.level, tick)}` : ""}` : `${trailText(t, tick)} behind, from ${tickPrice(t.from, tick)}`;
}
const EXITS = new Set(["TP_SL", "POSITIONAL_TP_SL"]);

/** The TP / SL legs still armed under an order: { TP, SL } prices; a leg that isn't there is null. */
export function armedExits(o) {
  const legs = [], walk = (c) => { if (!c) return; if (["TAKE_PROFIT", "STOP_LOSS"].includes(c.algo_type)) legs.push(c); (c.child_orders ?? []).forEach(walk); };
  (o?.child_orders ?? []).forEach(walk);
  const armed = legs.filter((l) => num(l.trigger_price) > 0 && !["CANCELLED", "REJECTED", "FILLED"].includes(String(l.algo_status ?? "").toUpperCase()));
  const at = (type) => num(armed.find((x) => x.algo_type === type)?.trigger_price);
  return { TP: at("TAKE_PROFIT"), SL: at("STOP_LOSS") };
}
function exitsText(o, tick) {
  return Object.entries(armedExits(o)).filter(([, p]) => p).map(([word, p]) => `${word} ${tickPrice(p, tick)}`).join(" · ") || null;
}

export function orderCard(o, tick = null, mark = null) {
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
    detail = [kind === "TRAILING_STOP" ? trailDetail(o, tick, mark) : at > 0 ? `at ${tickPrice(at, tick)}` : null, value > 0 ? sizeUsd(value) : `${qty} ${coin}`, done > 0 && qty > 0 ? `${Math.floor((done / qty) * 100)}% filled` : null,
      o.reduce_only ? "reduce only" : null, exits];
  }
  return { key: `${algo ? "algo" : "order"}:${id}`, coin, symbol: o.symbol, title, detail: detail.filter(Boolean).join(" · "), cancel: { algo, id, symbol: o.symbol } };
}

/**
 * The market on screen first, then the newest.
 * @param {object[]|null|undefined} rows @param {{ symbol?: string, ticks?: Record<string, number>, live?: Record<string, { mark_price?: any }> }} [o] `live` = the 5 s futures rows
 */
export function orderCards(rows, { symbol, ticks = {}, live = {} } = {}) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .map((/** @type {any} */ o) => ({ card: orderCard(o, ticks[o?.symbol] ?? null, live[o?.symbol]?.mark_price ?? null), at: num(o?.created_time) ?? 0 }))
    .filter((x) => x.card && !seen.has(x.card.key) && seen.add(x.card.key))
    .sort((a, b) => Number(b.card.symbol === symbol) - Number(a.card.symbol === symbol) || b.at - a.at)
    .map((x) => /** @type {NonNullable<ReturnType<typeof orderCard>>} */ (x.card));
}

/**
 * The same orders as levels on the chart of `symbol` (chartLines.mjs): limits, stops and the exits still armed under them.
 * @param {object[]|null|undefined} rows @param {string} symbol @param {number|null} [mark] the live one, for a trailing stop
 */
export function orderLines(rows, symbol, mark = null) {
  return (Array.isArray(rows) ? rows : []).filter((/** @type {any} */ o) => o?.symbol === symbol && orderCard(o)).flatMap((/** @type {any} */ o) => {
    const kind = String(o.algo_type ?? ""), limit = String(o.side).toUpperCase() === "BUY" ? "Buy" : "Sell";
    const own = EXITS.has(kind) ? null : kind === "TRAILING_STOP" ? ["Trail", readTrail(o, mark)?.level] : kind === "STOP" ? ["Stop", num(o.trigger_price)]
      : String(o.type ?? "").toUpperCase() === "MARKET" ? null : [limit, num(o.price)];
    return [own, ...Object.entries(armedExits(o))].filter((l) => l && Number(l[1]) > 0).map((l) => ({ kind: /** @type {const} */ ("order"), label: String(l[0]), price: Number(l[1]) }));
  });
}

/** Why there is no list, in words; null = show it. The section is not there at all until the account can trade. */
export function ordersNote({ loading, failed, rows, count }) {
  if (failed && !Array.isArray(rows)) return "Couldn’t read your open orders. Pro has them.";
  if (loading || !Array.isArray(rows)) return "Reading your open orders…";
  return count ? null : "No open orders.";
}
