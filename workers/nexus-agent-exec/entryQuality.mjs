// ── Is this market fit to trade right now? Asked before every LIVE order that adds to a position (borst 2026-12-26, Tier 1 PR D) ──
// An entry (or a DCA safety order) goes out only when all of this has been READ and holds. Unread = no order:
//   1. The price is real: Orderly's mark sits near its index and near the middle of the live order book, three separate numbers.
//   2. The market is alive: enough traded in the last 24 hours, and this order is a small part of it. Gold showed why the order book
//      alone isn't enough (audit, 2026-12-26): a tight book on $1,362 traded all day.
//   3. Getting in is cheap, and so is getting out: the gap between buyers and sellers, and what this size costs, both ways.
//   4. Its leverage is one this market allows (lowered if not, never sent as asked).
//   5. The stop resting on Orderly comes well before the price where Orderly would liquidate.
// The order itself also carries a slippage cap. Exits carry none: an exit goes through.
// LIVE only: no paper record changes. A big trader on the other side is not a reason here. Pure; tests: entryQuality.test.mjs, liveExecution.test.mjs 1j.

import { compactBook, crossBps, KEEP_USD } from "../../app/lib/orderBook.mjs";
import { ASSUMED_TAKER_BPS } from "../../app/lib/paperCosts.mjs";
import { slippageBps } from "../../app/lib/slippage.mjs";

export const INDEX_GAP = 0.03;          // mark vs index
export const BOOK_GAP = 0.01;           // mark vs the middle of the book
export const MAX_SPREAD_BPS = 30;       // read 2026-12-26: BTC 0, HYPE 0.1, ARB 19, NAS100 25
export const MAX_COST_BPS = 30;         // what this size pays against the middle, in or out
export const MIN_DAY_USD = 10_000;      // traded in 24h
export const DAY_SHARE = 0.05;          // the most of a day's trading one position may be
export const ENTRY_SLIPPAGE = 0.005;    // Orderly's `slippage` on a market order (the field Simple Trade sends): 0.5%
export const LIQ_ROOM = 0.9;            // the stop sits within this share of the way to liquidation

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? NaN : Number(v));
const usd = (x) => `$${Math.round(x).toLocaleString("en-US")}`;
const price = (x) => `$${parseFloat(x.toPrecision(6))}`;

/** Orderly's signed order book reply → { b, a }, best first, deep enough to price `need` dollars. null = unread. */
export function bookOf(reply, need = 0) {
  if (reply?.success !== true) return null;
  const pairs = (rows) => (Array.isArray(rows) ? rows.map((r) => [r?.price, r?.quantity]) : null);
  return compactBook({ bids: pairs(reply.data?.bids), asks: pairs(reply.data?.asks) }, Math.max(KEEP_USD, need * 2));
}

/**
 * Why an order of `notional` dollars shouldn't go into this market now, or null.
 * `row` = the market's public row (mark, index, 24h). `dayUsd` counts the whole position (a DCA ladder's later orders too).
 * @returns {{ by: string, why: string, n?: object } | null}  n = the numbers behind it, for the skip log (app/lib/skipLog.mjs)
 */
export function marketRefusal({ coin, mark, notional, dayUsd = notional, row, book }) {
  const m = num(mark), index = num(row?.index_price), day = num(row?.["24h_amount"]);
  const no = (by, why, n) => ({ by, why, ...(n ? { n } : {}) });
  const off = (x) => Math.round(Math.abs(x) * 10_000) / 100;
  if (!(m > 0) || !(index > 0)) return no("price_unread", `${coin}’s price couldn’t be checked`);
  if (Math.abs(m / index - 1) > INDEX_GAP) return no("price_check", `${coin}’s price on Orderly is ${pct(m / index - 1)} away from its index, so it isn’t trusted`, { pct: off(m / index - 1), from: "index" });
  if (!book) return no("book_unread", `${coin}’s order book couldn’t be read`);
  const bid = book.b[0][0], ask = book.a[0][0], mid = (bid + ask) / 2;
  if (Math.abs(m / mid - 1) > BOOK_GAP) return no("price_check", `${coin}’s price is ${pct(m / mid - 1)} away from its order book, so it isn’t trusted`, { pct: off(m / mid - 1), from: "book" });
  if (!(day >= 0)) return no("volume_unread", `${coin}’s 24h volume couldn’t be read`);
  if (day < MIN_DAY_USD) return no("volume", `only ${usd(day)} of ${coin} traded in 24 hours; the agent needs ${usd(MIN_DAY_USD)}`, { day: Math.round(day) });
  if (dayUsd > day * DAY_SHARE) return no("volume", `this ${usd(dayUsd)} trade is more than ${DAY_SHARE * 100}% of the ${usd(day)} of ${coin} traded in 24 hours`, { usd: Math.round(dayUsd), day: Math.round(day) });
  const spread = ((ask - bid) / mid) * 10_000;
  if (spread > MAX_SPREAD_BPS) return no("spread", `${coin}’s buyers and sellers are ${pct(spread / 10_000)} apart; the most the agent accepts is ${pct(MAX_SPREAD_BPS / 10_000)}`, { bps: Math.round(spread * 10) / 10 });
  for (const buy of [true, false]) { // one is the way in, the other the way out
    const c = crossBps(book, buy, notional);
    if (!c || c.thin || c.bps > MAX_COST_BPS) return no("depth", `${coin}’s order book is too thin for a ${usd(notional)} trade`, { usd: Math.round(notional) });
  }
  return null;
}
const pct = (x) => `${Math.round(Math.abs(x) * 10_000) / 100}%`;

