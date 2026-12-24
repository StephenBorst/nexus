// ── Orderly's own trailing stop, read (borst 2026-12-24) ───────────────────────────────────────────────────────────────
// A TRAILING_STOP order rests at Orderly, so it works with this page closed. It keeps the best mark price since it started
// (`extreme_price`: the high under a long, the low over a short) and closes at market once the mark comes back by the distance: a
// share of that price (`callback_rate`) or dollars (`callback_value`). This file only reads: where one sits and whether it
// covers a position. Every screen's "no stop" (riskDesk.mjs), Simple's card, open orders and chart use it; what is sent is in simpleStopRun.mjs.
// Pure, tested (trailStop.test.mjs).

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const upper = (v) => String(v ?? "").toUpperCase();
const LIVE = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);

export const modeOf = (o) => (upper(o?.margin_mode) === "ISOLATED" ? "ISOLATED" : "CROSS");
/** Is this algo order still working at Orderly? */
export const isWorking = (o) => LIVE.has(upper(o?.root_algo_status ?? o?.algo_status));

/** @typedef {{ by: "pct"|"usd", n: number }} Trail how far behind: percent, or dollars */

/** @returns {Trail|null} */
export function trailOf(o) {
  const rate = num(o?.callback_rate), value = num(o?.callback_value);
  return rate > 0 ? { by: "pct", n: Math.round(rate * 1e6) / 1e4 } : value > 0 ? { by: "usd", n: value } : null;
}
/** Where a trail this far behind `best` closes. */
export const trailLevel = (long, best, { by, n }) => best + (long ? -1 : 1) * (by === "pct" ? (best * n) / 100 : n);

/**
 * One trailing order, or null when it isn't one that can be read. An order made in Pro can wait for a start price: until then it
 * protects nothing and has no level. `best` = the high or low it hangs from, the mark when that is already better or Orderly sent none.
 * @param {any} o @param {number|null} [mark]
 */
export function readTrail(o, mark = null) {
  const trail = o?.algo_type === "TRAILING_STOP" ? trailOf(o) : null;
  if (!trail) return null;
  const long = upper(o.side) === "SELL", from = num(o.activated_price), started = !(from > 0) || o.is_activated === true;
  const seen = [num(o.extreme_price), num(mark)].filter((p) => p > 0);
  const best = started && seen.length ? (long ? Math.max(...seen) : Math.min(...seen)) : null, level = best == null ? null : trailLevel(long, best, trail);
  return { ...trail, id: num(o.algo_order_id), long, qty: Math.abs(num(o.quantity) ?? 0), started, from: started ? null : from, best, level: level > 0 ? level : null, at: num(o.created_time) ?? 0 };
}

/**
 * The trailing stop on a position: the newest that covers all of it, else the newest. Not one that fired, nor an entry (it isn't reduce only).
 * @param {any[]|null|undefined} orders @param {{ symbol: string, long: boolean, size: number, mode: string, mark?: number|null }} p
 */
export function trailOn(orders, { symbol, long, size, mode, mark = null }) {
  const found = (Array.isArray(orders) ? orders : [])
    .filter((o) => o?.symbol === symbol && isWorking(o) && modeOf(o) === mode && o.reduce_only !== false && o.is_triggered !== true && !(num(o.total_executed_quantity) > 0))
    .map((o) => readTrail(o, mark)).filter((t) => t && t.long === long)
    .map((t) => ({ .../** @type {NonNullable<ReturnType<typeof readTrail>>} */ (t), covers: t.qty >= size * 0.999 }))
    .sort((a, b) => Number(b.covers) - Number(a.covers) || b.at - a.at);
  return found.length ? { ...found[0], others: found.length - 1 } : null;
}
