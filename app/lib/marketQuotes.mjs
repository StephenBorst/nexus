// Price + funding for EVERY market Orderly lists (borst 2026-12-23). The coin panel, the Watching list, the market alerts,
// Ask Nexus and the Thesis Read all looked a coin up on the stretched-funding board (/intel/mispriced `markets`), which
// skips any market under $50k of open interest: 47 of 61 coins read "Unread right now" with Orderly's number in hand. The
// board keeps its own floor and ranking; its reply now also carries `quotes`, one small row a coin from the same snapshot.
//
// Annualized from the market's OWN funding period (8, 4 or 1 h, /v1/public/info). A period we couldn't read = no yearly
// figure, never an assumed 8 h. Pure, tested; the worker's reads are workers/nexus-lab-api/marketFunding.mjs.
import { annualize } from "./crossFunding.mjs";
import { coinLabel, hasSpotPair } from "./ticker.mjs";

/** Below this %/yr a move out of the coin's usual range is too small to call stretched (the board's own minEdgePct). */
export const STRETCH_FLOOR_PCT_YR = 12;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Orderly futures rows → one quote a coin. The plain PERP_X_USDC wins; a coin listed only on a venue market
 * (PERP_NATGAS_USDC_mythos) uses it when it's the only one, as Trade links do (ticker.mjs resolvePerpSymbol).
 * @param {any[]} rows
 * @param {Record<string, number>|null} periods  symbol → funding period in hours
 */
export function marketQuotes(rows, periods) {
  const plain = new Map(), venue = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const symbol = String(r?.symbol ?? "");
    const price = num(r?.mark_price);
    if (!/^PERP_/i.test(symbol) || price == null || price <= 0) continue;
    const coin = coinLabel(symbol), open = num(r["24h_open"]), rate = num(r.last_funding_rate);
    const q = {
      coin, symbol, price,
      change24hPct: open != null && open > 0 ? Math.round(((price - open) / open) * 1e4) / 100 : null,
      rate, fundingAnnualPct: annualize(rate, periods?.[symbol]),
    };
    if (hasSpotPair(symbol)) plain.set(coin, q);
    else venue.set(coin, venue.has(coin) ? null : q); // two venue markets on one coin: ambiguous, neither
  }
  return [...plain.values(), ...[...venue].filter(([c, q]) => q && !plain.has(c)).map(([, q]) => q)];
}

/** The coin's quote on the board's reply, or null (not listed, or a copy stored before quotes). */
export function quoteOf(board, coin) {
  return (Array.isArray(board?.quotes) ? board.quotes : []).find((q) => q?.coin === coin) ?? null;
}

/** Stretched = outside the coin's usual range AND large enough to matter. null = the range wasn't read. */
export function quoteStretched(quote, outside) {
  const a = num(quote?.fundingAnnualPct);
  if (a == null) return null;
  if (Math.abs(a) < STRETCH_FLOOR_PCT_YR) return false;
  return typeof outside === "boolean" ? outside : null;
}
