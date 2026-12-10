// ── Shadow Chop Filter ─────────────────────────────────────────────────────────
// Evaluates the shadow chop filter on entry and 1h bars without affecting execution.
// HARD CONSTRAINT: live execution and house runs stay 100% untouched.

export const DEFAULT_CHOP_CONFIG = Object.freeze({
  enabled: false,
  shadow: true,
  minAtrPct: 25,
  minEr: 0.25,
  erPeriod: 10,
});

/**
 * Kaufman Efficiency Ratio over N steps.
 * @param {number[]} closes - Chronological close prices (closes[0] oldest, closes[n-1] newest).
 * @returns {number} ER between 0 and 1.
 */
export function efficiencyRatio(closes) {
  if (!Array.isArray(closes) || closes.length < 2) return 0;
  const n = closes.length;
  const change = Math.abs(closes[n - 1] - closes[0]);
  let path = 0;
  for (let i = 1; i < n; i++) {
    path += Math.abs(closes[i] - closes[i - 1]);
  }
  return path === 0 ? 0 : change / path;
}

/**
 * Calculate Wilder ATR(14) for a series of closed bars in chronological order.
 * True range: max(H - L, |H - prevC|, |L - prevC|)
 * @param {Array<{h?:number, l?:number, c?:number, high?:number, low?:number, close?:number}>} bars
 * @returns {Array<number|null>} Array of ATR values aligned with bars (null where insufficient history).
 */
export function computeAtr14Series(bars) {
  const period = 14;
  if (!Array.isArray(bars) || bars.length < period + 1) {
    return new Array(bars ? bars.length : 0).fill(null);
  }
  const atrs = new Array(bars.length).fill(null);
  const trs = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const h = Number(bars[i]?.h ?? bars[i]?.high ?? bars[i]?.c ?? bars[i]?.close);
    const l = Number(bars[i]?.l ?? bars[i]?.low ?? bars[i]?.c ?? bars[i]?.close);
    const prevC = Number(bars[i - 1]?.c ?? bars[i - 1]?.close);
    trs[i] = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
  }
  let sumTr = 0;
  for (let i = 1; i <= period; i++) {
    sumTr += trs[i];
  }
  let atr = sumTr / period;
  atrs[period] = atr;
  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    atrs[i] = atr;
  }
  return atrs;
}

/**
 * Percentile rank of value x among history array, 0 to 100.
 * Matches empirical CDF: count(v <= x) / total * 100.
 */
export function percentileRank(arr, x) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  let count = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] <= x) count++;
  }
  return (count / arr.length) * 100;
}

/**
 * Evaluates the shadow chop filter.
 * 
 * @param {Array<{h?:number, l?:number, c?:number, high?:number, low?:number, close?:number}>} barsEntry - Entry timeframe closed bars in chronological order (excludes forming candle).
 * @param {Array<{h?:number, l?:number, c?:number, high?:number, low?:number, close?:number}>} bars1h - 1h candles where index 0 is live forming bar and indices 1..10 are last 10 completed candles.
 * @param {object} [config] - Optional configuration overrides.
 * @returns {{ wouldSkip: boolean, skipReason: 'low_er'|'low_atr'|null, erEntry: number, er1h: number, atrPct: number|null }}
 */
export function evaluateShadowChop(barsEntry, bars1h, config = {}) {
  const cfg = { ...DEFAULT_CHOP_CONFIG, ...config };
  const erPeriod = cfg.erPeriod || 10;
  const minEr = cfg.minEr ?? 0.25;
  const minAtrPct = cfg.minAtrPct ?? 25;

  // 1. Entry-timeframe ER(10) (last 10 closed bars, chronological)
  let erEntry = 0;
  if (Array.isArray(barsEntry) && barsEntry.length >= erPeriod) {
    const recentCloses = barsEntry.slice(-erPeriod).map((b) => Number(b?.c ?? b?.close ?? b));
    erEntry = efficiencyRatio(recentCloses);
  }

  // 2. Higher-timeframe ER(10) (1h, last 10 completed 1h candles starting at index 1)
  let er1h = 0;
  if (Array.isArray(bars1h) && bars1h.length >= erPeriod + 1) {
    const c1 = Number(bars1h[1]?.c ?? bars1h[1]?.close ?? bars1h[1]);
    const c10 = Number(bars1h[erPeriod]?.c ?? bars1h[erPeriod]?.close ?? bars1h[erPeriod]);
    const change = Math.abs(c1 - c10);
    let path = 0;
    for (let i = 1; i < erPeriod; i++) {
      const a = Number(bars1h[i]?.c ?? bars1h[i]?.close ?? bars1h[i]);
      const b = Number(bars1h[i + 1]?.c ?? bars1h[i + 1]?.close ?? bars1h[i + 1]);
      path += Math.abs(a - b);
    }
    er1h = path === 0 ? 0 : change / path;
  } else if (Array.isArray(bars1h) && bars1h.length >= erPeriod) {
    const recentCloses = bars1h.slice(-erPeriod).map((b) => Number(b?.c ?? b?.close ?? b));
    er1h = efficiencyRatio(recentCloses);
  }

  // 3. Entry-timeframe ATR(14) percentile:
  // Requires at least 114 closed bars (100 rolling window + 14 ATR warm-up).
  let atrPct = null;
  if (Array.isArray(barsEntry) && barsEntry.length >= 114) {
    const atrs = computeAtr14Series(barsEntry);
    const n = barsEntry.length;
    const currentAtr = atrs[n - 1];
    const currentClose = Number(barsEntry[n - 1]?.c ?? barsEntry[n - 1]?.close ?? barsEntry[n - 1]);
    if (currentAtr != null && currentClose > 0) {
      const currentNormAtr = currentAtr / currentClose;
      const histNormAtr = [];
      for (let i = n - 100; i < n; i++) {
        const a = atrs[i];
        const c = Number(barsEntry[i]?.c ?? barsEntry[i]?.close ?? barsEntry[i]);
        if (a != null && c > 0) {
          histNormAtr.push(a / c);
        }
      }
      if (histNormAtr.length === 100) {
        atrPct = percentileRank(histNormAtr, currentNormAtr);
      }
    }
  }

  // 4. Gate evaluation & shadow payload
  const isLowEr = erEntry < minEr;
  const isLowAtr = atrPct !== null && atrPct < minAtrPct;
  const wouldSkip = isLowEr || isLowAtr;
  const skipReason = isLowEr ? "low_er" : (isLowAtr ? "low_atr" : null);

  return {
    wouldSkip,
    skipReason,
    erEntry,
    er1h,
    atrPct,
  };
}
