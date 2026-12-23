// The macro calendar from the official sources (borst 2026-12-04). Keyed sources first, ForexFactory fills the gaps:
//   FRED (St. Louis Fed) = the release DATES: BLS (jobs, CPI, PPI, JOLTS), BEA (GDP, personal income + PCE), Census
//     (retail sales), DOL (jobless claims) and the Fed (FOMC). FRED gives a date, not a time; each release's time is the
//     publisher's standing time (08:30 ET for the data releases, 14:00 ET for the FOMC, 10:00 ET for JOLTS), set in UTC by
//     the US daylight-saving rule.
//   BLS v2 = the official "previous" for the BLS series macroPrints maps (by period: the month before the one the
//     release is about, so it is the same before and after the print).
//   BEA = the official "previous" for GDP q/q (annualized, NIPA T10101) and core PCE m/m (from the T20804 index).
//   FRED DFEDTARU = the upper bound of the fed funds target in force before an FOMC day, set on ForexFactory's
//     "Federal Funds Rate" row. The FOMC's DATES are not read from FRED: its "FOMC Press Release" release carries a
//     date every day (the daily target series), which put an FOMC decision on every day live (2026-12-04).
//   The Fed's own FOMC calendar page (federalreserve.gov, no key) = the meeting DATES (`fomcMeetingDates`): the
//     decision at 14:00 ET on each scheduled meeting's last day. A page that doesn't read as a schedule (a year with 0
//     or > 10 meetings, two meetings < 14 days apart, a bad date) = unread, and ForexFactory's row stays (`fomcRows`).
//   A release FRED dates more often than it can happen (`maxDates` in the 16-day window) is dropped whole: FF fills.
// A keyed row carries ForexFactory's own title (macroPrints maps by it) and FF's forecast + impact when FF lists the
// same release (same title rule, within 12 hours); an FF row that matches a keyed one is dropped, never doubled. FF rows
// with no keyed twin stay (ISM, sentiment, the rest). Rows come out in the ForexFactory shape macroEvents reads.
// Pure, tested; the worker reads the sources (routes-events.mjs). No key ever enters this module.

import { seriesFor, previousPrint, CORE_PCE_SPEC } from "./macroPrints.mjs";

const HOUR = 3_600_000;
export const MATCH_WINDOW_MS = 12 * HOUR;

export const OFFICIAL_SOURCES = Object.freeze({
  fred: { name: "FRED release calendar (St. Louis Fed)", url: "https://fred.stlouisfed.org/releases/calendar" },
  bls: { name: "BLS public data API", url: "https://www.bls.gov/developers/" },
  bea: { name: "BEA data API", url: "https://apps.bea.gov/api/" },
  fed: { name: "Federal Reserve FOMC calendar", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" },
});

const exact = (t) => new RegExp(`^${t.replace(/[/.*+?^${}()|[\]\\]/g, "\\$&")}$`);
const row = (title, impact, prev = null, ff = exact(title)) => Object.freeze({ title, impact, prev, ff });

/**
 * FRED release → our rows. `id` is FRED's release id; `name` must match the release_name FRED sends with it (a wrong id
 * is skipped, never mislabelled). `et` = the publisher's standing release time, US Eastern.
 */
export const OFFICIAL_RELEASES = Object.freeze([
  { id: 50, name: /^employment situation$/i, et: [8, 30], rows: [
    row("Non-Farm Employment Change", "High", { from: "bls" }),
    row("Unemployment Rate", "High", { from: "bls" }),
    row("Average Hourly Earnings m/m", "High", { from: "bls" }),
  ] },
  { id: 10, name: /^consumer price index$/i, et: [8, 30], rows: [
    row("CPI m/m", "High", { from: "bls" }),
    row("Core CPI m/m", "High", { from: "bls" }),
    row("CPI y/y", "High", { from: "bls" }),
  ] },
  { id: 46, name: /^producer price index$/i, et: [8, 30], rows: [row("PPI m/m", "High"), row("Core PPI m/m", "High")] },
  { id: 53, name: /^gross domestic product$/i, et: [8, 30], rows: [
    row("GDP q/q", "High", { from: "bea", what: "gdp" }, /^(Advance |Prelim |Final )?GDP q\/q$/),
  ] },
  { id: 54, name: /^personal income and outlays$/i, et: [8, 30], rows: [
    row("Core PCE Price Index m/m", "High", { from: "bea", what: "corePce" }),
    row("Personal Income m/m", "Medium"),
    row("Personal Spending m/m", "Medium"),
  ] },
  { id: 9, name: /retail and food services/i, et: [8, 30], rows: [row("Retail Sales m/m", "High"), row("Core Retail Sales m/m", "High")] },
  { id: 180, name: /unemployment insurance weekly claims/i, et: [8, 30], maxDates: 3, rows: [row("Unemployment Claims", "Medium")] },
  { id: 192, name: /job openings and labor turnover/i, et: [10, 0], rows: [row("JOLTS Job Openings", "Medium")] },
]);
const BY_ID = new Map(OFFICIAL_RELEASES.map((r) => [r.id, r]));
export const OFFICIAL_RELEASE_IDS = Object.freeze(OFFICIAL_RELEASES.map((r) => r.id));
/** Monthly / quarterly releases land at most once in the 16-day window (2 allows a reschedule); claims weekly. */
export const DEFAULT_MAX_DATES = 2;

// ── Time ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const nthSunday = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)); const first = (7 - d.getUTCDay()) % 7; return 1 + first + 7 * (n - 1); };
/** Is a US-Eastern calendar date inside daylight time (2nd Sunday of March → 1st Sunday of November)? */
export function usDst(y, m1, d) {
  const m = m1 - 1;
  if (m < 2 || m > 10) return false;
  if (m > 2 && m < 10) return true;
  if (m === 2) return d >= nthSunday(y, 2, 2);
  return d < nthSunday(y, 10, 1);
}
/** "2026-12-10" + [8, 30] US Eastern → UTC ms. Null on a malformed date. */
export function etToUtc(date, [hh, mm]) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ""));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return Date.UTC(y, mo - 1, d, hh + (usDst(y, mo, d) ? 4 : 5), mm);
}

