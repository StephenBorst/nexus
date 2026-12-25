// ── The Crowd board: one row a coin (borst 2026-12-24) ──────────────────────────────────────────────────────────────
// "Crowd fee" and "Crowd vs top wallets" were two boards about the same coin. This is both in one row: what the paying side
// is charged (8h, with how that ranks against the coin's own past charges), and how many tracked wallets sit on each side.
//
// Sources, all already read by the Lab: /intel/table (every listed market with >= $30k of open interest: fee scaled to 8h by
// the market's own period, wallets by the 2x rule) and /intel/mispriced (the same fee for the venue-suffixed markets the
// table leaves out, and which coins have a full read behind them). Rank: Orderly's own last 100 charges for the market.
//
// "Divergent" = the paying side and the wallets' side are different, and only where BOTH are real: a fee of HIGH_FEE a year
// or more (most coins sit at +0.01% per 8h all day, which is Orderly's base rate and no crowd at all), and a wallet side by
// the 2x rule. A fact about two inputs, never a side to take. Unread is said, never 0. Pure, tested (crowdBoard.test.mjs).
import { FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT } from "./intelTape.mjs";
import { FUNDING_PERIODS_PER_YEAR } from "./funding.mjs";
import { STRETCH_FLOOR_PCT_YR } from "./marketQuotes.mjs";
import { smartLean, usdShort } from "./marketTable.mjs";
import { coinLabel, perpSymbolOf } from "./ticker.mjs";

/** The fee boards' own line, in % a year: at or past it, either way, a fee is "high". */
export const HIGH_FEE_PCT_YR = STRETCH_FLOOR_PCT_YR;
/** Fewer past charges than this and a rank says nothing. */
export const RANK_MIN = 20;

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
export const pct8h = (v) => (v == null ? "—" : `${sign(v)}${Math.abs(v).toFixed(4)}%`);
const pctYr = (v) => `${sign(v)}${Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%/yr`;

/**
 * @param {{ table?: any, board?: any }} sources  /intel/table and /intel/mispriced replies; null = not read
 * @returns {any[]} biggest fee first, either way; a coin whose fee wasn't read sorts last
 */
export function crowdRows({ table = null, board = null } = {}) {
  const rows = new Map();
  const walletsRead = !!table && !(table.unread || []).includes("smart");
  const add = (r) => { if (!rows.has(r.key)) rows.set(r.key, r); };
  for (const t of table?.rows ?? []) {
    add(crowdRow({ key: t.coin, symbol: `PERP_${t.coin}_USDC`, fee: num(t.funding8hPct), periodH: num(t.fundingPeriodH), oiUsd: num(t.oiUsd), volUsd: num(t.volUsd), wallets: walletsRead ? t.smart ?? null : undefined }));
  }
  const full = new Set();
  for (const m of board?.markets ?? []) {
    full.add(m.coin);
    add(crowdRow({ key: m.coin, symbol: perpSymbolOf(m), fee: num(m.funding8hPct), periodH: null, oiUsd: num(m.oiUsd), volUsd: null, wallets: m.smartMoney ? smartLean(m.smartMoney) : null }));
  }
  return [...rows.values()].map((r) => ({ ...r, fullRead: full.has(r.key) }))
    .sort((a, b) => (b.yr == null ? -1 : Math.abs(b.yr)) - (a.yr == null ? -1 : Math.abs(a.yr)) || (b.oiUsd ?? 0) - (a.oiUsd ?? 0));
}

/** `wallets`: undefined = not read · null = no tracked wallet on it · { long, short, side } by the 2x rule. */
export function crowdRow({ key, symbol, fee, periodH, oiUsd, volUsd, wallets }) {
  const yr = fee == null ? null : fee * FUNDING_PERIODS_PER_YEAR;
  const pays = fee == null || fee === 0 ? null : fee > 0 ? "LONG" : "SHORT";
  const high = yr != null && Math.abs(yr) >= HIGH_FEE_PCT_YR;
  const w = wallets && wallets.long + wallets.short > 0 ? wallets : null;
  const side = w && (w.side === "LONG" || w.side === "SHORT") ? w.side : null;
  const tag = high && side ? (side === pays ? "SAME" : "DIVERGENT") : null;
  return {
    key, symbol, label: coinLabel(symbol), fee, yr, periodH, pays, high, tag, wallets: w, side, oiUsd, volUsd,
    past: fee != null && (fee > FUNDING_LONGS_PCT || fee < FUNDING_SHORTS_PCT), // the market table's own marked line
    feeText: pct8h(fee),
    paysText: fee == null ? "fee unread" : pays === null ? "nobody pays" : `${pays === "LONG" ? "longs" : "shorts"} pay ${pctYr(Math.abs(yr)).replace("+", "")}`,
    walletsText: wallets === undefined ? "unread" : w ? `${w.short}S · ${w.long}L` : "none",
    every: periodH > 0 && periodH !== 8 ? `${periodH}h` : null,
  };
}

export const TAG_TEXT = Object.freeze({ DIVERGENT: "Divergent", SAME: "Same side" });

// ── Filters ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const CROWD_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "divergent", label: "Divergent" }),
  Object.freeze({ id: "high", label: "High fee" }),
]);
const PASS = { all: () => true, divergent: (r) => r.tag === "DIVERGENT", high: (r) => r.high };

/** The rows a filter keeps, in the order given; an unknown filter keeps them all. */
export const crowdFilter = (rows, id) => (rows || []).filter(PASS[id] ?? PASS.all);

