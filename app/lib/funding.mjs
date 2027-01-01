// ── Funding periodicity — the ONE place the ×1095 lives ──────────────────────
// Most Orderly markets fund every 8h (HYPE and dozens more every 4h, some every 1h: eightHourRate below turns those
// into an 8h rate first, 2026-12-23), so an annualized funding figure is the period rate × 1095
// (3 × 365). That multiplier was written out by hand in eight places across the worker
// and the Lab — `* 1095 * 100`, `* 3 * 365 * 100`, and a `fundingPeriodsPerYear` config
// field — which is exactly the kind of literal that drifts silently: change the venue's
// funding interval and seven sites still annualize at the old cadence, with no test to
// catch it because each one "looks right" on its own.
//
// Deliberately NOT a formatting module. Display lives where it is rendered (FundingRead
// owns fmt8h/fmtYr); duplicating those here would recreate the two-sources-of-truth problem
// this file exists to remove. This is the constant and the one arithmetic that applies it.
//
// ⚠️ NEVER clamp the annualized result. A −0.188%/8h print on a thin FX perp really is
// −206%/yr; that is arithmetic on a real rate, and squashing it into a comfortable-looking
// range would be lying about the tape. Surface the multiplier instead — a reader who can
// see the ×1095 stops reading the number as a broken feed. A test below pins this.

/** Orderly funds three times a day. Annualized funding = per-period rate × this. */
export const FUNDING_PERIODS_PER_YEAR = 3 * 365; // 1095

/**
 * A readable rate, or null. The ONE guard for "is there actually a number here".
 * ⚠️ Number(null) is 0 and Number("") is 0, so both must be rejected BEFORE Number() —
 * a missing rate that reads as 0 reports a paying crowd as a free one. Returns null
 * rather than NaN because null is checkable at a call site while NaN propagates: it
 * renders as the string "NaN%", it poisons any arithmetic it touches, and inside a sort
 * comparator it compares false against everything, corrupting the ORDER of a whole table
 * rather than the position of one row.
 * @param {unknown} v
 * @returns {number|null}
 */
