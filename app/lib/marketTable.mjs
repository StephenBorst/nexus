// ── The market table: one row per coin, every input as its own column (borst 2026-11-20, terminal step 4) ───────────
// Columns are the inputs the terminal already serves: funding, open interest vs volume, dollars traded in 24h,
// smart money, the forecast split, headlines naming the coin, and the registered reads holding a paper trade on it.
// No combined score, no rank of "best": the default order is open interest (size), and a reader sorts by any column.
// A cell past a STATED line (the Intel tape's lines, app/lib/intelTape.mjs) is marked; nothing adds cells up.
// A source that fails leaves its column unread (null + named), never 0. Rules pure and tested (marketTable.test.mjs);
// route workers/nexus-lab-api/routes-table.mjs, UI app/pages/lab/MarketTable.tsx.
// The ONE list of coins on Boards (borst 2026-12-25; the Crowd board folded in here): a coin Orderly lists only under a venue
// name (PERP_SAMSUNG_USDC_mythos) is a row too, by its short name and the same floor. Those rows travel in `venue`, beside
// `rows`, so the Runs board and the Flow map, which read `rows`, are unchanged.
// Labels are plain words (borst 2026-12-03, plain-language pass): the ids, the help lines and every number are unchanged.
import { FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT, OI_CONC_X, MIN_SIGNAL_VOL } from "./intelTape.mjs";
import { CONSENSUS_RATIO } from "./smartConsensus.mjs";
import { MAKER_LINE } from "./smartMakers.mjs";
import { eightHourRate } from "./funding.mjs";
import { STRETCH_FLOOR_PCT_YR } from "./marketQuotes.mjs";

export const TABLE_MIN_OI_USD = 30_000;   // the recorded universe's Orderly OI floor: thinner books are left out, and counted
export const OI_VOL_MIN_VOL_USD = 25_000; // OI/Vol needs at least $25K 24h volume; thinner rows render "—" and sort last
export const TABLE_MAX = 40;
export const TABLE_NEWS_WINDOW_MS = 24 * 3600_000;

/** The columns, in order. `sort` reads the value a column sorts by (null = unread or none, always last). */
export const TABLE_COLUMNS = Object.freeze([
  { id: "coin", label: "Coin", help: "Orderly mark and 24h move." },
  { id: "funding", label: "Fee", help: `Paid per 8h by the crowded side. Marked past +${FUNDING_LONGS_PCT}% / ${FUNDING_SHORTS_PCT}%. A 4h or 1h tag = that market charges that often; its rate is scaled to 8h so rows compare. From ${STRETCH_FLOOR_PCT_YR}% a year (High fee) the row says what it adds up to. Divergent = the top wallets sit on the other side from whoever pays it. The two together aren’t measured, and a high fee can last.` },
  { id: "oiVol", label: "Open bets vs traded", help: `Open interest over 24h volume (hidden below $25k traded). Marked above ${OI_CONC_X}× on a market trading > $100k.` },
  // 24h vol took the exchange gap's place (borst 2026-12-24). The gap lives on the Exchanges board and in the coin panel (gapCell).
  { id: "vol", label: "24h vol", help: "Traded on Orderly in the last 24 hours, USD." },
  { id: "smart", label: "Top wallets", help: `Tracked wallets short vs long. A side shows at ${CONSENSUS_RATIO}× the other with 2 or more. ${MAKER_LINE}` },
  { id: "forecast", label: "Prediction bets", help: "Price-target markets that lean against funding, of those listed." },
  { id: "news", label: "News, last day", help: "Headlines naming the coin in the last day." },
  { id: "reads", label: "Paper trades", help: "Strategies holding a paper trade on it now." },
  { id: "oi", label: "Open bets", help: "Open interest on Orderly, USD." },
]);
// Engine-first (borst 2026-11-29): the default order puts the coins a registered read holds a paper trade on first (most
// reads first), every other market after them by open interest (sortTable's tie-break). Nothing is hidden; watched coins
// stay pinned above both (yourCoinsFirst). "Paper open (N)" is the strict view, a chip (paperOpenRows).
export const DEFAULT_SORT = Object.freeze({ col: "reads", dir: "desc" });

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
const bare = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** The 2× rule the drawer and alerts use: a side only when it leads with ≥ 2 and ≥ 2× the other. */
export function smartLean(c) {
  if (!c) return null;
  const L = n(c.long) ?? 0, S = n(c.short) ?? 0;
  const lead = Math.max(L, S), other = Math.min(L, S);
  const side = lead >= 2 && lead > other && lead >= CONSENSUS_RATIO * other ? (S > L ? "SHORT" : "LONG") : "NONE";
  return { long: L, short: S, side };
}

