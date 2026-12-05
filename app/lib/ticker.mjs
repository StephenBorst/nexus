// ── One ticker label for every screen (borst 2026-12-05) ─────────────────────────────────────────────────────────────
// Orderly lists some markets with an extra segment after the quote: PERP_NATGAS_USDC_mythos, PERP_BVIV_USDC_mythos. The
// server's `coin` field keeps it ("NATGAS_USDC_MYTHOS") because that string is also the market's KEY (the drawer, the
// table, /intel/market/:coin). A label strips it: "NATGAS". The Crowd fee and Crowd vs smart money boards printed the raw
// key while Market snapshot printed the clean name. DISPLAY ONLY: never use a label to look a market up (a Mythos market
// is a different market from a plain one); keep the key, or the full `symbol`, for that. Pure; tested (ticker.test.mjs).

const FULL = /^(?:PERP_)?([A-Za-z0-9]+)_USDC(?:_[A-Za-z0-9]+)?$/i;

/** "PERP_NATGAS_USDC_mythos" | "NATGAS_USDC_MYTHOS" | "PERP_ETH_USDC" | "ETH" → "NATGAS" | "NATGAS" | "ETH" | "ETH". */
export function coinLabel(s) {
  const t = String(s ?? "").trim();
  if (!t) return "";
  const m = FULL.exec(t);
  if (m) return m[1].toUpperCase();
  return t.replace(/^PERP_/i, "").toUpperCase();
}

/** The Orderly symbol to READ a market by: its own full `symbol` when the row carries one, else built from a plain coin. */
export function perpSymbolOf(row) {
  const sym = String(row?.symbol ?? "");
  if (/^PERP_/i.test(sym)) return sym;
  const coin = String(row?.coin ?? row ?? "").toUpperCase();
  return /^PERP_/.test(coin) ? coin : `PERP_${coin}_USDC`;
}

/**
 * The Orderly symbol a Trade link opens (borst 2026-12-05: NATGAS's Trade button and the palette's "Trade NATGAS" opened
 * the dead /perp/PERP_NATGAS_USDC; the market is PERP_NATGAS_USDC_mythos). `symbols` = the listed symbols (the live
 * futures feed's keys). The plain PERP_<COIN>_USDC wins when listed; else the ONE listed market whose label is the coin;
 * else the plain form (nothing better known). A full symbol passes through.
 */
export function resolvePerpSymbol(coin, symbols = []) {
  const c = String(coin ?? "").trim();
  if (/^PERP_/i.test(c)) return c;
  const list = Array.from(symbols || []).map(String);
  const want = coinLabel(c);
  const plain = `PERP_${want}_USDC`;
  const exact = list.find((s) => s.toUpperCase() === `PERP_${c.toUpperCase()}`) || list.find((s) => s.toUpperCase() === plain);
  if (exact) return exact;
  const same = list.filter((s) => coinLabel(s) === want);
  return same.length === 1 ? same[0] : plain;
}

/** A market Spot can route (a plain PERP_<BASE>_USDC; a venue-suffixed market like _mythos has no spot pair). */
export const hasSpotPair = (symbol) => /^PERP_[A-Za-z0-9]+_USDC$/.test(String(symbol ?? ""));
