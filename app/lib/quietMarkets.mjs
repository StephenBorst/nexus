// Markets with no trade in 24 hours (borst 2026-12-31). Orderly's ticker sends open 0 and close 0 for them (16 of 137 that day),
// and its SDK printed the zero as the price: "$0.00" in /markets and on Trade, over a change worked out as 0 ÷ 0. The market is
// alive and has a mark, so the row shows the mark, and no change (nothing traded, so there is none to show).
// The yarn patch on @orderly.network/hooks calls `withMark` wherever it hands a ticker row out; the one on markets-core calls
// `traded` so a market nobody has traded today stays out of the New listings card. Both read the global installed at boot.

export const QUIET_MARKETS_GLOBAL = "__NX_QUIET_MARKETS";

const pos = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };

/** A row with a last price comes back as it is; one without shows its mark, and NaN for the change: the SDK prints that as "--" and
 *  sorts it last (null would print "0.00%"). Never mutates. */
export function withMark(row) {
  if (!row || pos(row["24h_close"])) return row;
  const mark = pos(row.mark_price) ?? pos(row.index_price);
  return mark ? { ...row, "24h_close": mark, change: NaN, "24h_change": NaN } : row;
}

/** Did anything trade in the last 24 hours? */
export const traded = (row) => pos(row?.["24h_amount"]) != null;

export function installQuietMarkets(target = globalThis) {
  target[QUIET_MARKETS_GLOBAL] = { withMark, traded };
}
