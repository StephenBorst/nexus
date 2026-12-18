// forecast:hist:{COIN} — the hourly recorder lens read B needs (docs/research/lens-reads-prereg.md B,
// forecast_divergence). RECORDING ONLY: nothing grades, trades or shows these rows. B can be registered only once
// this series has 14 days and a count-only power check, on its own signed page.
//
// Each hour, from the same board /intel/forecasts serves (read through the worker's own handler, so one Polymarket
// read serves both), one row per price-target market on a coin: the inputs B's rule reads (YES %, the strike, the
// strike's direction, its distance from the mark, the funding lean), plus the market id and volume so a later rule
// can pick "the liquid one" without guessing. A market with no strike (not a price target) is not recorded.
//
// v2 rows (2026-12-18, borst: "recorder fix now"): B's rule is now the board's crowd-vs-history rule
// (app/lib/forecastOdds.mjs, 2026-11-23), not the old fold, and that rule can't be rebuilt from v1 rows: they carry no
// question (touch vs close) and the 365-day base rate reads Orderly daily bars our recorded candles don't reach. So each
// row also keeps what the board itself computed at that hour: `kind`, `historyPct` (+ its windows / days), `gapPts`,
// `lean` (crowd vs history, set only past GAP_PTS) and `divergent`. Forward only: v1 rows stay as they were (no `v`).
// A market with a lean is always kept, beside the deepest FORECAST_HIST_PER_COIN (the deep ones are mostly far strikes).

import { marketCoin } from "../../app/lib/marketRead.mjs";

export const FORECAST_HIST_PREFIX = "forecast:hist:";
export const FORECAST_HIST_MAX_ROWS = 15000; // ≈ 90 days at 7 rows a coin an hour (6000 held ~41 days of BTC)
export const FORECAST_HIST_ROW_V = 2;
export const FORECAST_HIST_PER_COIN = 6; // deepest markets per coin per hour
const HOURLY_GUARD_MS = 55 * 60 * 1000;

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Board → { COIN: rows[] } for one hour. Pure. */
export function forecastHistRows(board, t) {
  const byCoin = {};
  for (const m of board?.markets ?? []) {
    const coin = marketCoin(m?.coin);
    const target = num(m?.target), yesPct = num(m?.forecastProbPct), distancePct = num(m?.distancePct);
    if (!coin || target == null || yesPct == null || distancePct == null) continue;
    if (m.targetDirection !== "UP" && m.targetDirection !== "DOWN") continue;
    (byCoin[coin] ??= []).push({
      t,
      id: m.id != null ? String(m.id) : null,
      yesPct,
      target,
      direction: m.targetDirection,
      distancePct,
      fundingLean: m.fundingLean === "UP" || m.fundingLean === "DOWN" ? m.fundingLean : null,
      volumeUsd: num(m.volumeUsd) ?? 0,
      endDate: typeof m.endDate === "string" ? m.endDate : null,
      v: FORECAST_HIST_ROW_V,
      kind: m.history?.kind === "touch" || m.history?.kind === "close" ? m.history.kind : null,
      historyPct: num(m.history?.pct),
      historyWindows: num(m.history?.windows),
      historyDays: num(m.history?.days),
      gapPts: num(m.crowdGapPts),
      lean: m.forecastLean === "UP" || m.forecastLean === "DOWN" ? m.forecastLean : null,
      divergent: m.divergence === true,
    });
  }
  for (const c of Object.keys(byCoin)) {
    const deep = byCoin[c].sort((a, b) => b.volumeUsd - a.volumeUsd);
    const keep = new Set(deep.slice(0, FORECAST_HIST_PER_COIN));
    byCoin[c] = deep.filter((r) => keep.has(r) || r.lean); // a leaning market is what B reads: never cut for depth
  }
  return byCoin;
}

/** Append one hour's rows to a coin's series: skipped if the last row is < 55 min old; capped. Pure. */
export function appendForecastHist(hist, rows, now) {
  const h = Array.isArray(hist) ? hist : [];
  const last = h[h.length - 1];
  if (!rows.length || (last && now - last.t < HOURLY_GUARD_MS)) return null;
  const out = h.concat(rows);
  if (out.length > FORECAST_HIST_MAX_ROWS) out.splice(0, out.length - FORECAST_HIST_MAX_ROWS);
  return out;
}

/**
 * The hourly job. `readBoard()` returns /intel/forecasts' JSON (or null). Writes only forecast:hist:{COIN}.
 * @returns {Promise<{coins: number, rows: number}>}
 */
export async function snapshotForecasts(kv, readBoard, now = Date.now()) {
  const board = await readBoard();
  if (!board || !Array.isArray(board.markets)) return { coins: 0, rows: 0 };
  const t = num(board.asOfMs) ?? now; // the board's own read time
  const byCoin = forecastHistRows(board, t);
  let coins = 0, rows = 0;
  for (const [coin, r] of Object.entries(byCoin)) {
    try {
      const key = FORECAST_HIST_PREFIX + coin;
      const raw = await kv.get(key);
      const next = appendForecastHist(raw ? JSON.parse(raw) : [], r, now);
      if (!next) continue;
      await kv.put(key, JSON.stringify(next));
      coins++; rows += r.length;
    } catch { /* per-coin best-effort */ }
  }
  return { coins, rows };
}
