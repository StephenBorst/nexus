// ── Your trade on Simple's chart (borst 2026-12-23): entry, liquidation, resting orders, and the levels being typed ──────
// Each line is a label and a price that already exists somewhere on the page: the position, an order Orderly holds, or the
// ticket's own boxes. Nothing here is a suggestion or a signal. Ink; liquidation alone is amber (caution).
// Pure, tested (chartLines.test.mjs).

/** @typedef {{ kind: "entry"|"liq"|"order"|"draft", label: string, price: number }} Line */

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
export const MAX_LINES = 8;

/** Your open position on this market: where you got in, and where it is liquidated (Orderly's estimate, when there is one). */
export function positionLines(rows, symbol) {
  /** @type {Line[]} */ const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r?.symbol !== symbol || !num(r.position_qty)) continue;
    if (num(r.average_open_price) > 0) out.push({ kind: "entry", label: "Entry", price: num(r.average_open_price) });
    if (num(r.est_liq_price) > 0) out.push({ kind: "liq", label: "Liq.", price: num(r.est_liq_price) });
  }
  return out;
}

/**
 * What the ticket's boxes say right now. A half-typed number ("16" on the way to "1600") is not a level yet.
 * @param {{ limit?: number|null, tp?: number|null, sl?: number|null, trail?: number|null }} [d] @param {number|null} [mark] @returns {Line[]}
 */
export function draftLines({ limit = null, tp = null, sl = null, trail = null } = {}, mark = null) {
  const m = num(mark);
  return /** @type {Array<[string, any]>} */ ([["Limit", limit], ["TP", tp], ["SL", sl], ["Trail", trail]])
    .filter(([, p]) => m > 0 && num(p) > m / 2 && num(p) < m * 2)
    .map(([label, p]) => /** @type {Line} */ ({ kind: "draft", label, price: Number(p) }));
}

/** One list, the position first. The same level twice (a draft you just placed) is drawn once, as the real one. */
export function mergeLines(...lists) {
  /** @type {Line[]} */ const out = [];
  for (const l of lists.flat()) if (!out.some((o) => o.price === l.price && (o.label === l.label || l.kind === "draft"))) out.push(l);
  return out.slice(0, MAX_LINES);
}
