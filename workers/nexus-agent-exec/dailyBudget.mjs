// ── No live trade risks more than what is left of the day's loss limit (borst 2026-12-26) ────────────────────────────────
// `maxDailyLossUsdc` used to be asked only AFTER a loss was booked: an agent $45 into a $50 day could still open a trade that
// loses $80 at its stop. Now, before any live order is sent, the trade's loss at its own stop, with a taker fee in and out, has
// to fit in what is left of the day. Too big = made smaller. Too small to place after that = not placed, and said why.
//
// What is left is the limit's own sum (logic.mjs dailyCapBlocked): the limit plus the day's closed P&L, so a green day has more
// room and the day still can't close below −limit at the stops.
// LIVE ONLY. Every paper record (house, claimed, a person's own) is sized exactly as before: their entries are compared with
// the strategy's own signals, and the backtest runs the same rules.
// It bounds the loss at the STOP. A price that jumps past the stop, or funding, can still cost more.
// Pure; tests: dailyBudget.test.mjs, liveExecution.test.mjs 1h.

import { snapQty, dcaUnitMargin } from "./logic.mjs";
import { ASSUMED_TAKER_BPS } from "../../app/lib/paperCosts.mjs";
import { activeGuardrails } from "../../app/lib/agentGuardrails.mjs";

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** Dollars the day may still lose. The R stop counts too where a trade has a known R. 0 = none. null = no usable limit. */
export function budgetLeft(state, config) {
  const cap = num(config?.maxDailyLossUsdc);
  if (!(cap > 0)) return null;
  const usd = cap + (num(state?.daily_pnl) || 0);
  const { dailyR } = activeGuardrails(config);
  const inR = dailyR === null ? Infinity : (dailyR + (num(state?.daily_r) || 0)) * num(config.riskPerTradeUsd);
  return Math.max(0, Math.min(usd, inR));
}

/** A position this big, closed at a stop `slPercent` away, with a taker fee each way: dollars lost. */
export const lossAtStop = (notional, slPercent) => notional * (slPercent / 100 + (2 * ASSUMED_TAKER_BPS) / 10_000);

/** What a DCA ladder's safety orders would add to the base order, in dollars of position (nextSafetyOrder's own margins). */
export const ladderAdds = (capital, dca, leverage) => (dca ? (capital - dcaUnitMargin(capital, dca)) * leverage : 0);

/**
 * The size that fits.
 * @param {{ left: number|null, qty: number, price: number, slPercent: number, adds?: number, rules: { baseTick: number, baseMin: number, minNotional: number } }} p
 * @returns {{ ok: true, qty: number, scale: number, loss: number } | { ok: false, loss: number }}
 *   scale 1 = it already fits, qty untouched. ok:false = even the market's smallest order risks too much. A limit or a stop
 *   that can't be read never passes.
 */
export function fitBudget({ left, qty, price, slPercent, adds = 0, rules }) {
  const loss = lossAtStop(qty * price + adds, slPercent);
  if (left === null || !(loss > 0)) return { ok: false, loss };
  if (loss <= left) return { ok: true, qty, scale: 1, loss };
  const scale = left / loss;
  const snap = snapQty({ capitalPerTrade: qty * price * scale, leverage: 1, markPrice: price, ...rules });
  return snap.ok ? { ok: true, qty: snap.qty, scale, loss } : { ok: false, loss };
}

const usd = (x) => { const v = Math.round(x * 100) / 100; return `$${v.toLocaleString("en-US", Number.isInteger(v) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };

/** Why nothing was opened. Says the same thing tick after tick, so it is stored once. */
export const budgetRefusal = ({ left, config, coin }) => (left === null
  ? "the daily loss limit couldn’t be read"
  : `${usd(left)} is left of the day’s ${usd(Number(config.maxDailyLossUsdc))} loss limit, too little for the smallest ${coin} trade with this stop`);
/** Said with the trade when it was made smaller. */
export const budgetCutLine = ({ from, to, left }) => `Made smaller, ${usd(from)} to ${usd(to)}: ${usd(left)} was left of the day’s loss limit.`;
