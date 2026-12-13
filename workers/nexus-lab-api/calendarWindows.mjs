// ── Calendar windows · a registered conditioner study (docs/research/macro-weekend-prereg.md, signed by borst 2026-12-13) ─
// Two candidate market filters, graded before either may get a switch: "a breaker rule is a read, graded first"
// (CLAUDE.md, Agent · Circuit breakers: market filters such as the macro window and weekends are NOT breakers; each is a
// read, graded by its own pre-registered study before any switch ships). This file holds the two fixed labels and the
// study's numbers; it fires nothing, gates nothing, and no worker that trades imports it (calendarStudy.test.mjs).
//
//   macro_window   an event lands from 15 min before to 30 min after a HIGH-impact US release on /intel/calendar: the
//                  Lab regime's own Macro rule (REGIME_RULES in app/lib/regimeLine.mjs, read here, never copied). The
//                  releases come from the same calendar (FRED / BLS / BEA / the Fed's page / ForexFactory, merged by
//                  routes-events.mjs); nothing is typed in by hand. Because /intel/calendar only keeps a release for 6h
//                  after it, the */5 job logs each high-impact release once it is out, with the hours its reads covered
//                  (macroLog.mjs). An event in hours the log didn't cover is UNLABELLED, never "out of the window".
//   weekend_hours  an event lands from Friday 21:00 UTC (inclusive) to Sunday 21:00 UTC (exclusive): the US cash close
//                  to the futures reopen, by the clock, no holiday table.
//
// Events are stamped at their decision close (t, ms), as every scoreboard read; the label reads only t and the calendar.
import { REGIME_RULES } from "../../app/lib/regimeLine.mjs";
import { PAST_KEEP_MS } from "../../app/lib/eventsCalendar.mjs";

const MIN = 60_000;
const H = 3_600_000;
const DAY = 24 * H;

/** The study's numbers (pinned to the page by calendarStudy.test.mjs). A change = a new dated page, never an edit. */
export const CALENDAR_STUDY = Object.freeze({
  name: "calendar_windows",
  // Signed by borst 2026-12-13; counts from the next 00:00 UTC, six months to the limit.
  signature: "signed",
  from: "2026-12-14T00:00:00Z",
  limit: "2027-06-14T00:00:00Z",
  // The trend gate's 13 reads, word for word (the trend gate's TREND_GATE_STUDY.reads, test-pinned equal): their events
  // are already built once a scoreboard rebuild for the stress and trend studies, so this study adds no event build.
  reads: Object.freeze([
    "rsi_reset_deep", "level_reclaim", "oi_div_reversal", "session_momentum", "confluence_follow", "oi_div_reversal_4h",
    "oi_coil_break", "session_fade", "level_reclaim_tight", "spot_absorb", "btc_lead_lag", "funding_basis_split",
    "smart_consensus_2x",
  ]),
  macro: Object.freeze({
    beforeMin: REGIME_RULES.macroBeforeMin, afterMin: REGIME_RULES.macroAfterMin, impact: REGIME_RULES.macroImpact,
    // One pooled population across the 13 reads: one hourly stamp falls in each 45-minute window, so a single read
    // would see one or two events in a window a month. One test, no family.
    population: "POOLED",
    minEach: 30, minSmallAtLimit: 20, shifts: 1000, minShiftDays: 7, seed: 20261213,
  }),
  weekend: Object.freeze({
    // Friday = 5, Sunday = 0 (Date.getUTCDay); [Fri 21:00, Sun 21:00) UTC.
    startDay: 5, startHour: 21, endDay: 0, endHour: 21,
    population: "PER_READ",
    // The null moves the 48-hour block round the week: a whole-hour phase in [24h, 144h], at least a day from the
    // real phase both ways round the week (a phase of 0 or 168 is the weekend itself).
    minEach: 30, minSmallAtLimit: 20, shifts: 1000, minPhaseH: 24, seed: 20261214,
  }),
  alpha: 0.05,
});

// ── weekend_hours ────────────────────────────────────────────────────────────────────────────────────────────────────
const minuteOfWeek = (t) => { const d = new Date(t); return d.getUTCDay() * 1440 + d.getUTCHours() * 60 + d.getUTCMinutes(); };

/** True from Friday 21:00 UTC (inclusive) to Sunday 21:00 UTC (exclusive). Non-finite t = null. */
export function inWeekend(t, w = CALENDAR_STUDY.weekend) {
  if (!Number.isFinite(t)) return null;
  const m = minuteOfWeek(t);
  const start = w.startDay * 1440 + w.startHour * 60;
  const end = w.endDay * 1440 + w.endHour * 60;
  return start <= end ? m >= start && m < end : m >= start || m < end; // the block wraps Saturday → Sunday
}

/** "IN" / "OUT" for an event's weekend label, the block moved forward `phaseH` hours (0 = the real weekend). */
export function weekendLabel(t, phaseH = 0) {
  const v = inWeekend(t - phaseH * H);
  return v == null ? null : v ? "IN" : "OUT";
}