/**
 * What a market order of `notional` dollars would fill at against Orderly's mark, in the bps live fills are kept in (slippage.mjs:
 * positive = worse). `gap` = the middle of the book against the mark (positive = the book sits higher). lab-api's check before going
 * live reads it (liveCheck.mjs): slippagePause.mjs counts these fills. null = unread.
 */
export function fillsAgainstMark(book, mark, notional) {
  const m = num(mark), up = crossBps(book, true, notional), down = crossBps(book, false, notional);
  if (!(m > 0) || !up || !down) return null;
  const mid = (book.b[0][0] + book.a[0][0]) / 2;
  return { gap: slippageBps("BUY", m, mid), buy: slippageBps("BUY", m, mid * (1 + up.bps / 10_000)), sell: slippageBps("SELL", m, mid * (1 - down.bps / 10_000)) };
}

/** The most leverage this market allows (1 ÷ its initial margin). null = unread. */
export function maxLeverage(info) {
  const imr = num(info?.base_imr);
  return imr > 0 && imr <= 1 ? Math.floor(1 / imr + 1e-9) : null;
}

/** Orderly's `GET /v1/positions` → what the liquidation estimate needs. null = unread, never "no positions". */
export function accountOf(reply) {
  const collateral = num(reply?.data?.total_collateral_value), rows = reply?.data?.rows;
  if (reply?.success !== true || !(collateral >= 0) || !Array.isArray(rows)) return null;
  let held = 0; // the margin the other cross positions keep
  for (const r of rows) {
    const q = num(r?.position_qty);
    if (q === 0 || String(r?.margin_mode).toUpperCase() === "ISOLATED") continue;
    const need = Math.abs(q) * num(r?.mark_price) * num(r?.mmr);
    if (!Number.isFinite(need)) return null;
    held += need;
  }
  return { collateral, held };
}

/**
 * Where Orderly would liquidate this position right after it opens at `mark`: Orderly's own cross-margin formula with one new
 * position (test-pinned to bracketLiqEst.mjs, the Bracket Ticket's). A price · 0 = never on this side · null = unread.
 */
export function liquidationPrice({ direction, mark, notional, info, account }) {
  const m = num(mark), n = num(notional), imr = num(info?.base_imr), base = num(info?.base_mmr), factor = num(info?.imr_factor);
  if (!(m > 0) || !(n > 0) || !(imr > 0) || !(base > 0) || !(factor >= 0) || !account) return null;
  const mmr = Math.max(base, (base / imr) * factor * n ** 0.8);
  const spare = account.collateral - account.held - (n * ASSUMED_TAKER_BPS) / 10_000, q = n / m;
  if (!(spare > 0)) return m;
  if (direction === "LONG") return mmr < 1 ? Math.min(m, Math.max(0, (n - spare) / (q * (1 - mmr)))) : m;
  return Math.max(m, (n + spare) / (q * (1 + mmr)));
}

/** Why the stop doesn't protect this trade: Orderly would liquidate first, or nearly. null = it does. `stop` = the one resting on Orderly. */
export function liquidationRefusal({ coin, direction, mark, stop, liq }) {
  if (liq === null) return { by: "liq_unread", why: `${coin}’s liquidation price couldn’t be worked out` };
  if (liq === 0) return null;
  if (Math.abs(stop - mark) <= Math.abs(liq - mark) * LIQ_ROOM && (direction === "LONG" ? stop > liq : stop < liq)) return null;
  return { by: "liquidation", why: `Orderly would liquidate this ${coin} ${direction === "SHORT" ? "short" : "long"} near ${price(liq)}, before or right at its stop (${price(stop)}). Trade smaller, use a closer stop, or add funds`, n: { liq: Number(liq.toPrecision(6)), stop } };
}
