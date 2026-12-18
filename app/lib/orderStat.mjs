// The k-th smallest of a list of finite numbers, without sorting the whole list (2026-12-18, scoreboard CPU). Returns the
// SAME value `[...xs].sort((a, b) => a - b)[k]` returns: the k-th order statistic is one number whatever the order the
// others end up in. Only the sign of a zero can differ (-0 vs 0), and every caller only compares the result. Pinned
// equal to the full sort by orderStat.test.mjs. Callers pass finite numbers only (a NaN has no place in a sort by a − b).

/**
 * k-th smallest (0-based) of buf[0..n). Reorders buf in place (pass a scratch copy).
 * Hoare partition around a median-of-three pivot; past 64 rounds it sorts the rest instead, so it never goes quadratic.
 * @param {Float64Array|number[]} buf
 * @param {number} n
 * @param {number} k
 */
export function kthSmallest(buf, n, k) {
  let lo = 0, hi = n - 1, rounds = 0;
  while (hi > lo) {
    if (++rounds > 64) {
      const rest = Array.prototype.slice.call(buf, lo, hi + 1).sort((a, b) => a - b);
      return rest[k - lo];
    }
    const mid = (lo + hi) >> 1;
    let a = buf[lo], b = buf[mid], c = buf[hi];
    const pivot = a < b ? (b < c ? b : a < c ? c : a) : (a < c ? a : b < c ? c : b);
    let i = lo, j = hi;
    while (i <= j) {
      while (buf[i] < pivot) i++;
      while (buf[j] > pivot) j--;
      if (i <= j) { const t = buf[i]; buf[i] = buf[j]; buf[j] = t; i++; j--; }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return buf[k];
  }
  return buf[k];
}

/** The q-th quantile with a floor index (explorerReads' `quantile`): `sorted[min(n−1, max(0, floor(q·(n−1))))]`. */
export function quantileFloor(xs, q) {
  const n = xs.length;
  if (!n) return null;
  const buf = Float64Array.from(xs);
  return kthSmallest(buf, n, Math.min(n - 1, Math.max(0, Math.floor(q * (n - 1)))));
}
