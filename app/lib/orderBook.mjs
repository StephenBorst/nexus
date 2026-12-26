// Reading one order book and walking it (its own file since 2026-12-26). Two users: the slippage column beside the paper record, and the
// check before a live agent's order (nexus-agent-exec/entryQuality.mjs), which never sees that column's stored books or numbers. Pure.

/** Kept per side. Our largest trade at $100 risked was $7,117 (2026-12-25), so a fill past this met a really thin book. */
export const KEEP_USD = 25_000;

/** One reply of Orderly's order book → { b, a }, best price first, KEEP_USD a side. Null: not a book, crossed, or a side with nobody on it. */
export function compactBook(data, keepUsd = KEEP_USD) {
  if (!Array.isArray(data?.bids) || !Array.isArray(data?.asks)) return null;
  const take = (levels, dir) => {
    const good = levels.map((l) => [Number(l?.[0]), Number(l?.[1])]).filter(([p, q]) => p > 0 && q > 0 && p * q < Infinity).sort((x, y) => dir * (x[0] - y[0]));
    const out = [];
    for (let usd = 0, i = 0; i < good.length && usd < keepUsd; i++) { out.push(good[i]); usd += good[i][0] * good[i][1]; }
    return out;
  };
  const b = take(data.bids, -1), a = take(data.asks, 1);
  return b.length && a.length && a[0][0] >= b[0][0] ? { b, a } : null;
}

/** A market order of `usd` against the book → { bps, thin }. thin = the book ran out: the rest is priced at its last level, so bps is a minimum. */
export function crossBps(book, buy, usd) {
  const levels = buy ? book?.a : book?.b;
  if (!levels?.length || !(usd > 0)) return null;
  const mid = (book.a[0][0] + book.b[0][0]) / 2, want = usd / mid;
  let left = want, paid = 0;
  for (const [p, q] of levels) { const x = Math.min(left, q); paid += x * p; left -= x; if (left <= 0) break; }
  const thin = left > want * 1e-9;
  if (thin) paid += left * levels.at(-1)[0];
  return { bps: Math.round(Math.abs(paid / want / mid - 1) * 1e6) / 100, thin };
}