/**
 * `periods` = symbol → funding period in hours (Orderly's own). A market whose period isn't known has no fee shown, never an assumed 8h.
 * @param {{ futures: object[]|null, periods?: Record<string, number>|null, venues?: object|null, smart?: object|null, forecasts?: object|null,
 *   news?: object|null, paperRuns?: Record<string, object>|null, now?: number }} input  any source may be null (unread)
 * @returns {{ rows: object[], venue: object[], others: object[], leftOut: number, unread: string[] }}  venue = coins listed only under a
 *   venue name (each with its full `symbol`), same floor · others = the thin markets of both kinds, kept for pins
 */
export function marketTable({ futures, periods = null, venues = null, smart = null, forecasts = null, news = null, paperRuns = null, now = Date.now() } = {}) {
  const unread = [];
  if (!Array.isArray(futures)) return { rows: [], venue: [], others: [], leftOut: 0, unread: ["markets"] };
  if (!periods) unread.push("funding");
  if (!venues) unread.push("venues");
  if (!smart) unread.push("smart");
  if (!forecasts) unread.push("forecasts");
  if (!news) unread.push("news");
  if (!paperRuns) unread.push("reads");

  const gapBy = new Map((venues?.rows ?? []).map((r) => [bare(r.coin), num(r.gap)]));
  const fcBy = new Map();
  for (const m of forecasts?.markets ?? []) {
    const c = bare(m?.coin ?? m?.symbol);
    const f = fcBy.get(c) ?? { divergent: 0, total: 0 };
    f.total++; if (m.divergence) f.divergent++;
    fcBy.set(c, f);
  }
  const newsBy = new Map();
  for (const s of news?.items ?? []) {
    const t = s.publishedAt ?? s.firstSeenAt;
    if (!Number.isFinite(t) || now - t > TABLE_NEWS_WINDOW_MS) continue;
    for (const c of s.coins ?? []) newsBy.set(c, (newsBy.get(c) || 0) + 1);
  }
  const readsBy = new Map();
  for (const [axis, run] of Object.entries(paperRuns ?? {})) {
    const o = run?.open;
    if (o && o.coin) { const c = bare(o.coin); readsBy.set(c, [...(readsBy.get(c) || []), { axis, side: o.side }]); }
  }

  // One row a coin, by marketQuotes' rule: the plain market wins; a venue market stands for its coin only when it is the one listed.
  const listed = futures.map((r) => ({ r, sym: String(r?.symbol || ""), m: /^PERP_([A-Z0-9]+)_USDC(_[A-Za-z0-9]+)?$/.exec(String(r?.symbol || "")) }))
    .filter((x) => x.m && n(x.r.mark_price) > 0);
  const plain = new Set(), onVenues = new Map();
  for (const { m } of listed) { if (m[2]) onVenues.set(m[1], (onVenues.get(m[1]) || 0) + 1); else plain.add(m[1]); }

  const all = [];
  for (const { r, sym, m } of listed) {
    const coin = m[1], onVenue = !!m[2];
    if (onVenue && (plain.has(coin) || onVenues.get(coin) > 1)) continue;
    const mark = n(r.mark_price);
    const oiUsd = (n(r.open_interest) ?? 0) * mark;
    const volUsd = n(r["24h_amount"]);
    const open24 = n(r["24h_open"]);
    const f = eightHourRate(r.last_funding_rate, periods?.[sym]);
    const funding8hPct = f == null ? null : Math.round(f * 100 * 1e5) / 1e5;
    const oiVol = volUsd != null && volUsd >= OI_VOL_MIN_VOL_USD ? Math.round((oiUsd / volUsd) * 100) / 100 : null;
    all.push({
      coin, ...(onVenue ? { symbol: sym } : {}), price: mark,
      change24hPct: open24 && open24 > 0 ? Math.round(((mark - open24) / open24) * 1e4) / 100 : null,
      oiUsd: Math.round(oiUsd), volUsd: volUsd == null ? null : Math.round(volUsd),
      funding8hPct, fundingPeriodH: n(periods?.[sym]) || null,
      fundingPast: funding8hPct == null ? null : funding8hPct > FUNDING_LONGS_PCT ? "LONGS" : funding8hPct < FUNDING_SHORTS_PCT ? "SHORTS" : null,
      oiVol, oiVolPast: oiVol != null && (volUsd ?? 0) > MIN_SIGNAL_VOL && oiVol > OI_CONC_X,
      gap: venues ? (gapBy.get(coin) ?? null) : null,
      smart: smart ? smartLean(smart.consensus?.[coin]) : null,
      forecast: forecasts ? (fcBy.get(coin) ?? null) : null,
      news: news ? (newsBy.get(coin) || 0) : null,
      reads: paperRuns ? (readsBy.get(coin) || []) : null,
    });
  }
  const big = all.filter((x) => x.oiUsd >= TABLE_MIN_OI_USD).sort((a, b) => b.oiUsd - a.oiUsd);
  const kept = big.filter((x) => !x.symbol).slice(0, TABLE_MAX), venue = big.filter((x) => x.symbol).slice(0, TABLE_MAX);
  const shown = new Set([...kept, ...venue].map((x) => x.coin));
  // the markets left out stay available so a coin someone WATCHES can still be pinned (your coins first, 2026-11-20)
  const others = all.filter((x) => !shown.has(x.coin)).sort((a, b) => b.oiUsd - a.oiUsd);
  return { rows: kept, venue, others, leftOut: others.length, unread };
}