// ── Parsers (each = null when the reply isn't what the source sends) ────────────────────────────────────────────────
/** FRED fred/releases/dates page → { rows: [{ id, name, date }], count } for OUR releases only. */
export function fredReleaseDates(reply) {
  if (!reply || !Array.isArray(reply.release_dates)) return null;
  const rows = [];
  for (const r of reply.release_dates) {
    const id = Number(r?.release_id), rel = BY_ID.get(id);
    if (!rel || !/^\d{4}-\d{2}-\d{2}$/.test(String(r?.date ?? ""))) continue;
    if (r.release_name != null && !rel.name.test(String(r.release_name))) continue; // id ≠ name: skipped, never mislabelled
    rows.push({ id, name: String(r.release_name ?? ""), date: r.date });
  }
  const last = reply.release_dates.length ? String(reply.release_dates[reply.release_dates.length - 1]?.date ?? "") : "";
  return { rows, count: Number(reply.count) || 0, got: reply.release_dates.length, last };
}

/** FRED series/observations → [{ date, value }] (missing "." values dropped). */
export function fredObservations(reply) {
  if (!reply || !Array.isArray(reply.observations)) return null;
  return reply.observations
    .map((o) => ({ date: String(o?.date ?? ""), value: Number(o?.value) }))
    .filter((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.date) && Number.isFinite(o.value) && String(o.value) !== "");
}

/** FRED series/observations over a real-time range → [{ date, value, from, to }]: one row per value a period has had,
 *  `from` / `to` = the days it was the published one. Null when it isn't a FRED reply. */
export function fredVintages(reply) {
  if (!reply || !Array.isArray(reply.observations)) return null;
  const day = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ""));
  return reply.observations
    .map((o) => ({ date: o?.date, value: num(o?.value), from: o?.realtime_start, to: o?.realtime_end }))
    .filter((o) => day(o.date) && day(o.from) && day(o.to) && o.value != null);
}

