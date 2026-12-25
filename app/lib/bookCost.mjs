// ── What a paper trade would have lost to slippage on Orderly's real order book (borst 2026-12-25) ───────────────────
// A paper fill books Orderly's mark price and a taker fee, nothing for the gap between buyers and sellers. This prices that gap: the
// books are kept once a minute (workers/nexus-lab-api/paperBooks.mjs), and each leg of a closed trade walks the book of its own minute
// at the size $100 of risk needs. Cost = the average price that size gets against the middle price, in bps.
//
// A SECOND number beside the record, never in it: no paper row, total, win rate or expectancy changes. It starts when the books
// start: an older trade has no book and is never given today's. A leg with no book leaves its trade out, counted: never a free fill.
// Pure; tested: bookCost.test.mjs.

import { RISK_USD } from "./storyWords.mjs";
import { ledgerRowKey } from "./runLedger.mjs";

/** Kept per side. Our largest trade at $100 risked was $7,117 (2026-12-25), so a fill past this met a really thin book. */
export const KEEP_USD = 25_000;
/** A leg uses its own minute's book, else the nearest within this many minutes. */
export const NEAR_MIN = 3;

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
export const minuteOf = (v) => { const t = ms(v); return t == null ? null : Math.floor(t / 60_000); };
export const bookKey = (axis, row) => `${axis}|${ledgerRowKey(row)}`;

/** One reply of Orderly's order book → { b, a }, best price first, KEEP_USD a side. Null: not a book, crossed, or a side with nobody on it. */
export function compactBook(data, keepUsd = KEEP_USD) {
  if (!Array.isArray(data?.bids) || !Array.isArray(data?.asks)) return null;
  const take = (levels, dir) => {
    const good = levels.map((l) => [Number(l?.[0]), Number(l?.[1])]).filter(([p, q]) => p > 0 && q > 0 && p * q < Infinity).sort((x, y) => dir * (x[0] - y[0]));
    const out = [];
    for (let usd = 0, i = 0; i < good.length && usd < keepUsd; i++) { out.push(good[i]); usd += good[i][0] * good[i][1]; }
    return out;
  };
  const b = take(data.bids, -1), a = take(data.asks, 1);
  return b.length && a.length && a[0][0] >= b[0][0] ? { b, a } : null;
}

/** A market order of `usd` against the book → { bps, thin }. thin = the book ran out: the rest is priced at its last level, so bps is a minimum. */
export function crossBps(book, buy, usd) {
  const levels = buy ? book?.a : book?.b;
  if (!levels?.length || !(usd > 0)) return null;
  const mid = (book.a[0][0] + book.b[0][0]) / 2, want = usd / mid;
  let left = want, paid = 0;
  for (const [p, q] of levels) { const x = Math.min(left, q); paid += x * p; left -= x; if (left <= 0) break; }
  const thin = left > want * 1e-9;
  if (thin) paid += left * levels.at(-1)[0];
  return { bps: Math.round(Math.abs(paid / want / mid - 1) * 1e6) / 100, thin };
}

/** The dollars each leg trades when the stop costs RISK_USD. */
export function legSizes(row) {
  const entry = Number(row?.entry_price), exit = Number(row?.exit_price), stop = Number(row?.sl_percent);
  if (!(entry > 0) || !(exit > 0) || !(stop > 0) || (row.direction !== "LONG" && row.direction !== "SHORT")) return null;
  const usd = RISK_USD / (stop / 100);
  return { entryUsd: usd, exitUsd: usd * exit / entry, buyIn: row.direction === "LONG" };
}

/** Both legs priced → dollars per $100 risked. */
export function costUsd(row, inBps, outBps) {
  const s = legSizes(row);
  // isFinite first: null >= 0 is true, and an unread leg must never be a free one.
  return s && [inBps, outBps].every((x) => Number.isFinite(x) && x >= 0) ? (s.entryUsd * inBps + s.exitUsd * outBps) / 10_000 : null;
}

const day = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** What /proof prints: the same trades twice, as booked and after slippage.
 *  @param {Array<{ usd: number, opened: number, cost?: number | null, thin?: boolean }>} trades priced trades (marketStory.mjs). cost: null =
 *    a leg has no book, undefined = not worked out yet (the job is hourly)
 *  @param {{ since: number | null } | null | undefined} books null = the costs couldn't be read */
export function bookColumn(trades, books, { usdText, toneOf, label = "After slippage" }) {
  const none = { value: "—", tone: "flat", under: null, line: null, n: 0, raw: null };
  if (books === undefined) return null;
  if (books === null) return { ...none, under: "unread" };
  if (!books.since) return { ...none, under: "starting" };
  const mine = trades.filter((t) => t.opened >= books.since), got = mine.filter((t) => t.cost != null);
  const out = mine.filter((t) => t.cost === null).length, soon = mine.length - got.length - out;
  const gaps = `${out ? ` ${out} left out: no order book was read for ${out === 1 ? "it" : "them"}.` : ""}${soon ? ` ${soon} just closed, worked out within the hour.` : ""}`;
  if (!got.length) return { ...none, under: `from ${day(books.since)}`, line: `${label}: counts trades opened from ${day(books.since)}.${gaps}` };
  const booked = got.reduce((s, t) => s + t.usd, 0), after = got.reduce((s, t) => s + t.usd - t.cost, 0), thin = got.filter((t) => t.thin).length;
  return {
    value: usdText(after), tone: toneOf(after), under: `was ${usdText(booked)}`, n: got.length, raw: after,
    line: `${label}: ${usdText(after)}, was ${usdText(booked)}, on ${got.length} ${got.length === 1 ? "trade" : "trades"} opened since ${day(books.since)}.${gaps}${thin ? ` ${thin} met a book too thin for the size, so the real cost was higher.` : ""}`,
  };
}