/** OI/Vol only counts on markets with at least $25K in 24h volume (thin ratios render "—" and sort last). */
const shownOiVol = (r) => (r?.oiVol != null && Number.isFinite(r.volUsd) && r.volUsd >= OI_VOL_MIN_VOL_USD ? r.oiVol : null);

/** The number a column sorts by. Funding sorts by size either way; null = nothing to sort on. */
export function sortValue(row, col) {
  switch (col) {
    case "coin": return row.coin;
    case "funding": return row.funding8hPct == null ? null : Math.abs(row.funding8hPct);
    case "oiVol": return shownOiVol(row);
    case "change": return row.change24hPct;
    case "vol": return row.volUsd;
    case "smart": return row.smart ? row.smart.long + row.smart.short : null;
    case "forecast": return row.forecast ? row.forecast.divergent : null;
    case "news": return row.news;
    case "reads": return row.reads ? row.reads.length : null;
    case "oi": return row.oiUsd;
    default: return null;
  }
}

/**
 * Rows sorted by a column; ties by open interest; nulls always last, whichever way.
 * @param {object[]} rows @param {string} [col] @param {string} [dir] "asc" | "desc"
 */
export function sortTable(rows, col = DEFAULT_SORT.col, dir = DEFAULT_SORT.dir) {
  const k = dir === "asc" ? 1 : -1;
  return [...(rows || [])].sort((a, b) => {
    const va = sortValue(a, col), vb = sortValue(b, col);
    if (va == null && vb == null) return b.oiUsd - a.oiUsd;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === "string") return k * va.localeCompare(vb);
    return k * (va - vb) || b.oiUsd - a.oiUsd;
  });
}

/**
 * Tapping a header: a new column sorts biggest first (A→Z for the coin); the same column flips.
 * @param {{col: string, dir: string}} cur @param {string} col @returns {{col: string, dir: string}}
 */
