// Macro prints, released (borst 2026-12-04, "events don't vanish the second their timestamp passes"). A US release
// that has come out stays on the Wire and in the Lab for 18 hours with what actually printed, read first-hand from the
// publisher (BLS, BEA, the Fed's rate and GDP revisions via FRED), set against ForexFactory's forecast in neutral words ("above forecast",
// "below forecast", "in line with forecast"), with BTC's own 15-minute move after it and the paper engine's activity
// around it as counts. Facts only: no direction, no causation, no grade.
//
// Rules here, pure and tested (macroPrints.test.mjs). The worker reads the sources and stores each release once
// (workers/nexus-lab-api/macroResolve.mjs, */5 cron); the Wire serves the view (routes-wire.mjs); the Lab only draws it.
//
// A print is read only when the publisher's series holds the month the release is about (the month before the release
// month). Anything else (an unmapped title, a delayed month, an unread source) says "actual not read yet" and links the
// publisher. We never guess an actual.

const MIN = 60_000, HOUR = 60 * MIN;
export const RELEASED_WINDOW_MS = 18 * HOUR;   // a release stays on the Wire / in the Lab this long
export const RESOLVE_MAX_MS = 48 * HOUR;        // the resolver stops trying to read an actual after this
export const RESOLVE_PICKUP_MS = 6 * HOUR;      // a release first seen later than this after its time isn't recorded
export const BTC_MOVE_MIN = 15;                 // BTC's move over the first 15 minutes after the release
export const BTC_GIVEUP_MS = 6 * HOUR;          // 1-minute bars not read by then = the move stays "not read"
export const PAPER_AROUND_MS = 15 * MIN;        // paper entries counted 15 min either side (a 30-min window)
export const MACRO_LINE = "A scheduled release, not a read.";
export const NOT_READ = "actual not read yet";
export const NOT_TRACKED = "actual not read here"; // a title we have no reader for: never "yet", it would never come

const BLS_EMPSIT = Object.freeze({ name: "BLS Employment Situation", url: "https://www.bls.gov/news.release/empsit.toc.htm" });
const BLS_CPI = Object.freeze({ name: "BLS Consumer Price Index", url: "https://www.bls.gov/news.release/cpi.toc.htm" });

/**
 * ForexFactory title → the publisher series that prints it, and how. Each entry is checked against the publisher's
 * own release table by hand before it goes in; a title not here is "actual not read yet" + its publisher's link.
 *   diff   = this month's level − last month's (in the series' units; NFP is in thousands → "119K")
 *   level  = the month's value as published (the unemployment rate)
 *   pct_mm = percent change from the month before, from the index levels (seasonally adjusted series)
 *   pct_yy = percent change from 12 months before (the not-seasonally-adjusted index, as BLS states its 12-month change)
 */
export const MACRO_SERIES = Object.freeze({
  "Non-Farm Employment Change": { id: "CES0000000001", how: "diff", unit: "K", dp: 0, source: BLS_EMPSIT },
  "Unemployment Rate": { id: "LNS14000000", how: "level", unit: "%", dp: 1, source: BLS_EMPSIT },
  "Average Hourly Earnings m/m": { id: "CES0500000003", how: "pct_mm", unit: "%", dp: 1, source: BLS_EMPSIT },
  "CPI m/m": { id: "CUSR0000SA0", how: "pct_mm", unit: "%", dp: 1, source: BLS_CPI },
  "Core CPI m/m": { id: "CUSR0000SA0L1E", how: "pct_mm", unit: "%", dp: 1, source: BLS_CPI },
  "CPI y/y": { id: "CUUR0000SA0", how: "pct_yy", unit: "%", dp: 1, source: BLS_CPI },
  "Core CPI y/y": { id: "CUUR0000SA0L1E", how: "pct_yy", unit: "%", dp: 1, source: BLS_CPI },
});

