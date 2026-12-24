// When an OKX open-interest row was known (borst 2026-12-24).
//
// The recorder (workers/nexus-lab-api/okxOi.mjs) stores OKX's own `t` = the bar's OPEN, while its value is final only when
// the bar closes. Joined to prices on `t`, a rule would see one hour into the future and backtest far better than it trades.
// So nothing joins on `t`. Two ways to read a row, both on the close:
//   • a registered read's hour map: `okxOiByHour` (explorerReads.mjs, frozen with the reads that use it)
//   • everything else: the two below. okxOiTime.test.mjs pins all three equal and fails on a new file that uses neither.
// Pure.

export const OKX_OI_BAR_MS = 3_600_000;

/** @param {{ t: number }} row  @returns {number} the moment this row's value was final (its bar's close) */
export const okxOiKnownAt = (row) => row.t + OKX_OI_BAR_MS;

/**
 * The newest OKX reading a strategy could have had at `at`. `late` rows are left out: the recorder got them hours after
 * their bar closed, so nobody had them in time.
 * @param {Array<{ t: number, coin: number, usd: number, late?: boolean }>|null|undefined} rows any order
 * @param {number} at ms
 * @returns {{ t: number, coin: number, usd: number, knownAt: number }|null} check `knownAt` for its age
 */
export function okxOiAsOf(rows, at) {
  let best = null;
  for (const r of rows || []) {
    if (!r || r.late || !Number.isFinite(r.t) || !(r.coin > 0) || okxOiKnownAt(r) > at) continue;
    if (!best || r.t > best.t) best = r;
  }
  return best ? { t: best.t, coin: best.coin, usd: best.usd, knownAt: okxOiKnownAt(best) } : null;
}
