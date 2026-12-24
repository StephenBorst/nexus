// Risk desk (2026-11-15, borst: "what's missing for traders?"). The connected account's open positions, read for
// risk in plain words: how far liquidation sits, what the resting stop would lose (and whether it sits past
// liquidation, where it never fires), what funding costs a day at the current estimate, and how the book adds up
// against the account. Facts about the trader's own book, never advice or a grade. Computed in the browser from the
// Orderly SDK's position stream; nothing leaves the device. Pure, tested.

import { modeOf, trailOn } from "./trailStop.mjs";

const num = (v) => { const x = typeof v === "number" ? v : parseFloat(String(v ?? "")); return Number.isFinite(x) ? x : null; };
const r2 = (v) => Math.round(v * 100) / 100;

export const LIQ_NEAR_PCT = 5;      // liquidation this close (% of the mark) = a warning
export const LIQ_WATCH_PCT = 10;    // and this close = worth a look
export const DEFAULT_FUNDING_PERIOD_H = 8;

const coinOf = (s) => String(s ?? "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** Dollars a day at this rate, a rate paid every `periodH` hours. Longs pay a positive one. Below zero = this side pays. */
export const fundingADay = (side, notional, rate, periodH) => -(side === "LONG" ? 1 : -1) * rate * (24 / periodH) * notional;

/**
 * The stop ("sl") or take profit ("tp") resting on a position: `price` when it covers the whole of it, else null.
 * @param {any} row @param {number} size @param {"sl"|"tp"} leg @returns {{ price: number|null, kind: "full"|"partial"|"several"|"none", part: number|null }}
 */
export function restingExit(row, size, leg) {
  const type = leg === "tp" ? "TAKE_PROFIT" : "STOP_LOSS";
  // Orderly keeps the price on a leg that was switched off: a price alone is not an exit
  const at = (x) => { const p = x?.algo_order?.child_orders?.some((c) => c?.algo_type === type && c.is_activated === false) ? null : num(x?.[`${leg}_trigger_price`]); return p != null && p > 0 ? p : null; };
  // An exit with a size of its own (what an order's own TP / SL becomes) covers the position when that size does. The SDK hands
  // over the newest of these orders only, so with more than one resting nobody here can say how much they cover.
  const newest = row?.partial_tp_sl, part = at(newest), covers = part != null && Math.abs(num(newest?.algo_order?.quantity) ?? 0) >= size * 0.999;
  const price = at(row?.full_tp_sl) ?? (covers ? part : null);
  return { price, kind: price != null ? "full" : num(newest?.order_num) > 1 ? "several" : part != null ? "partial" : "none", part };
}

/**
 * One position's risk.
 * @param {object} row  SDK position row (position_qty, mark_price, est_liq_price, full_tp_sl, partial_tp_sl, symbol)
 * @param {{ fundingRate?: number|null, fundingPeriodH?: number|null, equity?: number|null, orders?: any[]|null }} ctx
 *   orders = Orderly's working algo orders, for a trailing stop: the SDK doesn't put one on the position row
 */
export function positionRisk(row, { fundingRate = null, fundingPeriodH = null, equity = null, orders = null } = {}) {
  const qty = num(row?.position_qty), mark = num(row?.mark_price);
  if (qty == null || qty === 0 || mark == null || mark <= 0) return null;
  const long = qty > 0, size = Math.abs(qty), notional = r2(size * mark);
  const liqRaw = num(row?.est_liq_price);
  const liq = liqRaw != null && liqRaw > 0 ? liqRaw : null;
  const liqDistPct = liq == null ? null : r2(((long ? mark - liq : liq - mark) / mark) * 100);
  const lossToLiq = liq == null ? null : r2(size * Math.abs(mark - liq));

  const fixed = restingExit(row, size, "sl"), trail = trailOn(orders, { symbol: row.symbol, long, size, mode: modeOf(row), mark });
  // the one the price reaches first is the stop
  const trailing = trail?.covers && trail.level != null && (fixed.price == null || (trail.level - fixed.price) * (long ? 1 : -1) > 0);
  const sl = trailing ? trail.level : fixed.price, kind = fixed.kind === "none" && trail?.started ? "partial" : fixed.kind;
  const stop = sl == null
    ? { kind }
    : (() => {
        const onLossSide = long ? sl < mark : sl > mark;
        const pastLiq = liq != null && (long ? sl <= liq : sl >= liq);
        return {
          kind: "full", price: sl, pastLiq, ...(trailing ? { trailing } : {}),
          lockedIn: !onLossSide,
          distPct: r2((Math.abs(mark - sl) / mark) * 100),
          loss: onLossSide ? r2(size * Math.abs(mark - sl)) : 0,
        };
      })();

  const rate = num(fundingRate);
  const period = num(fundingPeriodH) && fundingPeriodH > 0 ? fundingPeriodH : DEFAULT_FUNDING_PERIOD_H;
  const fundingPerDay = rate == null ? null : r2(fundingADay(long ? "LONG" : "SHORT", notional, rate, period));

  const eq = num(equity) && equity > 0 ? equity : null;
  return {
    coin: coinOf(row?.symbol), symbol: row?.symbol, side: long ? "LONG" : "SHORT", size, mark, notional,
    liq, liqDistPct, lossToLiq, stop, fundingPerDay,
    shareOfEquity: eq == null ? null : r2(notional / eq),
    stopShareOfEquity: eq == null || stop.kind !== "full" ? null : r2((stop.loss / eq) * 100),
  };
}

/** Flags for one position, most serious first: { level: "warn" | "watch", text }. */
export function positionFlags(p) {
  if (!p) return [];
  const out = [];
  if (p.stop.kind === "full" && p.stop.pastLiq) out.push({ level: "warn", text: p.stop.trailing
    ? `Your ${p.coin} trailing stop is still past liquidation. Liquidation comes first until the price moves your way.`
    : `Your ${p.coin} stop sits past liquidation. Liquidation comes first, so the stop never fires.` });
  if (p.liqDistPct != null && p.liqDistPct <= LIQ_NEAR_PCT) out.push({ level: "warn", text: `${p.coin} liquidation is ${p.liqDistPct.toFixed(1)}% from the mark.` });
  else if (p.liqDistPct != null && p.liqDistPct <= LIQ_WATCH_PCT) out.push({ level: "watch", text: `${p.coin} liquidation is ${p.liqDistPct.toFixed(1)}% from the mark.` });
  if (p.stop.kind === "none") out.push({ level: "watch", text: `No stop resting on ${p.coin}${p.lossToLiq != null ? `. The loss is open until liquidation (about ${usd(p.lossToLiq)}).` : ", so nothing limits the loss."}` });
  if (p.stop.kind === "partial") out.push({ level: "watch", text: `${p.coin} has a stop on part of the position only.` });
  if (p.stop.kind === "several") out.push({ level: "watch", text: `${p.coin} has more than one TP / SL order resting. Check that the stops cover the whole position.` });
  return out;
}

/**
 * The whole book against the account.
 * @param {object[]} rows SDK rows
 * @param {{ equity?: number|null, funding?: Record<string, number>, periods?: Record<string, number>, orders?: any[]|null }} ctx
 *   funding / periods keyed by SDK symbol (PERP_ETH_USDC)
 */
export function riskDesk(rows, { equity = null, funding = {}, periods = {}, orders = null } = {}) {
  const positions = (Array.isArray(rows) ? rows : [])
    .map((r) => positionRisk(r, { fundingRate: funding?.[r?.symbol], fundingPeriodH: periods?.[r?.symbol], orders, equity }))
    .filter(Boolean)
    .sort((a, b) => b.notional - a.notional);
  const eq = num(equity) && equity > 0 ? equity : null;
  const gross = r2(positions.reduce((s, p) => s + p.notional, 0));
  const net = r2(positions.reduce((s, p) => s + (p.side === "LONG" ? p.notional : -p.notional), 0));
  // A stop past liquidation never fires: that position counts as unstopped, its stop's loss is not "at stops".
  const works = (p) => p.stop.kind === "full" && !p.stop.pastLiq;
  const stopped = positions.filter(works);
  const atStops = r2(stopped.reduce((s, p) => s + p.stop.loss, 0));
  const unstopped = positions.filter((p) => !works(p)).map((p) => p.coin);
  const fundRows = positions.filter((p) => p.fundingPerDay != null);
  const fundingPerDay = fundRows.length ? r2(fundRows.reduce((s, p) => s + p.fundingPerDay, 0)) : null;

  const flags = positions.flatMap(positionFlags);
  const longs = positions.filter((p) => p.side === "LONG").length, shorts = positions.length - longs;
  const sameSide = Math.max(longs, shorts);
  if (sameSide >= 2 && (longs === 0 || shorts === 0)) {
    flags.push({ level: "watch", text: `${sameSide} ${longs ? "longs" : "shorts"}, no offset. Crypto tends to move together, so they can act like one bigger ${longs ? "long" : "short"}.` });
  }
  flags.sort((a, b) => (a.level === b.level ? 0 : a.level === "warn" ? -1 : 1));

  return {
    positions, equity: eq, gross, net,
    leverage: eq == null || !positions.length ? null : r2(gross / eq),
    atStops, atStopsPct: eq == null || !stopped.length ? null : r2((atStops / eq) * 100),
    unstopped, fundingPerDay, flags,
  };
}

/** $1,234 / $12.40 / $0.42: whole dollars from $1,000. */
export function usd(v) {
  const x = num(v);
  if (x == null) return "—";
  const a = Math.abs(x);
  const body = a >= 1000 ? Math.round(a).toLocaleString("en-US") : a.toFixed(2);
  return `${x < 0 ? "−" : ""}$${body}`;
}

/** The Trade page's one line for the position on screen. */
export function riskLine(p) {
  if (!p) return null;
  const parts = [`Your ${p.side.toLowerCase()}`];
  parts.push(p.liqDistPct == null ? "no liquidation price read" : `liquidation ${p.liqDistPct.toFixed(1)}% away`);
  if (p.stop.kind === "full") {
    const stop = p.stop.trailing ? "trailing stop" : "stop";
    if (p.stop.pastLiq) parts.push(p.stop.trailing ? "trailing stop still past liquidation" : "stop past liquidation (never fires)");
    else if (p.stop.lockedIn) parts.push(`${stop} locks in profit`);
    else parts.push(`${stop} loses ${usd(p.stop.loss)}${p.stopShareOfEquity != null ? ` (${p.stopShareOfEquity.toFixed(1)}% of account)` : ""}`);
  } else parts.push(p.stop.kind === "partial" ? "stop on part only" : p.stop.kind === "several" ? "more than one TP / SL order" : "no stop");
  if (p.fundingPerDay != null && Math.abs(p.fundingPerDay) >= 0.01) parts.push(`funding ${p.fundingPerDay < 0 ? "pays" : "earns"} ${usd(Math.abs(p.fundingPerDay))}/day`);
  return parts.join(" · ");
}

export const RISK_NOTE = "From your open positions, in this browser. Liquidation is Orderly’s estimate; funding is the current estimated rate, and it changes every period.";
