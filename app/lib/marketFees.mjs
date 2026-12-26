// Which of the account's fee rates a market is charged at (borst 2026-12-26). Orderly keeps two sets on the account
// (GET /v1/client/info), both in bps, and a builder can set them apart: `futures_*` for crypto perps, `rwa_*` for stocks,
// indexes, metals and energy. This is the ONE place we pick between them.
//
// A market is RWA when Orderly's own list has it: GET /v1/public/rwa/info, which the SDK keeps fresh in
// `useRwaSymbolsInfoStore()`. That is the check Orderly's order form makes (ui-order-entry `FeesWidget`, test-pinned).
// Never a list of ours: PERP_XAU_USDC is on it, the gold tokens PAXG and XAUT are not.

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * The rates in bps for one market; null = unread, never a 0 fee.
 *   • on the list: the RWA rate, or the crypto rate when the account carries no RWA one;
 *   • not on it: the crypto rate;
 *   • the list isn't read yet: the higher of the two, so until we know, no fee is understated and no breakeven falls short.
 * @param {{ futures_taker_fee_rate?: unknown, futures_maker_fee_rate?: unknown, rwa_taker_fee_rate?: unknown, rwa_maker_fee_rate?: unknown } | null | undefined} info
 * @param {string | null | undefined} symbol the market's full name, suffix included
 * @param {Record<string, unknown> | null | undefined} rwaMarkets Orderly's list keyed by symbol
 * @returns {{ taker: number | null, maker: number | null }}
 */
export function marketFees(info, symbol, rwaMarkets) {
  const listed = rwaMarkets ? rwaMarkets[symbol] !== undefined : null; // null = the list isn't read
  const pick = (crypto, own) => {
    const c = num(crypto), r = num(own);
    if (listed === false || r == null) return c;
    return listed || c == null ? r : Math.max(c, r);
  };
  return { taker: pick(info?.futures_taker_fee_rate, info?.rwa_taker_fee_rate), maker: pick(info?.futures_maker_fee_rate, info?.rwa_maker_fee_rate) };
}
