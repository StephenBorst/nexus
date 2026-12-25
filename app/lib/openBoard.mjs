// ── The open board: one row per paper bot, from its whole record (open observatory step 3, 2026-12-22) ───────────────
// Built inside GET /signals/story from the same priced trades as the story line and the family radar (marketStory.mjs), so
// the three can never print different money: an engine's week is part of its family's week, which is part of the total.
// The rows come from the permanent ledger (runLedger.mjs), not the last-50 window.
//
// A row says what the bot made (this week, 30 days, all time), the win rate beside the rate it needed, how many trades that
// is, how far it fell from its own high, and what it holds now. `status` / `live` are the registry's two hand-set switches
// (readPipeline.mjs); a row carries no grade and no verdict. The two yardstick bots (yardstickBots.mjs) get rows of
// their own and are in no total. Every string is finished here. Pure; tested: openBoard.test.mjs.

import { bookColumn } from "./bookCost.mjs";

const DAY = 86_400_000;
const day = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The deepest fall of a running total from its own high (start 0), in close order. 0 = never fell. */
export function drawdownUsd(trades) {
  let sum = 0, high = 0, worst = 0;
  for (const t of [...trades].sort((a, b) => a.closed - b.closed)) { sum += t.usd; high = Math.max(high, sum); worst = Math.min(worst, sum - high); }
  return worst;
}

export const YARDSTICK_ROWS = Object.freeze([
  Object.freeze({ axis: "coin_flip", name: "Coin flip", what: "A random coin and side each hour, taken when it holds nothing. Same exit, coins and costs as the engines. One random run, so it is noisy too." }),
  Object.freeze({ axis: "family_agreement", name: "Family agreement", what: "Goes with a coin and side when two or more independent families have just come to hold it, and more hold it than the other side." }),
]);

/**
 * @param {{ axis: string, name: string, what?: string, family: string|null, style: string|null, direction: "LONG"|"SHORT"|"BOTH",
 *   trades: Array<{ side: string, closed: number, usd: number }>, leftOut: number, open: { coin: string, side: string }|null,
 *   unread?: boolean, since?: number|null, status?: "running"|"stopped", live?: boolean }} b `trades` = every closed trade of the record that could be priced
 * @param {{ now: number, tally: Function, usdText: Function, toneOf: Function, minTrades: number }} o marketStory's own arithmetic
 */
export function boardRow(b, { now, tally, usdText, toneOf, minTrades, books }) {
  const base = { axis: b.axis, name: b.name, ...(b.what ? { what: b.what } : {}), family: b.family, style: b.style, direction: b.direction, status: b.status === "stopped" ? "stopped" : "running", live: b.live === true };
  if (b.unread) return { ...base, unread: true, d7: null, d30: null, all: null, closed: null, rate: null, perTrade: null, sort: null, open: null, openCoin: null, sides: [], since: null, days: null, drawdown: null, leftOut: null, book: null };
  const money = (ts) => { const t = tally(ts); return { usd: t.n ? usdText(t.usd) : "—", tone: t.n ? toneOf(t.usd) : "flat" }; };
  const within = (days) => b.trades.filter((t) => t.closed > now - days * DAY);
  const all = tally(b.trades), enough = all.n >= minTrades;
  const dd = drawdownUsd(b.trades), days = b.since ? Math.max(0, Math.floor((now - b.since) / DAY)) : null;
  const book = bookColumn(b.trades, books, { usdText, toneOf });
  const rateOf = (t) => (t.n >= minTrades ? `${Math.round(t.winPct)}% won · needed ${Math.round(t.needPct)}%` : t.n ? "too few to say" : "none closed yet");
  const sideLine = (label, side) => { const ts = b.trades.filter((t) => t.side === side), t = tally(ts); return t.n ? `${label}: ${usdText(t.usd)} over ${plural(t.n, "trade")}, ${rateOf(t)}` : `${label}: none closed yet`; };
  return {
    ...base, unread: false,
    d7: money(within(7)), d30: money(within(30)), all: money(b.trades),
    closed: all.n, rate: rateOf(all), perTrade: all.n ? `${usdText(all.usd / all.n)} a trade` : null,
    // numbers for the page's sort only; null = nothing to rank
    sort: { d7: within(7).length ? tally(within(7)).usd : null, d30: within(30).length ? tally(within(30)).usd : null, all: all.n ? all.usd : null, win: enough ? all.winPct - all.needPct : null, winPct: enough ? all.winPct : null, need: enough ? all.needPct : null, closed: all.n, dd: all.n ? dd : null, days, book: book?.raw ?? null },
    open: b.open ? `${b.open.coin} ${b.open.side.toLowerCase()}` : null, openCoin: b.open?.coin ?? null, openSide: b.open?.side ?? null,
    sides: b.direction === "BOTH" ? [sideLine("Longs", "LONG"), sideLine("Shorts", "SHORT")] : [],
    drawdown: all.n ? { usd: usdText(dd), tone: toneOf(dd) } : null,
    since: b.since ? `Since ${day(b.since)}` : null, days: days == null ? null : plural(days, "day"),
    book, // the same trades after slippage, since the books began (bookCost.mjs)
    leftOut: b.leftOut ? `${plural(b.leftOut, "trade")} left out: a cost couldn’t be read` : null,
  };
}
