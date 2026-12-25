// ── nexus-carry-engine · LIVE DATA ADAPTER (pure) ─────────────────────────────
// Turns Orderly's public futures rows into the { funding, mark } snapshot the paper
// stepper (and later the live executor) consume. Pure so it's unit-tested; the actual
// fetch lives in index.js. Filters to the tagged universe.
//
// Orderly quotes each market's rate for that market's OWN period (8h, 4h, 2h, 1h: any, the math has no list). This is the ONE place it becomes the
// same money per 8 hours, so ranking, funding and the live executor all compare like with like. Until 2026-12-24 every
// rate was read as 8h: a 4h market ranked, and was paid, at half of what it really pays.
import { SECTORS, sectorMap, bareTicker } from "./carryBasket.mjs";
import { eightHourRate, periodsFromInfo } from "../../app/lib/funding.mjs";

// snapshotFromFutures(rows, periods) — rows = data.rows from GET /v1/public/futures; periods = { symbol: hours }
//   funding = last realized rate (est_funding_rate fallback) per 8 HOURS; mark = mark_price.
//   A market whose period isn't known has no funding here (it can't be ranked), never an assumed 8h. It keeps its mark,
//   so a leg already held in it is still priced.
export function snapshotFromFutures(rows, periods, sectors = SECTORS) {
  const sm = sectorMap(sectors);
  const funding = {}, mark = {};
  for (const r of rows || []) {
    const sym = r?.symbol || "";
    if (!sym.startsWith("PERP_") || !sym.endsWith("_USDC")) continue;
    const t = bareTicker(sym);
    if (!sm[t]) continue; // outside the tagged universe
    const m = Number(r.mark_price ?? r.index_price);
    const fRaw = r.last_funding_rate != null ? r.last_funding_rate
      : (r.est_funding_rate != null ? r.est_funding_rate : null);
    if (!(m > 0)) continue;
    mark[t] = m;
    const f = eightHourRate(fRaw, periods?.[sym]);
    if (f != null) funding[t] = f;
  }
  return { funding, mark };
}

// liquidityFromFutures(rows) — { ticker: { vol24h, oi } } in dollars, from the same reply as the snapshot. Unread = null, never 0.
//   Telemetry beside each paper fill: nothing ranks, sizes or skips a market on it.
export function liquidityFromFutures(rows, sectors = SECTORS) {
  const sm = sectorMap(sectors), out = {};
  const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  for (const r of rows || []) {
    const t = bareTicker(r?.symbol || "");
    if (!sm[t] || r.symbol !== `PERP_${t}_USDC`) continue;
    const oi = num(r.open_interest), mark = num(r.mark_price ?? r.index_price);
    out[t] = { vol24h: num(r["24h_amount"]), oi: oi == null || !(mark > 0) ? null : oi * mark };
  }
  return out;
}

export const PERIODS_KEY = "carry:periods:v1";
export const PERIODS_FRESH_MS = 50 * 60_000; // re-read by every hourly tick; the */5 tick reuses it

// fundingPeriods(kv, get) — { symbol: funding period in hours } from /v1/public/info. A failed read serves the last list
// (a period rarely changes); no list yet = {} and nothing is ranked. get(path) throws on anything but a good answer.
export async function fundingPeriods(kv, get, now = Date.now()) {
  let last = null;
  try { last = JSON.parse((await kv.get(PERIODS_KEY)) || "null"); } catch { /* read it again below */ }
  if (last?.p && now - last.at < PERIODS_FRESH_MS) return last.p;
  try {
    const p = periodsFromInfo((await get("/v1/public/info"))?.data?.rows);
    if (Object.keys(p).length) {
      try { await kv.put(PERIODS_KEY, JSON.stringify({ at: now, p })); } catch { /* best-effort */ }
      return p;
    }
  } catch (e) { console.error("carry periods unread, using the last list:", String(e?.message || e)); }
  return last?.p ?? {};
}

// coverage(snapshot) — how many sectors have ≥2 names present (a book needs that to form).
export function coverage(snapshot, sectors = SECTORS) {
  const sm = sectorMap(sectors);
  const perSector = {};
  for (const t of Object.keys(snapshot.funding || {})) {
    const sec = sm[t];
    if (sec) perSector[sec] = (perSector[sec] || 0) + 1;
  }
  const tradableSectors = Object.values(perSector).filter((n) => n >= 2).length;
  return { names: Object.keys(snapshot.funding || {}).length, perSector, tradableSectors };
}
