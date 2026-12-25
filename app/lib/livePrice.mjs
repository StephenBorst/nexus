// One price for every Lab surface (borst 2026-12-04): the market tape, the market table and the coin panel read the same
// live Orderly futures rows (app/hooks/useLivePrices.ts, one request every 5 s), so a coin never shows two prices at once.
// These are the two readings each surface takes from a row. Pure.

// "BTC" or a full symbol: a coin listed only on a venue market is read by its own symbol (PERP_SAMSUNG_USDC_mythos).
const rowOf = (rows, coin) => rows?.[/^PERP_/.test(String(coin || "")) ? coin : `PERP_${String(coin || "").toUpperCase()}_USDC`];

/** A bare coin's live mark ("BTC" → PERP_BTC_USDC's mark_price), or null when the feed hasn't read it. */
export function liveMark(rows, coin) {
  const m = Number(rowOf(rows, coin)?.mark_price);
  return Number.isFinite(m) && m > 0 ? m : null;
}

/** A bare coin's live 24h move in % (Orderly's 24h open → close, the tape's own number), or null. */
export function liveChange24h(rows, coin) {
  const r = rowOf(rows, coin);
  const o = Number(r?.["24h_open"]), c = Number(r?.["24h_close"]);
  if (!(o > 0) || !(c > 0)) return null;
  const p = ((c - o) / o) * 100;
  return Math.abs(p) > 60 ? null : p; // the tape's bad-tick guard
}
