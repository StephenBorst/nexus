// One place for the public 24h change math, shared by MarketStatStrip and the perp header.
// The perp header (SymbolInfoBar in @orderly.network/markets-core) reads `change` and `24h_change` off
// useTickerStream. With no websocket ticker (disconnected) that hook returns the raw public futures row,
// which carries 24h_open / 24h_close / mark_price but neither of those two fields, so the header showed "--".
// The yarn patch on @orderly.network/hooks (.yarn/patches/@orderly.network-hooks-npm-3.5.0-f4f4525a4e.patch) calls the function installed below
// in exactly that case. Public data only: no account, no wallet, no hardcoded rates.

export const PUBLIC_TICKER_24H_GLOBAL = "__NX_PUBLIC_TICKER_24H";

const num = (v) => {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// open and last in, { abs, fraction } out (fraction 0.01 = +1%). null when either is missing or open <= 0.
export function change24h(open, last) {
  const o = num(open);
  const l = num(last);
  if (o === null || l === null || o <= 0) return null;
  return { abs: l - o, fraction: (l - o) / o };
}

// Same, as a percent number (1.5 = +1.5%), or null.
export function pct24h(open, last) {
  const c = change24h(open, last);
  return c ? c.fraction * 100 : null;
}

// A public futures row in, the same row with change / 24h_change filled in out. Never mutates. A row that
// already has a change, or has no usable open and close/mark, comes back unchanged (the header then shows
// its own placeholder, which is correct when the data is not there).
export function withPublicChange24h(info) {
  if (!info || typeof info !== "object") return info;
  if (num(info.change) !== null) return info;
  const c = change24h(info["24h_open"], num(info["24h_close"]) ?? info.mark_price);
  if (!c) return info;
  return { ...info, change: c.fraction, "24h_change": c.abs };
}

// Registers the function the hooks patch reads. Called once at boot (app/main.tsx).
export function installPublicTicker24h(target = globalThis) {
  target[PUBLIC_TICKER_24H_GLOBAL] = withPublicChange24h;
}