/** BEA GetData reply → { data } or { err } (BEA answers errors with HTTP 200 and an Error block). */
export function beaData(reply) {
  const api = reply?.BEAAPI;
  if (!api) return { err: "not a BEA reply" };
  const e = api.Results?.Error ?? api.Error;
  if (e) { const code = String(e.APIErrorCode ?? e.ErrorCode ?? ""); return { err: /^\d{1,4}$/.test(code) ? `bea error ${code}` : "bea error" }; }
  const data = api.Results?.Data;
  return Array.isArray(data) ? { data } : { err: "no data" };
}
const num = (v) => { const n = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null; };
/** T10101 rows → { "2026Q3": 4.3 } (line 1, real GDP, percent change at an annual rate). */
export function beaGdp(data) {
  const out = {};
  for (const r of data ?? []) {
    if (String(r?.LineNumber) !== "1" && !/^gross domestic product$/i.test(String(r?.LineDescription ?? "").trim())) continue;
    const v = num(r?.DataValue);
    if (/^\d{4}Q[1-4]$/.test(String(r?.TimePeriod)) && v != null) out[r.TimePeriod] = v;
  }
  return out;
}
/** T20804 rows → { "2026-09": index } for "PCE excluding food and energy" (the table also carries a "Market-based PCE
 *  excluding food and energy" line, a different index: never read). */
export function beaCorePce(data) {
  const out = {};
  for (const r of data ?? []) {
    const line = String(r?.LineDescription ?? "");
    if (!/excluding food and energy/i.test(line) || /market-based/i.test(line)) continue;
    const m = /^(\d{4})M(\d\d)$/.exec(String(r?.TimePeriod ?? "")), v = num(r?.DataValue);
    if (m && v != null) out[`${m[1]}-${m[2]}`] = v;
  }
  return out;
}

// ── Previous values ─────────────────────────────────────────────────────────────────────────────────────────────────
const qKey = (y, q) => `${y}Q${q}`;
const qShift = (y, q, by) => { const i = y * 4 + (q - 1) + by; return [Math.floor(i / 4), (i % 4) + 1]; };

/**
 * GDP q/q "previous". A release covers the quarter before its own; if that quarter is already in BEA's data (the second
 * or third estimate) the previous is its current estimate, else (the advance) the quarter before. Only from data read
 * BEFORE the release (a copy read after it may hold the new print as "previous"), else null and FF's stays.
 */
export function gdpPrevious(gdp, at, readAt) {
  if (!gdp || !(readAt < at)) return null;
  const d = new Date(at);
  const [cy, cq] = qShift(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) + 1, -1);
  const v = gdp[qKey(cy, cq)] ?? gdp[qKey(...qShift(cy, cq, -1))];
  return Number.isFinite(v) ? `${v.toFixed(1)}%` : null;
}
/** The fed funds upper bound in force before the FOMC day. */
export function fedPrevious(obs, date) {
  const before = (obs ?? []).filter((o) => o.date < date).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  return before ? `${before.value.toFixed(2)}%` : null;
}

function previousFor(spec, at, date, src) {
  if (!spec) return null;
  if (spec.from === "bls") { const s = seriesFor(spec.title); return s && src.bls?.[s.id] ? previousPrint(s, src.bls[s.id], at) : null; }
  if (spec.from === "bea" && spec.what === "gdp") return gdpPrevious(src.bea?.gdp, at, src.beaAt);
  if (spec.from === "bea" && spec.what === "corePce") return src.bea?.corePce ? previousPrint(CORE_PCE_SPEC, src.bea.corePce, at) : null;
  return null;
}

/**
 * FRED dates (+ BLS / BEA / fed values, any may be null) → ForexFactory-shaped rows:
 * { title, country: "USD", date (ISO), impact, forecast: null, previous, keyed: true }. Null dates = null (unread).
 */
