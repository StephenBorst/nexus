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
// The in-order pass, ONE body for both entry points, in ONE loop. It reads rows src[i − offset] for i = from … to: an
// array of rows with t in SECONDS (h4Atr14Frac: offset 0, a null row = not in order), or a recorded tape's dense hour
// view with t in MS (h4Atr14FracAt: offset = the view's first hour, a null slot = an hour with no candle). It checks time
// order as it goes and fills the 4h bars; out of order / a non-finite t = OUT_OF_ORDER, and the caller runs the original
// body instead. Bars go into Float64Arrays reused across calls (the work is synchronous; they grow when needed, never
// shrink), so a call allocates nothing. A Float64Array holds every finite number exactly: the arithmetic is unchanged.
const OUT_OF_ORDER = Symbol("out of order");
let SH = new Float64Array(256), SL = new Float64Array(256), SC = new Float64Array(256);
function inOrderAtr(src, from, to, offset, tape) {
  const span = to - from + 1;
  if (span > SH.length) { const m = 2 ** Math.ceil(Math.log2(span)); SH = new Float64Array(m); SL = new Float64Array(m); SC = new Float64Array(m); }
  const H = SH, L = SL, C = SC;
  let n = 0, count = 0, key = NaN, prevT = -Infinity;
  for (let i = from; i <= to; i++) {
    const c = src[i - offset];
    if (!c) { if (tape) continue; return OUT_OF_ORDER; }
    const t = tape ? Number(c.t) / 1000 : Number(c.t);
    if (!Number.isFinite(t) || t < prevT) return OUT_OF_ORDER;
    prevT = t; count++;
    if (!(Number.isFinite(c.h) && Number.isFinite(c.l) && Number.isFinite(c.c))) continue;
    const b = Math.floor(t / H4_S);
    if (b !== key) { H[n] = c.h; L[n] = c.l; C[n] = c.c; n++; key = b; }
    else { const j = n - 1; H[j] = Math.max(H[j], c.h); L[j] = Math.min(L[j], c.l); C[j] = c.c; }
  }
  if (count < 15 || n < 15) return null;
  let trSum = 0;
  for (let i = n - 14; i < n; i++) {
    trSum += Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1]));
  }
  const atr = trSum / 14;
  const px = C[n - 1];
  return px > 0 && Number.isFinite(atr) ? atr / px : null;
}

export function h4Atr14Frac(hourly) {
  if (!Array.isArray(hourly) || hourly.length < 15) return null;
  const v = inOrderAtr(hourly, 0, hourly.length - 1, 0, false);
  return v === OUT_OF_ORDER ? h4Atr14FracReference(hourly) : v;
}

// A recorded tape's dense hour view: the hour → candle Map as an array indexed by hour − h0, built once per Map and kept
// beside it (a WeakMap: no growth, gone with the Map). A candle map is never changed after it's built (the rule axisbt's
// own ATR cache keys on); a changed size rebuilds the view anyway. A Map whose keys aren't integer hours, or are too
// sparse to index, gets no view: h4Atr14FracAt then builds the window and calls h4Atr14Frac.
const HOUR_VIEWS = new WeakMap();
function hourView(cbh) {
  let v = HOUR_VIEWS.get(cbh);
  if (v && v.size === cbh.size) return v;
  let h0 = Infinity, h1 = -Infinity;
  for (const h of cbh.keys()) {
    if (!Number.isSafeInteger(h)) { h0 = NaN; break; }
    if (h < h0) h0 = h; if (h > h1) h1 = h;
  }
  if (!cbh.size || !Number.isFinite(h0) || h1 - h0 + 1 > 4 * cbh.size + 1024) v = { size: cbh.size, dense: null, h0: 0 };
  else {
    const dense = new Array(h1 - h0 + 1).fill(null);
    for (const [h, c] of cbh) dense[h - h0] = c;
    v = { size: cbh.size, dense, h0 };
  }
  HOUR_VIEWS.set(cbh, v);
  return v;
}

// The ruler at one hour of a recorded tape (2026-12-19): `cbh` = hour bucket → candle with t in MS (candle:hist, as
// candleMap builds it). DEFINED as h4Atr14Frac over the window h4WindowAt builds: hours hour − lookbackH … hour, walked
// upward, each row { t: t ÷ 1000, h, l, c }. In time order (always, for candleMap's hour keys) the in-order pass reads
// the dense hour view directly and builds no window; anything else builds it. The ONE window for the grader (axisbt
// atrPctH4At) and the reads that rank the ruler (level_reclaim_tight, liquidation_flush_absorb); it replaced
// explorerReads' private copy, h4AtrAtHour. atr.test.mjs pins it to the built window with Object.is.
export function h4Atr14FracAt(cbh, hour, lookbackH = 80) {
  const { dense, h0 } = hourView(cbh);
  if (dense) {
    const from = Math.max(hour - lookbackH, h0), to = Math.min(hour, h0 + dense.length - 1);
    const v = from > to ? null : inOrderAtr(dense, from, to, h0, true);
    if (v !== OUT_OF_ORDER) return v;
  }
  return h4Atr14Frac(h4WindowAt(cbh, hour, lookbackH));
}
// The window h4Atr14FracAt is defined by (and builds for input out of time order).
export function h4WindowAt(cbh, hour, lookbackH = 80) {
  const hourly = [];
  for (let h = hour - lookbackH; h <= hour; h++) {
    const c = cbh.get(h);
    if (c) hourly.push({ t: Number(c.t) / 1000, h: c.h, l: c.l, c: c.c });
  }
  return hourly;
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