// ── macro_window ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The high-impact US releases in /intel/calendar rows: [{ at, title }] sorted. regime.highImpactMacro's filter, pinned equal. */
export function highImpactReleases(events, m = CALENDAR_STUDY.macro) {
  if (!Array.isArray(events)) return null;
  return events
    .filter((e) => e && e.kind === "MACRO" && e.impact === m.impact && Number.isFinite(Number(e.at)))
    .map((e) => ({ at: Number(e.at), title: String(e.title || "") }))
    .sort((a, b) => a.at - b.at);
}

/** Index of the first release at or after x in a sorted list (binary search). */
function firstAtOrAfter(ats, x) {
  let lo = 0, hi = ats.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ats[mid] < x) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * True when t falls from beforeMin before to afterMin after some release (both ends inclusive: regime.macroAt's rule).
 * `ats` = the release times, sorted.
 */
export function inMacroWindow(t, ats, m = CALENDAR_STUDY.macro) {
  const i = firstAtOrAfter(ats, t - m.afterMin * MIN); // a release at or after t − 30m …
  return i < ats.length && ats[i] <= t + m.beforeMin * MIN; // … and at or before t + 15m
}

/** Whether the log saw every release that could put t in a window: [t − afterMin, t + beforeMin] inside one covered span. */
export function macroCovered(t, covered, m = CALENDAR_STUDY.macro) {
  const lo = t - m.afterMin * MIN, hi = t + m.beforeMin * MIN;
  return (covered || []).some(([a, b]) => a <= lo && hi <= b);
}

/** "IN" / "OUT" / null (the log didn't cover t) for an event at t. */
export function macroLabel(t, log) {
  if (!Number.isFinite(t) || !macroCovered(t, log?.covered)) return null;
  return inMacroWindow(t, log.ats) ? "IN" : "OUT";
}

// ── the release log (written by macroLog.mjs on the */5 cron) ────────────────────────────────────────────────────────
// One /intel/calendar read that has its macro rows (no "macro" in `unread`) at time r lists every release from r − 6h on
// (eventsCalendar PAST_KEEP_MS), so it covers [r − 6h + margin, r]. A release is logged once it is out (at ≤ r).
export const LOG_MARGIN_MS = 10 * MIN; // never at the edge of the calendar's 6h window
export const MACRO_LOG_KEEP_MS = 400 * DAY; // the study's limit is ~6 months out; the log keeps a year and a month

/** Merge [a, b] spans that touch or overlap; sorted. */
export function mergeSpans(spans) {
  const s = [...spans].filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a <= b).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/** An empty log. */
export const emptyMacroLog = () => ({ v: 1, startedAt: null, lastRead: null, releases: [], covered: [] });

/**
 * One calendar read folded into the log. Pure. `reply` = the /intel/calendar body. An unread macro calendar changes
 * nothing (the hours it would have covered stay uncovered). Returns { log, changed, added }.
 */
export function foldCalendarRead(log, reply, now) {
  const base = log && Array.isArray(log.releases) && Array.isArray(log.covered) ? log : emptyMacroLog();
  const unread = Array.isArray(reply?.unread) ? reply.unread : [];
  const rel = highImpactReleases(reply?.events);
  if (rel == null || unread.includes("macro") || !Number.isFinite(now)) return { log: base, changed: false, added: 0 };
  const seen = new Set(base.releases.map((r) => `${r.at}|${r.title}`));
  const fresh = rel.filter((r) => r.at <= now && r.at >= now - PAST_KEEP_MS && !seen.has(`${r.at}|${r.title}`));
  const keepFrom = now - MACRO_LOG_KEEP_MS;
  const releases = [...base.releases, ...fresh].filter((r) => r.at >= keepFrom).sort((a, b) => a.at - b.at || (a.title < b.title ? -1 : 1));
  const covered = mergeSpans([...base.covered.map(([a, b]) => [a, b]), [now - PAST_KEEP_MS + LOG_MARGIN_MS, now]])
    .filter(([, b]) => b >= keepFrom);
  return {
    log: { v: 1, startedAt: base.startedAt ?? now, lastRead: now, releases, covered },
    changed: true, added: fresh.length,
  };
}

/** The log as the judge reads it: sorted release times + covered spans. null in = null out (unread). */
export function macroIndex(log) {
  if (!log || !Array.isArray(log.releases) || !Array.isArray(log.covered)) return null;
  const ats = [...new Set(log.releases.map((r) => Number(r.at)).filter(Number.isFinite))].sort((a, b) => a - b);
  return { ats, covered: mergeSpans(log.covered), startedAt: log.startedAt ?? null, lastRead: log.lastRead ?? null };
}

/**
 * The stretches of [from, to] the log never covered, merged and sorted ([a, b] ms pairs). Pure. A stretch here is hours
 * whose events stay UNLABELLED for good: /intel/calendar had already forgotten any release in it by the time the log
 * read again (the five-minute job stalled, or the macro calendar was unread, for more than 6h − LOG_MARGIN_MS).
 */
export function uncoveredSpans(covered, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return [];
  const out = [];
  let cur = from;
  for (const [a, b] of mergeSpans(covered || [])) {
    if (b <= cur) continue;
    if (a >= to) break;
    if (a > cur) out.push([cur, Math.min(a, to)]);
    cur = Math.max(cur, b);
    if (cur >= to) break;
  }
  if (cur < to) out.push([cur, to]);
  return out;
}
