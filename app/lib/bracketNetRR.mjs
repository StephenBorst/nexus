// The Bracket Ticket's after-fees line (borst 2026-12-20). Pure math on the three levels the ticket already shows: no
// fetch, no state, and nothing here feeds the ticket's readiness, submit gate or order bodies.
//
// Definitions (per unit, so size cancels):
//   risk   = |entry - stop|            reward = |target - entry|          gross R:R = reward / risk
//   fee on a leg = that leg's price x the taker rate. Entry is a market order and the position stop / take-profit fire as
//   market orders, so all three legs are taken at the taker rate.
//   net R:R = (reward - fees if the target fills) / (risk + fees if the stop fills)
//   fee drag = (entry fee + stop-leg fee) / risk: the share of the stop distance that fees take on a stopped trade.
// Slippage and funding are not in it. The rate is the caller's (the account's own taker rate, from accountTakerBps), else
// ASSUMED_TAKER_BPS (the Lab's stated assumption), and then the line says it is an estimate.

import { marketFees } from "./marketFees.mjs";
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";

/** A quiet note shows when fees on a stopped trade are this share of the stop distance, or more. */
export const FEE_DRAG_WARN_PCT = 25;

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * @param {{ side: "LONG"|"SHORT", entry: number, stop: number, target: number, feeBps?: number }} o
 * @returns {null | { side: string, grossRR: number, netRR: number, feeBps: number, feeSource: "account"|"assumed", dragPct: number, warn: boolean }}
 *   null for anything that is not a real bracket: unknown side, a non-positive or non-number level, or levels on the wrong
 *   side of the entry (a long needs stop < entry < target; a short needs target < entry < stop).
 */
export function bracketNetRR({ side, entry, stop, target, feeBps } = {}) {
  const e = num(entry), s = num(stop), t = num(target);
  if (!(e > 0) || !(s > 0) || !(t > 0)) return null;
  const long = side === "LONG";
  if (!long && side !== "SHORT") return null;
  if (long ? !(s < e && e < t) : !(t < e && e < s)) return null;
  const given = num(feeBps);
  const useGiven = given != null && given >= 0 && given <= 100;
  const bps = useGiven ? given : ASSUMED_TAKER_BPS;
  const rate = bps / 10_000;
  const risk = Math.abs(e - s), reward = Math.abs(t - e);
  const feeEntry = e * rate, feeStop = s * rate, feeTarget = t * rate;
  const netLoss = risk + feeEntry + feeStop;
  const netWin = reward - feeEntry - feeTarget;
  const dragPct = ((feeEntry + feeStop) / risk) * 100;
  return {
    side,
    grossRR: reward / risk,
    netRR: netWin / netLoss,
    feeBps: bps,
    feeSource: useGiven ? "account" : "assumed",
    dragPct,
    warn: dragPct >= FEE_DRAG_WARN_PCT,
  };
}

/**
 * The account's taker rate on this market in bps, from Orderly's account info (marketFees.mjs picks the crypto or the RWA
 * one; the SDK itself divides both by 1e4 for an order fee: they are already bps), or null when it cannot be trusted: not
 * connected, still loading, missing, not a number, negative, or over 100 bps. Never a guess, and a missing field is never
 * read as a 0 fee.
 * @param {{ connected?: boolean, loading?: boolean, info?: Parameters<typeof marketFees>[0], symbol?: string, rwaMarkets?: Record<string, unknown> | null }} o
 * @returns {number | null}
 */
export function accountTakerBps({ connected, loading, info, symbol, rwaMarkets } = {}) {
  if (connected !== true || loading === true) return null;
  const n = marketFees(info, symbol, rwaMarkets).taker;
  return n != null && n >= 0 && n <= 100 ? n : null;
}

const r2 = (v) => (Math.round(v * 100) / 100).toFixed(2).replace("-", "\u2212");

/**
 * The ticket's words for it, or null with nothing to say.
 * @returns {null | { row: { label: string, value: string, note: string }, warn: string | null }}
 */
export function feeLine(r) {
  if (!r) return null;
  const bps = `${Number(r.feeBps.toFixed(2))} bps`;
  return {
    row: {
      label: "Reward to risk",
      value: `${r2(r.grossRR)} before fees \u00b7 ${r2(r.netRR)} after`,
      note: r.feeSource === "account"
        ? `At your ${bps} taker rate on entry and exit. Slippage and funding not included.`
        : `Estimate: an assumed taker fee of ${bps} on entry and exit; your account\u2019s rate isn\u2019t read here. Slippage and funding not included.`,
    },
    warn: r.warn ? `Fees eat ~${Math.round(r.dragPct)}% of your stop distance.` : null,
  };
}
