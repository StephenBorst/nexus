// ── A coin's fee beside its top wallets (borst 2026-12-24; the Crowd board folded into Every market 2026-12-25) ───────
// What the paying side is charged, and how many tracked wallets sit on each side. Every market (MarketTable.tsx) prints the
// tag only where it is true (rowTag) and the rate a year of a high fee; the coin's sheet (CrowdSheet.tsx) says where the
// charge ranks among the coin's own last 100 (Orderly's public history), the schedule and the expected range.
//
// "Divergent" = the paying side and the wallets' side are different, and only where BOTH are real: a fee of HIGH_FEE a year
// or more (most coins sit at +0.01% per 8h all day, which is Orderly's base rate and no crowd at all), and a wallet side by
// the 2x rule. A fact about two inputs, never a side to take. Unread is said, never 0. Pure, tested (crowdBoard.test.mjs).
import { FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT } from "./intelTape.mjs";
import { FUNDING_PERIODS_PER_YEAR } from "./funding.mjs";
import { STRETCH_FLOOR_PCT_YR } from "./marketQuotes.mjs";
import { usdShort } from "./marketTable.mjs";
import { coinLabel, perpSymbolOf } from "./ticker.mjs";

/** The fee boards' own line, in % a year: at or past it, either way, a fee is "high". */
export const HIGH_FEE_PCT_YR = STRETCH_FLOOR_PCT_YR;
/** Fewer past charges than this and a rank says nothing. */
export const RANK_MIN = 20;

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "");
export const pct8h = (v) => (v == null ? "—" : `${sign(v)}${Math.abs(v).toFixed(4)}%`);
const pctYr = (v) => `${sign(v)}${Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}%/yr`;

/** Every market's row (marketTable.mjs) → its fee and wallets, worded. `walletsRead` false = the wallets didn't load. */
export const feeRow = (t, walletsRead = true) => crowdRow({ key: t.coin, symbol: t.symbol ?? perpSymbolOf(t), fee: num(t.funding8hPct), periodH: num(t.fundingPeriodH),
  oiUsd: num(t.oiUsd), volUsd: num(t.volUsd), wallets: walletsRead ? t.smart ?? null : undefined });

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

/** The one quiet word beside a row's price: the fee and the top wallets on opposite sides, else today's headlines, else nothing. */
export function rowTag(t, r = feeRow(t)) {
  if (r.tag === "DIVERGENT") return { id: "side", text: TAG_TEXT.DIVERGENT, title: tagLine(r), strong: true };
  return t?.news > 0 ? { id: "news", text: `${t.news} news`, title: `${t.news} headline${t.news === 1 ? "" : "s"} named ${t.coin} in the last day` } : null;
}

/** Under the sheet's range chart (ProjectionBand without its lean): what the box is, and what it isn't. */
export const RANGE_NOTE = "How far the coin’s own last 30 days of moves would ordinarily take it. The box is the middle half of outcomes. It isn’t a target or a direction.";

/** The sheet's Board on a coin the fee board leaves out (its own floor, logic.mjs minOiUsd). */
export const NO_READ = "The full board starts at $50k of open bets, and this coin is under it. The Summary has everything we read on it.";

/** A pull down on the sheet's top closes it: far enough, or a quick flick. */
export const swipeCloses = (dy, ms) => dy > 90 || (dy > 28 && ms > 0 && dy / ms > 0.5);

/** A horizontal swipe in the sheet steps to the next (left, +1) or previous (right, -1) coin; 0 leaves it alone. */
export const swipeCoinStep = (dx, dy, ms) => {
  if (Math.abs(dx) <= Math.abs(dy) * 1.4) return 0;
  const far = Math.abs(dx) > 65;
  const flick = Math.abs(dx) > 28 && ms > 0 && Math.abs(dx) / ms > 0.45;
  if (!far && !flick) return 0;
  return dx < 0 ? 1 : -1;
};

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
    lines.push({ label: "Percentile", value: `${rankText(history).replace(" pct", "")} of its own last ${history.rates.length} charges` });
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