export function officialRows(dates, { bls = null, bea = null, beaAt = null } = {}) {
  if (!Array.isArray(dates)) return null;
  const days = new Map();
  for (const d of dates) { if (!days.has(d?.id)) days.set(d?.id, new Set()); days.get(d?.id).add(d?.date); }
  const out = [], seen = new Set();
  for (const d of dates) {
    const rel = BY_ID.get(d?.id);
    if (rel && days.get(d.id).size > (rel.maxDates ?? DEFAULT_MAX_DATES)) continue; // not a real release schedule
    const at = rel ? etToUtc(d.date, rel.et) : null;
    if (at == null) continue;
    for (const r of rel.rows) {
      const k = `${at}|${r.title}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const spec = r.prev ? { ...r.prev, title: r.title } : null;
      out.push({ title: r.title, country: "USD", date: new Date(at).toISOString(), impact: r.impact, forecast: null,
        previous: previousFor(spec, at, d.date, { bls, bea, beaAt }), keyed: true });
    }
  }
  return out;
}

// ── FOMC (the Fed's own calendar page) ──────────────────────────────────────────────────────────────────────────────
export const FOMC_TITLE = "Federal Funds Rate";
export const FOMC_ET = Object.freeze([14, 0]);
export const FOMC_MAX_PER_YEAR = 10;   // 8 scheduled a year; more = the page didn't read as a schedule
export const FOMC_MIN_GAP_DAYS = 14;   // scheduled meetings sit ~6 weeks apart
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthIdx = (w) => { const t = String(w ?? "").trim().toLowerCase(); if (t.length < 3) return -1; return MONTHS.findIndex((m) => m.startsWith(t.slice(0, 3)) && m.startsWith(t)); };
const textOf = (html) => String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const pad = (n) => String(n).padStart(2, "0");

/**
 * One meeting's month + date cells → its last day "YYYY-MM-DD", or null when it isn't a scheduled meeting we can date:
 * "January" + "27-28" → Jan 28; "17-18*" (SEP) → the 18th; "Apr/May" + "30-1" → May 1; "October" + "31-1" → Nov 1;
 * "(notation vote)", "(unscheduled)", "cancelled" or anything unreadable → null (skipped, not counted).
 */
export function fomcMeetingDay(year, monthText, dateText) {
  const dt = String(dateText ?? "").replace(/\*/g, "").trim();
  if (/notation|unscheduled|cancel|conference call/i.test(dt) || /notation|unscheduled/i.test(String(monthText ?? ""))) return null;
  const parts = String(monthText ?? "").split("/").map(monthIdx);
  if (!parts.length || parts.some((m) => m < 0)) return null;
  const dm = /^(\d{1,2})(?:\s*[-\u2013]\s*(\d{1,2}))?$/.exec(dt);
  if (!dm) return null;
  const d1 = +dm[1], d2 = dm[2] != null ? +dm[2] : d1;
  let m = parts[parts.length - 1];
  if (parts.length === 1 && d2 < d1) m += 1;          // "31-1" under one month name runs into the next
  if (parts.length > 1 && d2 >= d1) m = parts[0];     // "Apr/May" + "28-29" (shouldn't happen): stay in the first
  let y = +year;
  if (m > 11) { m = 0; y += 1; }
  const t = Date.UTC(y, m, d2);
  if (!Number.isFinite(t) || new Date(t).getUTCDate() !== d2) return null; // Feb 31 etc.
  return `${y}-${pad(m + 1)}-${pad(d2)}`;
}

/**
 * The Fed's FOMC calendar page (HTML) → the scheduled meetings' last days, ["2026-12-09", …] sorted, or null when the
 * page doesn't read as a schedule. Year panels are found by their "<year> FOMC Meetings" heading; inside each, the
 * `fomc-meeting__month` / `fomc-meeting__date` cells are paired in order. Only `years` (default: the year of `now` and
 * the next) are checked and returned; a checked year that is present must hold 1..10 meetings, ≥ 14 days apart.
 */
export function fomcMeetingDates(html, { now = Date.now(), years } = {}) {
  if (typeof html !== "string" || html.length < 200) return null;
  const y0 = new Date(now).getUTCFullYear();
  const want = new Set((years ?? [y0, y0 + 1]).map(Number));
  const heads = [...html.matchAll(/(\d{4})\s+FOMC\s+Meetings/gi)];
  const out = [];
  let sawThisYear = false;
  for (let i = 0; i < heads.length; i++) {
    const year = +heads[i][1];
    if (!want.has(year)) continue;
    const body = html.slice(heads[i].index, i + 1 < heads.length ? heads[i + 1].index : html.length);
    const months = [...body.matchAll(/class="[^"]*fomc-meeting__month[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)].map((m) => textOf(m[1]));
    const dates = [...body.matchAll(/class="[^"]*fomc-meeting__date[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)].map((m) => textOf(m[1]));
    if (!months.length || months.length !== dates.length) return null;
    const days = months.map((m, j) => fomcMeetingDay(year, m, dates[j])).filter(Boolean);
    if (days.length < 1 || days.length > FOMC_MAX_PER_YEAR) return null;
    const sorted = [...new Set(days)].sort();
    for (let j = 1; j < sorted.length; j++) {
      if ((Date.parse(sorted[j]) - Date.parse(sorted[j - 1])) / 86_400_000 < FOMC_MIN_GAP_DAYS) return null;
    }
    if (year === y0) sawThisYear = true;
    out.push(...sorted);
  }
  if (!sawThisYear) return null; // the page always carries the current year: without it, it isn't the page we know
  return [...new Set(out)].sort();
}

/**
 * Meeting days → ForexFactory-shaped "Federal Funds Rate" rows at 14:00 ET, from `from` to `until` (YYYY-MM-DD,
 * inclusive), previous = the fed funds upper bound in force before the day (FRED DFEDTARU, `fed`; null = FF's).
 * Null days = null (unread: FF's own row stays).
 */
export function fomcRows(days, { fed = null, from = null, until = null } = {}) {
  if (!Array.isArray(days)) return null;
  const out = [];
  for (const d of days) {
    if ((from && d < from) || (until && d > until)) continue;
    const at = etToUtc(d, FOMC_ET);
    if (at == null) continue;
    out.push({ title: FOMC_TITLE, country: "USD", date: new Date(at).toISOString(), impact: "High", forecast: null,
      previous: fed ? fedPrevious(fed, d) : null, keyed: true });
  }
  return out;
}

const FF_RULE = new Map([...OFFICIAL_RELEASES.flatMap((rel) => rel.rows.map((r) => [r.title, r.ff])), [FOMC_TITLE, exact(FOMC_TITLE)]]);
const atOf = (r) => { const t = Date.parse(String(r?.date ?? "")); return Number.isFinite(t) ? t : null; };

/**
 * Keyed rows first, ForexFactory fills the gaps. An FF row is the same release as a keyed row when its title passes the
 * keyed row's rule and it is within 12 hours: then the keyed row keeps its official time and previous and takes FF's
 * title, impact, forecast (and FF's previous only if the official one is unread); the FF row is dropped. Each row is
 * used once. Unmatched FF rows pass through untouched. Either side may be null (unread); both null = null.
 */
export function mergeOfficial(keyed, ff, { fed = null } = {}) {
  if (!Array.isArray(keyed) && !Array.isArray(ff)) return null;
  const ffRows = Array.isArray(ff) ? ff : [];
  const used = new Set();
  const out = [];
  for (const k of Array.isArray(keyed) ? keyed : []) {
    const rule = FF_RULE.get(k.title), at = atOf(k);
    let best = -1, gap = Infinity;
    if (rule && at != null) {
      ffRows.forEach((f, i) => {
        if (used.has(i) || String(f?.country ?? "").trim() !== "USD" || !rule.test(String(f?.title ?? "").trim())) return;
        const t = atOf(f);
        if (t == null || Math.abs(t - at) > MATCH_WINDOW_MS || Math.abs(t - at) >= gap) return;
        best = i; gap = Math.abs(t - at);
      });
    }
    if (best < 0) { out.push(k); continue; }
    used.add(best);
    const f = ffRows[best];
    out.push({ ...k, title: String(f.title).trim(), impact: String(f.impact ?? "").trim() || k.impact,
      forecast: f.forecast ?? null, previous: k.previous ?? f.previous ?? null });
  }
  ffRows.forEach((f, i) => {
    if (used.has(i)) return;
    // FF's fed funds row gets the target in force before the meeting day (its date's own US-Eastern day) from FRED.
    const day = String(f?.date ?? "").slice(0, 10);
    const prev = fed && String(f?.title ?? "").trim() === "Federal Funds Rate" && /^\d{4}-\d{2}-\d{2}$/.test(day) ? fedPrevious(fed, day) : null;
    out.push(prev ? { ...f, previous: prev } : f);
  });
  return out;
}

/** Removes every occurrence of each secret (raw and URL-encoded) from a string. Short or empty secrets are ignored. */
export function redact(s, secrets = []) {
  if (s == null) return s;
  let out = String(s);
  for (const k of secrets) {
    if (typeof k !== "string" || k.trim().length < 4) continue;
    for (const form of new Set([k, k.trim(), encodeURIComponent(k.trim())])) out = out.split(form).join("[key]");
  }
  return out;
}