export function nextSort(cur, col) {
  if (cur.col === col) return { col, dir: cur.dir === "desc" ? "asc" : "desc" };
  return { col, dir: col === "coin" ? "asc" : "desc" };
}

/** The strict view behind the "Paper open (N)" chip: rows a registered read holds a paper trade on right now. */
export function paperOpenRows(rows) {
  return (rows || []).filter((r) => Array.isArray(r?.reads) && r.reads.length > 0);
}

// ── Cell words ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** A mark in a row or a sheet. */
export const priceCell = (p) => (p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p >= 1 ? p.toFixed(2) : p.toPrecision(3));
export const usdShort = (v) => (v == null ? "—" : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
export const fundingCell = (r) => (r.funding8hPct == null ? "—" : `${r.funding8hPct > 0 ? "+" : r.funding8hPct < 0 ? "−" : ""}${Math.abs(r.funding8hPct).toFixed(4)}%`);
/** "4h" / "1h" on a market that doesn't charge every 8h; null on one that does, or with no fee to show. */
export const fundingEvery = (r) => (r?.funding8hPct != null && r.fundingPeriodH > 0 && r.fundingPeriodH !== 8 ? `${r.fundingPeriodH}h` : null);
export const oiVolCell = (r) => { const v = shownOiVol(r); return v == null ? "—" : `${v.toFixed(1)}×`; };
export const volCell = (r) => usdShort(r.volUsd);
/** Orderly's funding minus the average on Hyperliquid and OKX, annualized points: the coin panel's raw line (heroTable.mjs). */
export const gapCell = (r) => (r.gap == null ? "—" : `${r.gap > 0 ? "+" : r.gap < 0 ? "−" : ""}${Math.abs(r.gap).toFixed(0)} pts`);
export const smartCell = (r) => (!r.smart || r.smart.long + r.smart.short === 0 ? "—" : `${r.smart.short}S · ${r.smart.long}L`);
export const forecastCell = (r) => (!r.forecast ? "—" : `${r.forecast.divergent} of ${r.forecast.total}`);
export const newsCell = (r) => (r.news == null ? "unread" : r.news ? String(r.news) : "—");
export const readsCell = (r) => (r.reads == null ? "unread" : r.reads.length ? String(r.reads.length) : "—");

// ── Your coins first (borst 2026-11-20) ─────────────────────────────────────────────────────────────────────────────
// A coin on this device's watchlist (app/lib/watchlist.mjs, the drawer's ☆) stays on top whatever the table sorts by;
// the pinned rows sort by the same column among themselves, and every other row sorts normally underneath. A watched
// coin under the OI floor still pins (from `others`, marked `thin`). A watched coin Orderly doesn't list is named, not
// invented. No new data: the same rows, in a different order.
/**
 * @param {{rows: object[], venue?: object[], others?: object[]}} table @param {string[]} watched bare coins
 * @param {string} [col] @param {string} [dir]
 * @returns {{ pinned: object[], rest: object[], missing: string[] }}
 */
export function yourCoinsFirst(table, watched, col = DEFAULT_SORT.col, dir = DEFAULT_SORT.dir) {
  const want = [...new Set((watched || []).map((c) => bare(String(c).replace(/^\$/, ""))).filter(Boolean))];
  const listed = [...(table?.rows ?? []), ...(table?.venue ?? [])];
  const byCoin = new Map([...(table?.others ?? []).map((r) => [r.coin, { ...r, thin: true }]), ...listed.map((r) => [r.coin, r])]);
  const pinned = want.filter((c) => byCoin.has(c)).map((c) => ({ ...byCoin.get(c), pinned: true }));
  const pinSet = new Set(pinned.map((r) => r.coin));
  return {
    pinned: sortTable(pinned, col, dir),
    rest: sortTable(listed.filter((r) => !pinSet.has(r.coin)), col, dir),
    missing: want.filter((c) => !byCoin.has(c)),
  };
}

// ── Activity dots on your coins (borst 2026-11-21) ──────────────────────────────────────────────────────────────────
// The Spot page's Recent chips carry a dot for "you have an open public call on it". On the perp table, a watched coin's
// row carries the same two facts about YOU, never about the market: an open public call by the connected wallet
// (GET /theses/status/:wallet, the Spot chips' source) and an open Orderly position in that market (the SDK's position
// stream, read in the browser). Watched coins only. No wallet / unread source = no dot, never a guess.
/**
 * @param {string[]} watched bare coins on this device's watchlist
 * @param {{ openCalls?: Set<string>|null, positions?: Array<{symbol:string, position_qty?:number}>|null }} mine
 * @returns {Record<string, { call: boolean, position: boolean }>} only coins with at least one mark
 */
export function yourMarks(watched, { openCalls = null, positions = null } = {}) {
  const calls = openCalls instanceof Set ? openCalls : new Set();
  const held = new Set((Array.isArray(positions) ? positions : []).filter((p) => p && Number(p.position_qty) !== 0 && Number.isFinite(Number(p.position_qty))).map((p) => bare(p.symbol)));
  const out = {};
  for (const c of (watched || []).map((x) => bare(String(x).replace(/^\$/, "")))) {
    const call = calls.has(c), position = held.has(c);
    if (call || position) out[c] = { call, position };
  }
  return out;
}

/** The coins a wallet has an open public call on, from its /theses/status reply (null = unread). */
export function openCallCoins(status) {
  if (!status || !Array.isArray(status.calls)) return null;
  return new Set(status.calls.map((c) => bare(c?.symbol)).filter(Boolean));
}

/**
 * MOVED SINCE YOU LAST LOOKED (borst 2026-11-21): on a watched row, the price move from the baseline the Watching panel
 * keeps on this device (`seen[COIN] = { price, at }`, app/lib/watchlist.mjs), to the table's own price. The table only
 * READS the baseline: tapping the coin in the Watching panel moves it, the table and chat never do. No baseline yet =
 * null ("watching from now"), never 0. A price move, so green/red; nothing else.
 * @returns {{ pct:number, at:number } | null}
 */
export function sinceLook(row, seenEntry) {
  const p0 = n(seenEntry?.price), p = n(row?.price), at = n(seenEntry?.at);
  if (!(p0 > 0) || !(p > 0) || at == null) return null;
  return { pct: ((p - p0) / p0) * 100, at };
}

/** "+2.3% since your look 3h ago" in parts: the signed move and the age. */
export function sinceLookCell(s, now = Date.now()) {
  if (!s) return null;
  const m = Math.max(0, Math.floor((now - s.at) / 60_000));
  const ago = m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
  const sign = s.pct > 0.005 ? "+" : s.pct < -0.005 ? "−" : "";
  return { move: `${sign}${Math.abs(s.pct).toFixed(Math.abs(s.pct) < 10 ? 2 : 1)}%`, ago, dir: sign === "+" ? 1 : sign === "−" ? -1 : 0 };
}

// ── What the table says about itself ────────────────────────────────────────────────────────────────────────────────
export const TABLE_INTRO = "One row per coin. Coins with a paper trade open right now come first, then the rest by open interest. Tap a column name to sort, a row to open the coin; ☆ there keeps it at the top. A bright white number is past its stated limit. Nothing here adds up to a call.";

/**
 * Top wallets as a point on a track (borst 2026-12-04; the leaning dot wears its side's colour since 2026-12-28). 0 = every tracked
 * wallet short, 1 = every one long, 0.5 = even. `side` is the 2× rule's (smartLean), so the mark reads as leaning only
 * where the column already says so. null = no tracked wallet on it.
 */
export function leanPoint(smart) {
  if (!smart) return null;
  const L = n(smart.long) ?? 0, S = n(smart.short) ?? 0;
  if (L + S <= 0) return null;
  return { pos: Math.round((L / (L + S)) * 1000) / 1000, side: smart.side ?? "NONE" };
}

/** The word under a funding cell past its stated line, the Intel tape's own words (intelTape.mjs FLAG_LABEL); else null. */
export function fundingWord(r) {
  return r?.fundingPast === "LONGS" ? "stretched long" : r?.fundingPast === "SHORTS" ? "stretched short" : null;
}