export function finiteOrNull(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Annualize a per-8h funding rate into PERCENT.
 * Takes the raw decimal rate as the venue reports it (0.0001 = 0.01% per 8h) and returns
 * percent per year (10.95). Absent/garbage input returns null rather than 0 — Number(null)
 * is 0, and a silent 0 would report a paying crowd as a free one.
 * @param {number|string|null|undefined} rate8h raw per-8h rate, as a decimal
 * @returns {number|null} percent per year, or null when there is no rate
 */
export function annualFundingPct(rate8h) {
  const v = finiteOrNull(rate8h);
  return v == null ? null : v * FUNDING_PERIODS_PER_YEAR * 100;
}

/**
 * A market's own funding rate → the same money as a rate per 8 hours, given its funding period in hours.
 * No rate or no known period = null: an assumed 8h halves what a 4h market really charges.
 * @param {number|string|null|undefined} rate  @param {number|null|undefined} periodH  @returns {number|null}
 */
export function eightHourRate(rate, periodH) {
  const v = finiteOrNull(rate), h = finiteOrNull(periodH);
  return v == null || h == null || h <= 0 ? null : (v * 8) / h;
}

// ── Who pays — a property of the RATE, never of your trade ───────────────────
// Positive funding ⇒ longs pay shorts; negative ⇒ shorts pay longs. The Thesis Engine used to
// name the trader's OWN side as the payer whenever funding was ≥ 0, so a short fading positive
// funding — the house fade — was shown a "funding cost" it actually collects. The side decides
// only whether YOU pay or earn.

/**
 * @param {"LONG"|"SHORT"|string} direction the trader's side
 * @param {number|string|null|undefined} rate any funding rate; only its sign matters here
 * @returns {{ payer: "LONG"|"SHORT"|null, youPay: boolean|null }} payer null when the rate is
 *   zero or unreadable (nobody pays); youPay null when either the payer or the side is unknown
 */
export function fundingFlow(direction, rate) {
  const r = finiteOrNull(rate);
  if (r == null || r === 0) return { payer: null, youPay: null };
  const payer = r > 0 ? "LONG" : "SHORT";
  const side = direction === "LONG" || direction === "SHORT" ? direction : null;
  return { payer, youPay: side ? side === payer : null };
}

// ── Funding paid over a held position (the graded exit's "net of funding" line) ─────────────
// The graded exit nets taker fees only, and its trades can stay open up to 168h. On a perp the
// holder also pays (or collects) funding. These turn the hourly rates the brain already records
// (oi:hist `funding` = the rate of the market's OWN funding period, 8h, 4h or 1h) into the funding a trade paid while
// it was open. An ESTIMATE: it spreads each period's rate over that period's hours rather than counting settlement
// times. Informational: no grade reads it.
//
// The period (borst 2026-12-23): the brain stamps each row it writes with the period in force (`fp`, hours), so a later
// change by Orderly never reprices an older trade. Rows from before the stamp take RECORDED_PERIODS. Until then every
// rate was read as 8h, which counted half of a 4h market's funding and an eighth of a 1h market's.

/** Hours a per-8h rate may be carried forward to cover hours with no recorded row. */
export const FUNDING_CARRY_H = 8;

/** Orderly's /v1/public/info rows → { symbol: funding period in hours }. A row with no usable period is left out. */
export const periodsFromInfo = (rows) => Object.fromEntries((Array.isArray(rows) ? rows : [])
  .filter((r) => r?.symbol && Number(r.funding_period) > 0).map((r) => [r.symbol, Number(r.funding_period)]));

/**
 * The period each market ran on for as long as we have rows with no `fp` stamp. FROZEN HISTORY, read 2026-12-23 from the
 * spacing of Orderly's own settlement times since 2026-09-15 (funding_rate_history), never from today's period: every
 * one held a single period throughout, except ORDER, hourly for 3.5 days from 2026-10-24 (read here as 4h). A new
 * market or a changed period is never added: the stamps carry those.
 */
const EVERY = (h, coins) => coins.split(" ").map((c) => [`PERP_${c}_USDC`, h]);
export const RECORDED_PERIODS = Object.freeze(Object.fromEntries([
  ...EVERY(4, "1000BONK BIO CAKE CL ENA ETHFI HYPE JUP LIT M MERL MON ONDO ORDER PENGU POL PUMP RAY S SPX TAO TIA TRUMP USELESS WIF XAG XAU XPL ZRO"),
  ...EVERY(8, "1000PEPE AAVE ARB AVAX BNB BTC DOGE DOT ETH FET GOOGL HBAR INJ LINK LTC MNT NAS100 NEAR NVDA PENDLE SEI SOL SPX500 SUI TRX TSLA UNI WLD WOO XMR XRP ZEC"),
]));

/**
 * hour bucket (ms / 3,600,000, rounded, as basisStack.hourBucket) → the rate over 8 hours. The LAST
 * readable row in an hour wins, matching how the grader reads same-hour rows. A row's period is its own `fp`; with none,
 * the last one stamped before it, else RECORDED_PERIODS. A period nobody knows = the row is unread, never an assumed 8h.
 * @param {Array<{t:number, funding?:number, fp?:number}>} oiHist oldest first
 * @param {string} symbol the market, PERP_X_USDC
 * @returns {Map<number, number>}
 */
export function fundingByHour(oiHist, symbol) {
  const m = new Map();
  let period = Object.hasOwn(RECORDED_PERIODS, symbol) ? RECORDED_PERIODS[symbol] : null;
  for (const p of oiHist || []) {
    if (Number(p?.fp) > 0) period = Number(p.fp);
    const r = eightHourRate(p && p.funding, period);
    if (r == null || !Number.isFinite(Number(p.t))) continue;
    m.set(Math.round(Number(p.t) / 3600000), r);
  }
  return m;
}

/**
 * Funding a position paid while held, in bps of notional. POSITIVE = the trade PAID, negative =
 * it collected (a positive rate charges longs and pays shorts). Covers hours h0 .. h0+holdH−1;
 * an hour with no row uses the latest rate from the previous FUNDING_CARRY_H hours, else it is
 * uncovered. Returns null unless every held hour is covered (a partial sum would read as cheap).
 * @param {Map<number, number>} fmap from fundingByHour
 * @param {number} h0 entry hour bucket
 * @param {number} holdH hours held
 * @param {"LONG"|"SHORT"} side
 * @returns {number|null}
 */
export function heldFundingBps(fmap, h0, holdH, side) {
  if (!fmap || !fmap.size || !(holdH > 0) || (side !== "LONG" && side !== "SHORT")) return null;
  const dir = side === "LONG" ? 1 : -1;
  const perPeriodHours = 24 / (FUNDING_PERIODS_PER_YEAR / 365); // 8
  let sum = 0, last = null, lastAt = -Infinity;
  for (let k = 1; k <= FUNDING_CARRY_H; k++) if (fmap.has(h0 - k)) { last = fmap.get(h0 - k); lastAt = h0 - k; break; }
  for (let h = h0; h < h0 + holdH; h++) {
    if (fmap.has(h)) { last = fmap.get(h); lastAt = h; }
    if (last == null || h - lastAt > FUNDING_CARRY_H) return null;
    sum += dir * (last / perPeriodHours);
  }
  return sum * 10_000;
}

/** The same for a trade closed in parts: each part pays until it closes. `parts` = [[share of the size, hours held], …], shares
 *  adding up to 1. null unless every part is covered. One part = heldFundingBps itself. */
export function heldFundingByPart(fmap, h0, parts, side) {
  let sum = 0;
  for (const [share, holdH] of parts) {
    const bps = heldFundingBps(fmap, h0, holdH, side);
    if (bps == null) return null;
    sum += share * bps;
  }
  return sum;
}
