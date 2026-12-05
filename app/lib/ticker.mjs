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