/** Where an unmapped title is published, so "not read yet" always links somewhere first-hand. */
const PUBLISHERS = Object.freeze([
  [/\b(PCE|GDP|Personal (Income|Spending))\b/i, { name: "BEA", url: "https://www.bea.gov/news/schedule" }],
  [/\b(Federal Funds|FOMC)\b/i, { name: "Federal Reserve", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" }],
  [/\b(Jobless|Unemployment) Claims\b/i, { name: "US Department of Labor", url: "https://www.dol.gov/ui/data.pdf" }],
  [/\b(CPI)\b/i, BLS_CPI],
  [/\b(PPI|JOLTS|Employment|Earnings|Unemployment|Payroll)\b/i, { name: "BLS", url: "https://www.bls.gov/schedule/news_release/" }],
]);
const FF_SOURCE = Object.freeze({ name: "ForexFactory calendar", url: "https://www.forexfactory.com/calendar" });

/** The mapping for a title, or null. */
export function seriesFor(title) {
  const t = String(title ?? "").trim();
  return Object.hasOwn(MACRO_SERIES, t) ? MACRO_SERIES[t] : null;
}

/** The first-hand source for a title (its series' publisher, else the publisher by name, else the calendar). */
export function sourceFor(title) {
  const s = seriesFor(title);
  if (s) return s.source;
  for (const [re, src] of PUBLISHERS) if (re.test(String(title ?? ""))) return src;
  return FF_SOURCE;
}

/** The month a release is about: the month before the release month (US time; a 08:30 ET print is the same UTC day). */
export function expectedPeriod(at) {
  const d = new Date(at);
  let y = d.getUTCFullYear(), m = d.getUTCMonth(); // 0-based release month → previous month 1-based = m (0 → Dec)
  if (m === 0) { y -= 1; m = 12; }
  return { year: y, month: m };
}

const shift = ({ year, month }, by) => {
  const i = year * 12 + (month - 1) + by;
  return { year: Math.floor(i / 12), month: (i % 12) + 1 };
};
const key = ({ year, month }) => `${year}-${String(month).padStart(2, "0")}`;

/** A BLS series' monthly values by "YYYY-MM" (M13 annual averages and non-numbers dropped). */
export function blsValues(series) {
  const out = {};
  for (const r of Array.isArray(series?.data) ? series.data : []) {
    const m = /^M(\d\d)$/.exec(String(r?.period ?? ""));
    const v = Number(String(r?.value ?? "").replace(/,/g, ""));
    if (!m || m[1] === "13" || !Number.isFinite(v) || String(r?.value ?? "").trim() === "") continue;
    out[`${r.year}-${m[1]}`] = v;
  }
  return out;
}

/** One BLS v1/v2 reply → { seriesId: values }. A reply that isn't REQUEST_SUCCEEDED = null (unread). */
export function blsReply(reply) {
  if (!reply || reply.status !== "REQUEST_SUCCEEDED" || !Array.isArray(reply?.Results?.series)) return null;
  const out = {};
  for (const s of reply.Results.series) if (s?.seriesID) out[s.seriesID] = blsValues(s);
  return out;
}

const round = (v, dp) => { const f = 10 ** dp; return Math.round(v * f) / f; };

/** The print for one period, as a number, or null when a needed month is missing. */
function valueAt(spec, vals, p) {
  const now = vals[key(p)];
  if (!Number.isFinite(now)) return null;
  if (spec.how === "level") return now;
  const before = vals[key(shift(p, spec.how === "pct_yy" ? -12 : -1))];
  if (!Number.isFinite(before)) return null;
  if (spec.how === "diff") return now - before;
  if (before === 0) return null;
  return (now / before - 1) * 100;
}

/** "119K", "-32K", "0.3%", "4.4%". */
export function formatPrint(v, spec) {
  if (!Number.isFinite(v)) return null;
  const r = round(v, spec.dp);
  const s = (Object.is(r, -0) ? 0 : r).toFixed(spec.dp);
  return `${s}${spec.unit}`;
}

/**
 * The actual for one release, from the publisher's values: { actual, value, period, prior } or null when the release's
 * own month isn't in the series yet (or the series wasn't read). `prior` = the month before as the publisher shows it
 * NOW (a revision is visible against the calendar's "previous"; the brief compares them, nothing else does).
 */
export function readPrint(spec, vals, at) {
  if (!spec || !vals) return null;
  const p = expectedPeriod(at);
  const v = valueAt(spec, vals, p);
  if (v == null) return null;
  const pv = valueAt(spec, vals, shift(p, -1));
  return { actual: formatPrint(v, spec), value: round(v, spec.dp), period: key(p), prior: pv == null ? null : formatPrint(pv, spec) };
}

/** The print for the period BEFORE the one a release at `at` is about ("previous" on a calendar), formatted; null when a
 *  needed month is missing. Period-based, so it is the same before and after the release lands. */
export function previousPrint(spec, vals, at) {
  if (!spec || !vals) return null;
  const v = valueAt(spec, vals, shift(expectedPeriod(at), -1));
  return v == null ? null : formatPrint(v, spec);
}

/** "0.3%" → 0.3, "119K" → 119 (units dropped; both sides of a compare are in the calendar's own unit). Null if none. */
export function parseFigure(s) {
  const m = /^\s*([+-]?\d+(?:\.\d+)?)\s*([KMB%]?)\s*$/i.exec(String(s ?? "").replace(/,/g, ""));
  return m ? { n: Number(m[1]), unit: m[2].toUpperCase(), dp: (m[1].split(".")[1] || "").length } : null;
}

/**
 * Actual vs the calendar's forecast: "above" | "below" | "in_line" | null (no forecast, or units that don't match).
 * Compared at the finer of the two precisions (both are printed figures, so equal text = in line; "0%" vs 0.3% isn't).
 */
export function versusForecast(actual, forecast) {
  const a = parseFigure(actual), f = parseFigure(forecast);
  if (!a || !f || a.unit !== f.unit) return null;
  const dp = Math.max(a.dp, f.dp);
  const av = round(a.n, dp), fv = round(f.n, dp);
  if (Math.abs(av - fv) < 1e-9) return "in_line";
  return av > fv ? "above" : "below";
}

export const VS_WORDS = Object.freeze({ above: "above forecast", below: "below forecast", in_line: "in line with forecast" });

/** Releases at the same minute = one cluster (CPI m/m, core and y/y come out together). Oldest first. */
export function clusterReleases(events) {
  const by = new Map();
  for (const e of events || []) {
    if (!e || e.kind !== "MACRO" || !Number.isFinite(Number(e.at))) continue;
    const at = Number(e.at);
    if (!by.has(at)) by.set(at, []);
    const list = by.get(at);
    if (!list.some((x) => x.title === e.title)) list.push(e);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([at, items]) => ({ at, items }));
}

/** A new stored record for a cluster (write-once; the resolver fills nulls and never rewrites a filled field). */
export function newRecord(cluster, now) {
  return {
    v: 1, at: cluster.at, createdAt: now, btc: null,
    items: cluster.items.map((e) => itemOf(e)),
  };
}
const itemOf = (e) => ({
  title: e.title, impact: e.impact || null, forecast: e.forecast || null, previous: e.previous || null,
  series: seriesFor(e.title) ? e.title : null, actual: null, value: null, period: null, prior: null, readAt: null,
});

/** Add titles the calendar shows for this minute that the record doesn't have yet; nothing is removed or rewritten. */
export function mergeItems(record, cluster) {
  const have = new Set(record.items.map((i) => i.title));
  const add = cluster.items.filter((e) => !have.has(e.title)).map(itemOf);
  return add.length ? { ...record, items: [...record.items, ...add] } : record;
}

/** Series ids still to read for a record (mapped, no actual yet, inside the resolve window, after the release). */
export function pendingSeries(record, now) {
  if (!record || now < record.at || now - record.at > RESOLVE_MAX_MS) return [];
  return record.items.filter((i) => i.series && i.actual == null).map((i) => MACRO_SERIES[i.series].id);
}

/** Fill a record's unread actuals from the publisher's values ({ seriesId: values }). Filled fields are never touched. */
export function fillActuals(record, valuesById, now) {
  let changed = false;
  const items = record.items.map((i) => {
    if (!i.series || i.actual != null) return i;
    const spec = MACRO_SERIES[i.series];
    const p = readPrint(spec, valuesById?.[spec.id], record.at);
    if (!p) return i;
    changed = true;
    return { ...i, ...p, readAt: now };
  });
  return changed ? { ...record, items } : record;
}

// ── The FOMC actual (FRED DFEDTARU) ────────────────────────────────────────────────────────────────────────────────
// The Fed's decision is the one print BLS can't give us: the new fed funds target rate. It comes from FRED's
// DFEDTARU series (the upper bound of the target in force), read by the resolver after the meeting. DFEDTARU is a
// daily series published every morning (~7:01 AM CST), so on the meeting day FRED already holds an observation dated
// the meeting day itself — with the OLD rate, published hours before the 14:00 ET announcement. That same-date
// observation is stale, not the actual: only an observation dated strictly AFTER the meeting day (the effective date
// of the new target, the day after the decision) counts. While FRED hasn't published it, the item stays "actual not
// read yet", never a wrong number. The resolver keeps polling until it lands (the 48h resolve window).

export const FOMC_ACTUAL_TITLE = "Federal Funds Rate";
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const obsVal = (o) => { const d = String(o?.date ?? ""); const v = Number(o?.value); return DAY_RE.test(d) && Number.isFinite(v) ? { date: d, value: v } : null; };

/**
 * The FOMC actual from FRED DFEDTARU observations [{ date, value }] for a meeting on `meetingDate` ("YYYY-MM-DD"):
 * { actual, value, period, prior } or null. The actual is the earliest observation dated strictly after the meeting
 * day (the new target's effective date); a same-date observation is the pre-meeting rate and is rejected. `prior` is
 * the latest observation before the meeting day (the rate in force before the decision).
 */
export function fedFundsActual(obs, meetingDate) {
  if (!DAY_RE.test(String(meetingDate ?? "")) || !Array.isArray(obs)) return null;
  const clean = obs.map(obsVal).filter(Boolean);
  const after = clean.filter((o) => o.date > meetingDate).sort((a, b) => (a.date < b.date ? -1 : 1));
  const first = after[0];
  if (!first) return null;
  const before = clean.filter((o) => o.date < meetingDate).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return {
    actual: `${first.value.toFixed(2)}%`,
    value: first.value,
    period: meetingDate,
    prior: before ? `${before.value.toFixed(2)}%` : null,
  };
}

/** The FOMC meeting day (US Eastern date) for a release time: the decision is always 14:00 ET, so its UTC date is the meeting date. */
export function meetingDateOf(at) {
  if (at == null) return null;
  const t = Number(at);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/** Does this record still need its FOMC actual (a "Federal Funds Rate" item unread, after the release, inside 48h)? */
export function pendingFed(record, now) {
  if (!record || !Number.isFinite(record.at) || now < record.at || now - record.at > RESOLVE_MAX_MS) return false;
  return (record.items || []).some((i) => i && i.title === FOMC_ACTUAL_TITLE && i.actual == null);
}

/** Fill a record's FOMC actual from FRED DFEDTARU observations. A filled actual is never rewritten; nothing filled = the same record. */
export function fillFedActual(record, obs, now) {
  if (!record || !pendingFed(record, now)) return record;
  const p = fedFundsActual(obs, meetingDateOf(record.at));
  if (!p) return record;
  return { ...record, items: record.items.map((i) => (i.title === FOMC_ACTUAL_TITLE && i.actual == null ? { ...i, ...p, readAt: now } : i)) };
}

// ── The BEA actuals: core PCE and GDP (borst 2026-12-23) ───────────────────────────────────────────────────────────
// Core PCE m/m and the ADVANCE GDP estimate are the first print of their period: the period being in BEA's table at all
// proves the release landed, so BEA's own API is read (fast). The second and third GDP estimates ("Prelim", "Final") are
// not: their quarter has been in BEA's table since the advance, so a read a second early would stamp the OLD estimate as
// the new print. Those go through FRED's vintages of real GDP (GDPC1), which date every revision: only a value for the
// quarter that FIRST appeared on the release day counts, and the growth rate is worked out from that vintage's own two
// levels (one snapshot, never two reads mixed). The GDP price index goes the same way at every estimate (GDPCTPI). No such vintage yet = "actual not read yet". Never the prior estimate.

export const CORE_PCE_SPEC = Object.freeze({ how: "pct_mm", unit: "%", dp: 1 });
const BEA_KINDS = Object.freeze({
  "Core PCE Price Index m/m": "corePce",
  "Advance GDP q/q": "gdpAdvance",
  // "GDP q/q" is the calendar's name when ForexFactory hasn't said which estimate it is: the gate is right for all three.
  "Prelim GDP q/q": "gdpVintage", "Final GDP q/q": "gdpVintage", "GDP q/q": "gdpVintage",
  "Advance GDP Price Index q/q": "gdpPrice", "Prelim GDP Price Index q/q": "gdpPrice", "Final GDP Price Index q/q": "gdpPrice", "GDP Price Index q/q": "gdpPrice",
  "Unemployment Claims": "claims",
});
/** The FRED series behind each kind that needs vintages. */
export const VINTAGE_SERIES = Object.freeze({ gdpVintage: "GDPC1", gdpPrice: "GDPCTPI" });
/** "corePce" | "gdpAdvance" (both read from BEA) | "gdpVintage" | "gdpPrice" (FRED's vintages) | "claims" (FRED ICSA) | null. */
export function beaKind(title) {
  const t = String(title ?? "").trim();
  return Object.hasOwn(BEA_KINDS, t) ? BEA_KINDS[t] : null;
}

/** Does the resolver read an actual for this title at all? Only these ever say "actual pending" on the calendar. */
export function coveredTitle(title) {
  return !!seriesFor(title) || String(title ?? "").trim() === FOMC_ACTUAL_TITLE || beaKind(title) != null;
}

/** The quarter a GDP release is about (the one before the release's own) and the quarter before that, "YYYYQn" + first day. */
export function gdpQuarters(at) {
  const d = new Date(at);
  const q = (by) => {
    const i = d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3) + by, y = Math.floor(i / 4), n = i % 4;
    return { key: `${y}Q${n + 1}`, start: `${y}-${String(n * 3 + 1).padStart(2, "0")}-01` };
  };
  return { quarter: q(-1), before: q(-2) };
}

const gdpPrint = (v, period) => ({ actual: `${v.toFixed(1)}%`, value: round(v, 1), period, prior: null });

/** The advance estimate from BEA's T10101 ({ "2026Q3": 4.3 }), or null while the quarter isn't there. */
export function gdpAdvanceActual(gdp, at) {
  const { quarter } = gdpQuarters(at);
  const v = gdp?.[quarter.key];
  return Number.isFinite(v) ? gdpPrint(v, quarter.key) : null;
}

/**
 * A GDP revision from FRED's GDPC1 vintages [{ date, value, from, to }] (`from` / `to` = the days that value was the
 * published one). The quarter's value must have FIRST appeared on the release day, or up to two days after (the 48h
 * resolve window); the quarter before is read as it stood in that same vintage. Anything else = null (fail closed).
 */
export function gdpVintageActual(obs, at) {
  if (!Array.isArray(obs) || !Number.isFinite(Number(at))) return null;
  const day = new Date(at).toISOString().slice(0, 10), last = new Date(at + RESOLVE_MAX_MS).toISOString().slice(0, 10);
  const { quarter, before } = gdpQuarters(at);
  const now = obs.filter((o) => o?.date === quarter.start && o.from >= day && o.from <= last && o.value > 0)
    .sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  if (!now) return null;
  const base = obs.find((o) => o?.date === before.start && o.from <= now.from && now.from <= o.to && o.value > 0);
  if (!base) return null;
  return gdpPrint(((now.value / base.value) ** 4 - 1) * 100, quarter.key);
}

/**
 * Weekly jobless claims from FRED's ICSA ([{ date, value }], dated by the Saturday each week ends). A release is about the
 * last Saturday before it, and that week isn't in the series until this release puts it there, so its presence is the
 * proof. The week not there yet = null, never the week before.
 */
export function claimsActual(obs, at) {
  if (!Array.isArray(obs) || !Number.isFinite(Number(at))) return null;
  const d = new Date(at), back = d.getUTCDay() + 1; // Sunday 0 → 1 day back … Saturday 6 → 7
  const week = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
  const v = Number(obs.find((o) => o?.date === week)?.value);
  return v > 0 ? { actual: `${Math.round(v / 1000)}K`, value: Math.round(v / 1000), period: week, prior: null } : null;
}

/** The BEA-family kinds a record still needs, after the release and inside 48h. */
export function pendingBea(record, now) {
  if (!record || !Number.isFinite(record.at) || now < record.at || now - record.at > RESOLVE_MAX_MS) return [];
  return [...new Set((record.items || []).filter((i) => i && i.actual == null).map((i) => beaKind(i.title)).filter(Boolean))];
}

/** Fill a record's actuals from { corePce, gdp } (BEA), `vintages` ({ gdpVintage, gdpPrice }) and `claims` (FRED); any may be null. A filled
 *  actual is never rewritten; nothing filled = the same record. */
export function fillBeaActuals(record, { corePce = null, gdp = null, vintages = null, claims = null } = {}, now) {
  if (!pendingBea(record, now).length) return record;
  let changed = false;
  const items = record.items.map((i) => {
    const kind = i.actual == null ? beaKind(i.title) : null;
    const p = kind === "corePce" ? readPrint(CORE_PCE_SPEC, corePce, record.at)
      : kind === "gdpAdvance" ? gdpAdvanceActual(gdp, record.at)
      : kind === "claims" ? claimsActual(claims, record.at)
      : kind ? gdpVintageActual(vintages?.[kind], record.at) : null;
    if (!p) return i;
    changed = true;
    return { ...i, ...p, readAt: now };
  });
  return changed ? { ...record, items } : record;
}

/** BTC's move over the 15 minutes after the release, from 1-minute bars {t, o, c}: the last close before the release
 *  (else the release minute's open) → the close of the 15th minute. Null when either bar is missing. */
export function btcMove(bars, at) {
  const by = new Map((bars || []).map((b) => [b.t, b]));
  const before = by.get(at - MIN), first = by.get(at), last = by.get(at + (BTC_MOVE_MIN - 1) * MIN);
  const from = Number(before?.c) > 0 ? Number(before.c) : Number(first?.o) > 0 ? Number(first.o) : null;
  const to = Number(last?.c) > 0 ? Number(last.c) : null;
  if (from == null || to == null) return null;
  return { from, to, pct: round((to / from - 1) * 100, 2) };
}

/** Is BTC's move due to be read (bars for the whole window exist) and still worth trying? */
export function btcDue(record, now) {
  return !!record && record.btc == null && now >= record.at + (BTC_MOVE_MIN + 1) * MIN && now - record.at <= BTC_GIVEUP_MS;
}

const price = (n) => n >= 1000 ? Math.round(n).toLocaleString("en-US") : String(round(n, 2));
/** "BTC +0.42% in the 15 min after (98,120 → 98,532)", or the not-read line. No cause is claimed. */
export function btcLine(btc, at, now) {
  if (btc && Number.isFinite(btc.pct)) {
    const s = btc.pct > 0 ? "+" : "";
    return `BTC ${s}${btc.pct.toFixed(2)}% in the 15 min after (${price(btc.from)} → ${price(btc.to)})`;
  }
  return now < at + (BTC_MOVE_MIN + 1) * MIN ? "BTC 15-min move: after the first 15 minutes" : "BTC 15-min move: not read";
}

const ms = (v) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? t : null; };
/**
 * The paper engine around a release, as counts (every registered read's run, house runs included): entries opened in
 * the 30 minutes around it, and trades open at the moment it came out. Null when no run was read. Counts only.
 */
export function paperAround(paperRuns, at) {
  const runs = Object.values(paperRuns || {}).filter((r) => r && typeof r === "object");
  if (runs.length === 0) return null;
  let entries = 0, openAt = 0;
  for (const r of runs) {
    const trades = [...(Array.isArray(r.trades) ? r.trades : []), ...(r.open ? [{ ...r.open, closedAt: null }] : [])];
    for (const t of trades) {
      const o = ms(t.openedAt), c = ms(t.closedAt);
      if (o == null) continue;
      if (Math.abs(o - at) <= PAPER_AROUND_MS) entries++;
      if (o < at && (c == null || c > at)) openAt++;
    }
  }
  return { entries, openAt };
}

export function paperLine(p) {
  if (!p) return "Paper runs: unread";
  return `Paper entries in the 30 min around release: ${p.entries} · open paper trades: ${p.openAt}`;
}

// ── The brief (borst 2026-12-04, PR 2) ────────────────────────────────────────────────────────────────────────────
// One release cluster (every print at that minute) in two or three plain sentences: what printed against the forecast
// and the previous, a prior-month revision when the publisher now shows a different number, and BTC's own 15-minute
// move. A deterministic template, no model call: every sentence is a fact read from the stored record, so the words
// can be pinned by test. The resolver writes it ONCE per set of inputs onto `macro:release:{at}` (`brief`), so a page
// load never builds one; it is rewritten only when a blank it reads from fills (an actual or the BTC move landing late).

export const BRIEF_V = 1;
export const BRIEF_ITEMS_MAX = 4;               // a longer cluster names the rest as "and N more"
export const BRIEF_ACTUAL_WAIT_MS = 2 * HOUR;   // a mapped actual not read by then: the brief is written without it

/** "Non-Farm Employment Change printed 119K, above forecast 50K (previous 22K)". */
function printClause(i) {
  const vs = versusForecast(i.actual, i.forecast);
  let c = `${i.title} printed ${i.actual}`;
  if (i.forecast) c += vs ? `, ${VS_WORDS[vs]} ${i.forecast}` : ` (forecast ${i.forecast})`;
  if (i.previous) c += ` (previous ${i.previous})`;
  return c;
}

/** "Initial Jobless Claims (forecast 220K, previous 218K)". */
function unreadClause(i) {
  const ctx = [i.forecast && `forecast ${i.forecast}`, i.previous && `previous ${i.previous}`].filter(Boolean);
  return ctx.length ? `${i.title} (${ctx.join(", ")})` : i.title;
}

const listOf = (clauses) => clauses.length > BRIEF_ITEMS_MAX
  ? `${clauses.slice(0, BRIEF_ITEMS_MAX).join("; ")}; and ${clauses.length - BRIEF_ITEMS_MAX} more`
  : clauses.join("; ");

/** The publisher's prior month differs from the calendar's previous (same unit, at the finer printed precision). */
export function revisionOf(i) {
  if (i?.actual == null || !i.prior || !i.previous) return null;
  const a = parseFigure(i.prior), b = parseFigure(i.previous);
  if (!a || !b || a.unit !== b.unit) return null;
  const dp = Math.max(a.dp, b.dp);
  return Math.abs(round(a.n, dp) - round(b.n, dp)) < 1e-9 ? null : { now: i.prior, was: i.previous };
}

/**
 * The brief's text for a stored record: 2–3 sentences, facts only. Null when there is nothing to say yet (no item).
 *   1. What printed (each read item against its forecast in neutral words, previous in brackets); items not read yet
 *      are named as such with their forecast, never a guessed number.
 *   2. Revisions, only when the publisher's prior month now differs from the calendar's previous.
 *   3. BTC's 15-minute move after the release, as measured; or that it wasn't read.
 */
export function briefText(record) {
  const items = Array.isArray(record?.items) ? record.items.filter((i) => i && i.title) : [];
  if (items.length === 0) return null;
  const read = items.filter((i) => i.actual != null), unread = items.filter((i) => i.actual == null);
  const out = [];
  if (read.length) out.push(`${listOf(read.map(printClause))}.`);
  const due = unread.filter((i) => coveredTitle(i.title)), other = unread.filter((i) => !coveredTitle(i.title));
  if (due.length) out.push(`${read.length ? "Not read yet from the publisher" : "Actual not read yet from the publisher"}: ${listOf(due.map(unreadClause))}.`);
  if (other.length) out.push(`Actual not read here: ${listOf(other.map(unreadClause))}.`);
  const revs = read.map((i) => [i, revisionOf(i)]).filter(([, r]) => r);
  if (revs.length) out.push(`Prior month revised: ${listOf(revs.map(([i, r]) => `${i.title} now ${r.now} (was ${r.was})`))}.`);
  const b = record.btc;
  if (b && Number.isFinite(b.pct)) {
    out.push(`BTC ${b.pct > 0 ? "+" : ""}${b.pct.toFixed(2)}% in the 15 min after (${price(b.from)} → ${price(b.to)}).`);
  } else out.push("BTC’s 15-min move after it was not read.");
  return out.join(" ");
}

/** The inputs a brief is built from, as one string: a changed key = a new brief, an unchanged one = keep the stored. */
export function briefKey(record) {
  const items = (record?.items || []).map((i) => [i.title, i.actual, i.forecast, i.previous, i.prior]);
  const b = record?.btc && Number.isFinite(record.btc.pct) ? [record.btc.pct, record.btc.from, record.btc.to] : null;
  return JSON.stringify([BRIEF_V, items, b]);
}

/**
 * Is the record ready for its brief? The BTC move is read or past its give-up time, and every mapped actual is read or
 * has waited BRIEF_ACTUAL_WAIT_MS. Unmapped prints never get an actual here, so they don't hold the brief back.
 */
export function briefReady(record, now) {
  if (!record || !Number.isFinite(record.at) || now < record.at) return false;
  const btcSettled = (record.btc && Number.isFinite(record.btc.pct)) || now - record.at > BTC_GIVEUP_MS;
  if (!btcSettled) return false;
  const waiting = (record.items || []).some((i) => i.actual == null && (i.series || beaKind(i.title)));
  return !waiting || now - record.at > BRIEF_ACTUAL_WAIT_MS;
}

/**
 * The brief to store on a record, or null when nothing changes (not ready, or the stored one was built from the same
 * inputs). `by` names the writer; it is always "template" (no model writes these).
 */
export function nextBrief(record, now) {
  if (!briefReady(record, now)) return null;
  const key = briefKey(record);
  if (record.brief && record.brief.key === key) return null;
  const text = briefText(record);
  return text ? { text, v: BRIEF_V, by: "template", key, at: now } : null;
}

/** The words for a blank actual: "yet" only for a title we do read. */
export const blankWords = (title) => (coveredTitle(title) ? NOT_READ : NOT_TRACKED);

/** One item's line: "0.3% · above forecast 0.2% · previous 0.4%" or "actual not read yet · forecast 0.2% · …". */
export function itemLine(i) {
  const vs = i.actual != null ? versusForecast(i.actual, i.forecast) : null;
  const parts = [i.actual != null ? i.actual : blankWords(i.title)];
  if (i.forecast) parts.push(vs ? `${VS_WORDS[vs]} ${i.forecast}` : `forecast ${i.forecast}`);
  if (i.previous) parts.push(`previous ${i.previous}`);
  return parts.join(" · ");
}

/**
 * The released view: every release in the last 18h, newest first, one entry per minute. Stored records first; a
 * calendar release the resolver hasn't recorded yet shows with its actuals not read (same id, so it updates in place).
 */
export function releasedView({ records = [], calendar = [], paperRuns = null, now = Date.now() } = {}) {
  const inWindow = (at) => at <= now && now - at <= RELEASED_WINDOW_MS;
  const byAt = new Map();
  for (const r of records || []) if (r && Number.isFinite(r.at) && inWindow(r.at)) byAt.set(r.at, r);
  for (const c of clusterReleases(calendar)) {
    if (!inWindow(c.at)) continue;
    byAt.set(c.at, byAt.has(c.at) ? mergeItems(byAt.get(c.at), c) : newRecord(c, now));
  }
  return [...byAt.values()].sort((a, b) => b.at - a.at).map((r) => {
    const items = r.items.map((i) => {
      const vs = i.actual != null ? versusForecast(i.actual, i.forecast) : null;
      return {
        title: i.title, impact: i.impact, actual: i.actual, forecast: i.forecast, previous: i.previous,
        vs, line: itemLine(i), source: sourceFor(i.title),
      };
    });
    const sources = [...new Map(items.map((i) => [i.source.url, i.source])).values()];
    const pa = paperAround(paperRuns, r.at);
    return {
      id: `macro-${r.at}`, at: r.at, impact: items.some((i) => i.impact === "High") ? "High" : items[0]?.impact ?? null,
      items, sources, btc: r.btc ?? null, btcLine: btcLine(r.btc, r.at, now), paper: pa, paperLine: paperLine(pa),
      // The stored brief only (written by the resolver once per set of inputs); null until it exists. Never built here.
      summary: typeof r.brief?.text === "string" && r.brief.text ? r.brief.text : null,
    };
  });
}

/** One Wire stream row per released cluster: same id every build, so the row updates in place as actuals land. */
export function releasedRows(view) {
  return (view || []).map((c) => {
    const titles = c.items.map((i) => i.title);
    const read = c.items.filter((i) => i.actual != null);
    return {
      id: c.id, kind: "MACRO", t: c.at, coin: null,
      title: titles.length > 3 ? `${titles.slice(0, 3).join(" · ")} +${titles.length - 3}` : titles.join(" · "),
      // Released → the actuals as they land → the stored brief once it exists (same id: the row updates in place).
      detail: c.summary ?? [
        read.length ? read.map((i) => `${i.title} ${i.actual}${i.vs ? ` (${VS_WORDS[i.vs]} ${i.forecast})` : ""}`).join(" · ") : titles.some(coveredTitle) ? NOT_READ : NOT_TRACKED,
        c.btcLine,
      ].join(" · "),
      source: c.sources.map((s) => s.name).join(", "), graded: MACRO_LINE, link: c.sources[0]?.url ?? null,
    };
  });
}

// ── The Lab card (borst 2026-12-11, "readable in 3 seconds at 360 px") ─────────────────────────────────────────────
// One release cluster as the Wire's RELEASED card draws it: a header (the release's name + how the prints sat against
// the forecast, in words from versusForecast only), one table row a print (metric · actual · est · prev), then one
// line for BTC's 15-minute move and one for the paper counts + the publisher. Each fact once: the brief (`summary`)
// stays the stream row's detail and Ask Nexus's, never repeated in the card. No colour, no cause, no direction.

const RELEASE_NAMES = Object.freeze([
  [/\bCPI\b/i, "US CPI"], [/\bPPI\b/i, "US PPI"], [/\bPCE\b/i, "US PCE"], [/\bGDP\b/i, "US GDP"],
  [/Non-Farm|Unemployment Rate|Average Hourly Earnings|Payroll/i, "US jobs report"],
  [/Federal Funds|FOMC/i, "FOMC"], [/(Jobless|Unemployment) Claims/i, "US jobless claims"], [/Retail Sales/i, "US retail sales"],
  [/JOLTS/i, "US JOLTS"], [/ISM/i, "US ISM"],
]);
const SHORT_METRIC = Object.freeze({
  "Non-Farm Employment Change": "Payrolls", "Average Hourly Earnings m/m": "Avg hourly earnings m/m",
});

/** "US CPI" for a CPI cluster; two different families = both names; nothing known = the first title. */
export function releaseName(items) {
  const names = [];
  for (const i of items || []) {
    const hit = RELEASE_NAMES.find(([re]) => re.test(String(i?.title ?? "")));
    const n = hit ? hit[1] : null;
    if (n && !names.includes(n)) names.push(n);
  }
  if (names.length === 0) return String(items?.[0]?.title ?? "US release");
  return names.length > 2 ? `${names.slice(0, 2).join(" · ")} +${names.length - 2}` : names.join(" · ");
}

/**
 * How the read prints sat against the forecast, in plain words: "In line" (every one), "Above forecast" / "Below
 * forecast" (every one the same way), "Mixed vs forecast", "No forecast" (read, but nothing to compare), "Not read yet".
 * Prints not read yet are named as a count after it. Strictly actual vs forecast: never hot / cool / strong / weak.
 */
export function releaseTone(items) {
  const list = (items || []).filter(Boolean);
  const read = list.filter((i) => i.actual != null);
  const unread = list.length - read.length;
  if (read.length === 0) return list.some((i) => coveredTitle(i.title)) ? "Not read yet" : "Not read here";
  const vs = [...new Set(read.map((i) => i.vs ?? versusForecast(i.actual, i.forecast)).filter(Boolean))];
  const word = vs.length === 0 ? "No forecast"
    : vs.length > 1 ? "Mixed vs forecast"
    : vs[0] === "in_line" ? "In line" : vs[0] === "above" ? "Above forecast" : "Below forecast";
  return unread ? `${word} · ${unread} not read` : word;
}

/** The short name of a publisher for the footer link ("BLS", "BEA", "Fed", "DOL", "ForexFactory"). */
export function sourceShort(name) {
  const s = String(name ?? "");
  if (/^BLS\b/.test(s)) return "BLS";
  if (/^BEA\b/.test(s)) return "BEA";
  if (/Federal Reserve/i.test(s)) return "Fed";
  if (/Department of Labor/i.test(s)) return "DOL";
  if (/ForexFactory/i.test(s)) return "ForexFactory";
  return s;
}

/** "BTC 15m after: -0.91% (48,478 → 48,036)"; before the window closes / never read, says which. */
export function btcCardLine(btc, at, now) {
  if (btc && Number.isFinite(btc.pct)) {
    return `BTC 15m after: ${btc.pct > 0 ? "+" : ""}${btc.pct.toFixed(2)}% (${price(btc.from)} → ${price(btc.to)})`;
  }
  return now < at + (BTC_MOVE_MIN + 1) * MIN ? "BTC 15m after: read once the 15 min close" : "BTC 15m after: not read";
}

/** "1 paper entry around release · 17 open", or "Paper runs unread". Counts only. */
export function paperCardLine(p) {
  if (!p || !Number.isFinite(p.entries) || !Number.isFinite(p.openAt)) return "Paper runs unread";
  return `${p.entries} paper ${p.entries === 1 ? "entry" : "entries"} around release · ${p.openAt} open`;
}

/**
 * The card's view of one served released cluster (releasedView's shape, as the Wire serves it). Every cell a finished
 * string; an actual not read is "not read", a forecast or previous the calendar didn't list is "—".
 */
export function releaseCard(c, now = Date.now()) {
  const items = Array.isArray(c?.items) ? c.items.filter((i) => i && i.title) : [];
  return {
    id: c?.id ?? null, at: c?.at ?? null,
    title: `${releaseName(items)} · ${releaseTone(items)}`,
    columns: ["Metric", "Actual", "Est", "Prev"],
    rows: items.map((i) => {
      const vs = i.actual != null ? (i.vs ?? versusForecast(i.actual, i.forecast)) : null;
      return {
        metric: SHORT_METRIC[i.title] ?? i.title, read: i.actual != null,
        actual: i.actual != null ? String(i.actual) : "not read",
        est: i.forecast ? String(i.forecast) : "—", prev: i.previous ? String(i.previous) : "—",
        vs, vsWords: vs ? VS_WORDS[vs] : null,
      };
    }),
    btcLine: btcCardLine(c?.btc ?? null, Number(c?.at), now),
    paperLine: paperCardLine(c?.paper ?? null),
    sources: (Array.isArray(c?.sources) ? c.sources : []).filter((s) => s && /^https?:\/\//.test(String(s.url))).map((s) => ({ name: sourceShort(s.name), full: s.name, url: s.url })),
  };
}
