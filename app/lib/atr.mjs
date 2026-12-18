// ── The ONE H4 ATR ─────────────────────────────────────────────────────────────
// A single canonical "H4 (4-hour) ATR-14 as a fraction of the last close", shared by BOTH
// the Lab's live stop (h4AtrPct, off Orderly tv/history) and the research harness's grade
// (atrPctH4At, off candle:hist) so the stop a fade is BUILT on and the R it is GRADED in are
// literally one number — not two ATRs that drift. No period knob: H4 ATR-14 is a fixed ruler.
//
// Method (matches what the Lab BUILD IT shows): bucket hourly candles into 4-hour bars (merge
// OHLC), then a 14-period ATR over the last 15 bars (14 true ranges). TR = max(range,
// |h−prevClose|, |l−prevClose|). Needs ≥15 H4 bars (~60h of hourly candles) → else null.
//
// Input: an array of hourly candles [{ t, h, l, c }] with t in SECONDS (callers normalize —
// tv/history is already seconds; candle:hist stores ms, so divide by 1000). Pure + fail-soft.
//
// Speed (2026-12-18, the scoreboard's next hotspot after #778): every caller hands in candles already in time order
// (axisbt atrPctH4At walks the hours upward; tv/history and candle:hist are ascending). For that input the copy, the
// sort, the Map and the key sort do nothing, so one in-order pass fills the 4h bars straight into arrays: the same
// Math.max / Math.min / last close per bucket, the same buckets in the same order, the same 14 true ranges summed in
// the same order. Anything else (out of order, a missing or non-finite t, a null row) goes through the original body,
// kept below word for word as h4Atr14FracReference. Bit-identical: atr.test.mjs runs both on seeded tapes.
const H4_S = 4 * 3600;
export function h4Atr14Frac(hourly) {
  if (!Array.isArray(hourly) || hourly.length < 15) return null;
  // in order? (non-decreasing finite t, no null rows: the stable sort would leave such input as it is)
  let prevT = -Infinity;
  for (let i = 0; i < hourly.length; i++) {
    const c = hourly[i];
    if (!c) return h4Atr14FracReference(hourly);
    const t = Number(c.t);
    if (!Number.isFinite(t) || t < prevT) return h4Atr14FracReference(hourly);
    prevT = t;
  }
  const H = [], L = [], C = [];
  let n = 0, key = NaN;
  for (let i = 0; i < hourly.length; i++) {
    const c = hourly[i];
    if (!(Number.isFinite(c.h) && Number.isFinite(c.l) && Number.isFinite(c.c))) continue;
    const b = Math.floor(Number(c.t) / H4_S);
    if (b !== key) { H[n] = c.h; L[n] = c.l; C[n] = c.c; n++; key = b; }
    else { const j = n - 1; H[j] = Math.max(H[j], c.h); L[j] = Math.min(L[j], c.l); C[j] = c.c; }
  }
  if (n < 15) return null;
  let trSum = 0;
  for (let i = n - 14; i < n; i++) {
    trSum += Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1]));
  }
  const atr = trSum / 14;
  const px = C[n - 1];
  return px > 0 && Number.isFinite(atr) ? atr / px : null;
}

// The original body, unchanged: the reference the fast path is tested against, and the path for any input that isn't
// in time order.
export function h4Atr14FracReference(hourly) {
  if (!Array.isArray(hourly) || hourly.length < 15) return null;
  const sorted = [...hourly].sort((a, b) => Number(a.t) - Number(b.t));
  const buckets = new Map();
  for (const c of sorted) {
    if (!c || ![c.h, c.l, c.c].every(Number.isFinite)) continue;
    const b = Math.floor(Number(c.t) / (4 * 3600)); // 4h bucket, t in seconds
    const cur = buckets.get(b);
    if (!cur) buckets.set(b, { h: c.h, l: c.l, c: c.c });
    else { cur.h = Math.max(cur.h, c.h); cur.l = Math.min(cur.l, c.l); cur.c = c.c; } // sorted → last close wins
  }
  const bars = [...buckets.keys()].sort((a, b) => a - b).map((k) => buckets.get(k));
  if (bars.length < 15) return null;
  const seg = bars.slice(-15); // 15 bars → 14 true ranges
  let trSum = 0;
  for (let i = 1; i < seg.length; i++) {
    trSum += Math.max(seg[i].h - seg[i].l, Math.abs(seg[i].h - seg[i - 1].c), Math.abs(seg[i].l - seg[i - 1].c));
  }
  const atr = trSum / 14;
  const px = bars[bars.length - 1].c;
  return px > 0 && Number.isFinite(atr) ? atr / px : null;
}
