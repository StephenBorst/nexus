// The Bracket Ticket's liquidation estimate (borst 2026-12-23). Orderly's own formula for an OPEN cross position
// (`positions.liqPrice` in @orderly.network/perp: the number its positions table shows once a trade is on), run on the
// account as it would stand right after this order fills at the mark: the collateral less the taker fee, the new
// position, and every other cross position's maintenance margin.
//
// Why not the SDK's order form (`useOrderEntry().estLiqPrice`), which this replaced:
//   • it prices a market order from the best ask / bid it hears on a page-wide "orderbook:update" event that names no
//     market. Nothing on /lab emits one, so there it never gave an estimate and the confirm step's block never fired; on
//     /perp the ticket heard the PAGE's coin, so a ticket on another coin was checked against that coin's book;
//   • its formula carries a short's size as a negative number, so the new position's margin and the fee are ADDED to the
//     collateral: a short's liquidation read further away than it is (by about twice the maintenance margin rate).
// So nothing here reads an order book, a page or an event: every input is asked for by the ticket's own market.
//
// Three answers, never confused: a price · "none" (the account covers the position all the way) · "unread" (an input is
// missing, named). Unread is not "none": the confirm step stays off for it (bracketExec.confirmLines).

import { positions as orderly } from "@orderly.network/perp";
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

const unread = (missing) => ({ state: "unread", price: null, missing });

/** This market's margin factor for the account: the account's own table, else the market's public one; null = unread. */
export function imrFactorOf(accountInfo, rules, symbol) {
  const own = num(accountInfo?.imr_factor?.[symbol]);
  if (own != null && own >= 0) return own;
  const pub = num(rules?.imr_factor);
  return pub != null && pub >= 0 ? pub : null;
}

/**
 * @param {{ symbol?: string, plan?: { symbol?: string, side?: string|null, qty?: number }|null, mark?: number|null,
 *   rules?: { base_imr?: number|null, base_mmr?: number|null, imr_factor?: number|null }|null, accountInfo?: object|null,
 *   totalCollateral?: number|null, rows?: object[]|null, takerFeeBps?: number|null }} o
 *   `symbol` = the ticket's market; a plan for another market is unread, never estimated on this one's numbers.
 *   `rows` = the account's open positions (null = unread). Isolated ones carry their own margin and don't count.
 * @returns {{ state: "price", price: number, missing: string[] } | { state: "none"|"unread", price: null, missing: string[] }}
 */
export function bracketLiqEst({ symbol, plan, mark, rules, accountInfo, totalCollateral, rows, takerFeeBps } = {}) {
  const side = plan?.side, size = num(plan?.qty);
  if ((side !== "LONG" && side !== "SHORT") || !(size > 0) || !symbol || plan.symbol !== symbol) return unread(["the order"]);
  const m = num(mark), imr = num(rules?.base_imr), mmr = num(rules?.base_mmr), factor = imrFactorOf(accountInfo, rules, symbol);
  const collateral = num(totalCollateral);
  const cross = Array.isArray(rows) ? rows.filter((p) => p && p.margin_mode !== "ISOLATED" && num(p.position_qty)) : null;
  const others = cross?.filter((p) => p.symbol !== symbol) ?? [];
  const missing = [];
  if (!(m > 0)) missing.push("the live price");
  if (!(imr > 0) || !(mmr > 0) || factor == null) missing.push("this market’s margin rules");
  if (!(collateral > 0)) missing.push("your collateral");
  if (!cross || others.some((p) => !(num(p.mark_price) > 0) || !(num(p.mmr) > 0))) missing.push("your open positions");
  if (missing.length) return unread(missing);

  const held = cross.filter((p) => p.symbol === symbol).reduce((a, p) => a + num(p.position_qty), 0);
  const qty = held + (side === "LONG" ? size : -size);
  if (qty === 0) return { state: "none", price: null, missing: [] };
  const bps = num(takerFeeBps);
  const after = collateral - (size * m * (bps != null && bps >= 0 ? bps : ASSUMED_TAKER_BPS)) / 10_000;
  if (!(after > 0)) return { state: "price", price: m, missing: [] }; // the fee alone empties the account: liquidated at once
  const MMR = orderly.MMR({ baseMMR: mmr, baseIMR: imr, IMRFactor: factor, positionNotional: qty * m, IMR_factor_power: 4 / 5 });
  const price = orderly.liqPrice({
    symbol, markPrice: m, totalCollateral: after, positionQty: qty, positions: others,
    MMR, baseMMR: mmr, baseIMR: imr, IMRFactor: factor, costPosition: qty * m,
  });
  if (!Number.isFinite(price)) return unread(["the estimate"]);
  return price > 0 ? { state: "price", price, missing: [] } : { state: "none", price: null, missing: [] };
}
