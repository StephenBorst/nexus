// ── A fork beside its original (borst 2026-12-26) ────────────────────────────────────────────────────────────────────
// The fork's own trades (stamped by exec with whose fork and which version, forkExit.mjs forkStamp) and the original's trades
// over the SAME time, both priced the way /proof prices every strategy: $100 risked a trade, after taker fees and funding
// (marketStory.mjs tradeUsd). A trade that scaled out is ONE trade: its slices count by size. Two records side by side, no
// winner named. Read only: nothing here writes to either record. Route: lab-api routes-fork.mjs.
import { tradeUsd, tally, usdText } from "./marketStory.mjs";
import { rowsSinceStart } from "./runLedger.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { isSlice } from "./tradeReason.mjs";

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };

/** Closed rows → whole trades: { rows, stopPct }. A trade whose last part is still open isn't one yet. */
export function wholeTrades(rows) {
  const by = new Map();
  for (const t of rows) {
    const k = `${t.symbol}|${t.direction}|${ms(t.opened_at)}`;
    by.set(k, [...(by.get(k) || []), t]);
  }
  return [...by.values()].flatMap((parts) => {
    const last = parts.find((t) => !isSlice(t.reason));
    return last ? [{ rows: parts, stopPct: Number(last.sl_percent), last }] : [];
  });
}

/** One whole trade in dollars per $100 risked, or null when any part of it can't be priced. */
export function wholeTradeUsd(trade, { feeBps, fmap }) {
  const qty = trade.rows.reduce((s, t) => s + Number(t.qty), 0);
  if (!(qty > 0)) return null;
  let usd = 0;
  for (const t of trade.rows) {
    const part = tradeUsd({ ...t, sl_percent: trade.stopPct }, { feeBps, fmap });
    if (part == null) return null;
    usd += part * Number(t.qty) / qty;
  }
  return usd;
}

const signedR = (r) => `${r > 0.004 ? "+" : r < -0.004 ? "−" : ""}${Math.abs(r).toFixed(2)}R`;
const tone = (v) => (Math.round(v) > 0 ? "pos" : Math.round(v) < 0 ? "neg" : "flat");

/** One side's numbers, finished. `fmapOf(symbol)` = that market's recorded funding. */
export function sideRecord(rows, { feeBps, fmapOf }) {
  const all = wholeTrades(rows);
  const priced = all.map((t) => ({ usd: wholeTradeUsd(t, { feeBps, fmap: fmapOf(t.last.symbol) }) })).filter((t) => t.usd != null);
  const t = tally(priced), leftOut = all.length - priced.length, byHand = all.filter((t) => t.last.by_hand).length;
  return {
    trades: t.n, won: priced.filter((x) => x.usd > 0).length,
    wonText: t.n ? `${priced.filter((x) => x.usd > 0).length} of ${t.n}` : "—",
    net: t.n ? usdText(t.usd) : "—", netTone: t.n ? tone(t.usd) : "flat",
    avg: t.n ? signedR(t.usd / t.n / 100) : "—", avgTone: t.n ? tone(t.usd / t.n) : "flat",
    ...(leftOut ? { leftOut: `${leftOut} left out: a price or its funding couldn’t be read` } : {}),
    ...(byHand ? { byHand: `${byHand} changed by hand while open` } : {}), // counted all the same: leaving them out would let anyone pick
  };
}

/** The fork's own closed rows: its strategy, this version of it, since the record was last reset. */
export const forkRows = (state, fork) => rowsSinceStart(state, state?.paper_trades).filter((t) => t.fork_of === fork.of && Number(t.fork_at) === Number(fork.at));
/** The original's closed rows opened since `since`. */
export const originalRows = (state, since) => rowsSinceStart(state, state?.paper_trades).filter((t) => ms(t.opened_at) >= since);

export const COMPARE_LINE = "Both at $100 risked a trade, after fees and funding, since your fork started.";
/** What can be said about the two, in one line. Never a winner. */
export const compareLine = (mine, original) => (Math.min(mine.trades, original.trades) < PAPER_MIN_TRADES
  ? `Too few trades to call a difference: wait for ${PAPER_MIN_TRADES} on each side.`
  : "A fork that changed its coins or exits is its own strategy: read the two side by side.");