/** Said when a filter keeps nothing: never "none" for something that wasn't read. */
export function crowdEmpty(rows, id) {
  if (!(rows || []).length) return "Couldn’t load the markets right now. Retrying.";
  if (id === "divergent" && rows.every((r) => r.walletsText === "unread")) return "The top wallets didn’t load, so nothing can be compared right now.";
  return id === "divergent" ? "No coin right now where the paying side and the top wallets sit on opposite sides." : `No fee at ${HIGH_FEE_PCT_YR}% a year or more right now.`;
}

/** Under the sheet's range chart (ProjectionBand without its lean): what the box is, and what it isn't. */
export const RANGE_NOTE = "How far the coin’s own last 30 days of moves would ordinarily take it. The box is the middle half of outcomes. It isn’t a target or a direction.";

/** A pull down on the sheet's top closes it: far enough, or a quick flick. */
export const swipeCloses = (dy, ms) => dy > 90 || (dy > 28 && ms > 0 && dy / ms > 0.5);

export const CROWD_NOTE = `Fee = what the crowded side pays the other, per 8 hours. Plus: longs pay. Minus: shorts pay. Percentile = where that charge ranks among the coin’s own last 100: 99th is the highest it has been, 1st the lowest. High fee = ${HIGH_FEE_PCT_YR}% a year or more, either way. Top wallets = the traders we track, shorts · longs; a side counts at twice the other. Divergent = a high fee paid by one side while the top wallets sit on the other. The two together aren’t measured, and a high fee can last.`;

// ── The coin's own past charges ─────────────────────────────────────────────────────────────────────────────────────
/** Orderly's funding_rate_history rows → the charges, newest first, or null when there are too few to say anything. */
export function feeHistory(rows) {
  const list = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ rate: num(r?.funding_rate), at: num(r?.funding_rate_timestamp), next: num(r?.next_funding_time) }))
    .filter((r) => r.rate != null && r.at > 0)
    .sort((a, b) => b.at - a.at);
  if (!list.length) return null;
  const rates = list.map((r) => r.rate);
  const gap = list[0].next > list[0].at ? (list[0].next - list[0].at) / 3_600_000 : null;
  return { rates, days: Math.max(1, Math.round((list[0].at - list[list.length - 1].at) / 86_400_000)), periodH: gap && gap <= 24 ? Math.round(gap) : null, next: list[0].next };
}

/** Where the latest charge ranks among them, 1 → 99 (ties count half, so a coin that always charges the same sits mid). */
export function feeRank(history) {
  const r = history?.rates;
  if (!r || r.length < RANK_MIN) return null;
  let below = 0, same = 0;
  for (const v of r) { if (v < r[0]) below++; else if (v === r[0]) same++; }
  return Math.min(99, Math.max(1, Math.round(((below + same / 2) / r.length) * 100)));
}

/** `history`: undefined = still reading (a quiet dash, borst 2026-12-25), null = didn't load. */
export function rankText(history) {
  if (history === undefined) return "—";
  if (history === null) return "rank unread";
  const p = feeRank(history);
  if (p == null) return "short history";
  const t = p % 100, o = t >= 11 && t <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[p % 10] || "th";
  return `${p}${o} pct`;
}

// ── A row, opened: the fee's schedule ───────────────────────────────────────────────────────────────────────────────
const hm = (ms) => new Date(ms).toISOString().slice(11, 16);
const wait = (ms) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "now" : m < 60 ? `in ${m}m` : `in ${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`; };
const cents = (v) => (v < 0.005 ? "under $0.01" : `$${v.toFixed(2)}`);

/**
 * The opened row as label / value lines, each finished. `live` = the market's /v1/public/futures row (Orderly's estimate of
 * the next charge, and when), `history` = feeHistory's answer.
 */
export function feeSchedule(row, { live = null, history = null, now = Date.now() } = {}) {
  const periodH = row.periodH ?? history?.periodH ?? null;
  const nextAt = num(live?.next_funding_time) ?? null, est = num(live?.est_funding_rate);
  const lines = [];
  lines.push({ label: "Charged", value: periodH ? `every ${periodH === 1 ? "hour" : `${periodH} hours`}` : "how often: unread" });
  lines.push({ label: "Next charge", value: nextAt > 0 && nextAt > now - 60_000 ? `${hm(nextAt)} UTC · ${wait(nextAt - now)}` : "unread" });
  lines.push({ label: "Estimate for it", value: est == null ? "unread" : est === 0 ? "nothing" : `${pct8h(est * 100)} · ${est > 0 ? "longs" : "shorts"} pay` });
  if (row.fee != null && row.pays) {
    const day = (Math.abs(row.fee) / 100) * 3 * 1000;
    lines.push({ label: "On $1,000", value: `${row.pays === "LONG" ? "a long pays" : "a short pays"} about ${cents(day)} a day` });
  }
  if (history?.rates?.length >= RANK_MIN) {
    const lo = Math.min(...history.rates) * 100, hi = Math.max(...history.rates) * 100;
    lines.push({ label: `Last ${history.days} days`, value: `${pct8h(lo)} to ${pct8h(hi)} a charge` });
  }
  if (row.wallets) lines.push({ label: "Top wallets", value: `${row.wallets.short} short · ${row.wallets.long} long` });
  if (row.oiUsd != null) lines.push({ label: "Open bets", value: `${usdShort(row.oiUsd)}${row.volUsd != null ? ` · ${usdShort(row.volUsd)} traded in 24h` : ""}` });
  return lines;
}

/** Why the row wears its tag, in one plain line; null without one. */
export function tagLine(row) {
  if (!row?.tag) return null;
  const pay = row.pays === "LONG" ? "Longs" : "Shorts", sit = row.side === "LONG" ? "long" : "short";
  return row.tag === "DIVERGENT" ? `${pay} are paying to stay in while most top wallets sit ${sit}.` : `${pay} are paying, and most top wallets sit ${sit} with them.`;
}
