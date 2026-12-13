// The calendar-windows study's labels and release log (calendarWindows.mjs). Run: node --test calendarWindows.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  CALENDAR_STUDY, inWeekend, weekendLabel, highImpactReleases, inMacroWindow, macroCovered, macroLabel,
  foldCalendarRead, emptyMacroLog, macroIndex, mergeSpans, LOG_MARGIN_MS,
} from "./calendarWindows.mjs";
import { highImpactMacro, macroAt } from "./regime.mjs";
import { REGIME_RULES } from "../../app/lib/regimeLine.mjs";
import { PAST_KEEP_MS } from "../../app/lib/eventsCalendar.mjs";

const MIN = 60_000, H = 3_600_000;
const at = (iso) => Date.parse(iso);

test("weekend: Fri 21:00 UTC in, Sun 21:00 UTC out, by the minute", () => {
  // 2026-12-11 is a Friday, 2026-12-13 a Sunday
  assert.equal(new Date(at("2026-12-11T00:00:00Z")).getUTCDay(), 5);
  assert.equal(inWeekend(at("2026-12-11T20:59:00Z")), false);
  assert.equal(inWeekend(at("2026-12-11T20:59:59.999Z")), false);
  assert.equal(inWeekend(at("2026-12-11T21:00:00Z")), true);
  assert.equal(inWeekend(at("2026-12-12T00:00:00Z")), true);   // Saturday midnight
  assert.equal(inWeekend(at("2026-12-12T13:00:00Z")), true);
  assert.equal(inWeekend(at("2026-12-13T00:00:00Z")), true);   // Sunday midnight
  assert.equal(inWeekend(at("2026-12-13T20:59:00Z")), true);
  assert.equal(inWeekend(at("2026-12-13T21:00:00Z")), false);
  assert.equal(inWeekend(at("2026-12-14T09:00:00Z")), false);  // Monday
  assert.equal(inWeekend(at("2026-12-10T22:00:00Z")), false);  // Thursday night
  assert.equal(inWeekend(NaN), null);
});

test("weekend: exactly 48 of the week's 168 hours; a phase moves the block forward", () => {
  const mon = at("2026-12-07T00:00:00Z");
  let n = 0;
  for (let h = 0; h < 168; h++) if (inWeekend(mon + h * H)) n++;
  assert.equal(n, 48);
  // with the block moved 24h forward, Sunday 21:00 → Monday 21:00 is IN and Friday 22:00 is OUT
  assert.equal(weekendLabel(at("2026-12-14T20:00:00Z"), 24), "IN");
  assert.equal(weekendLabel(at("2026-12-11T22:00:00Z"), 24), "OUT");
  assert.equal(weekendLabel(at("2026-12-11T22:00:00Z"), 0), "IN");
  assert.equal(weekendLabel(at("2026-12-11T22:00:00Z"), 168), "IN"); // a full week = the weekend itself
});

test("macro: the regime's own window and filter, read from one place", () => {
  assert.equal(CALENDAR_STUDY.macro.beforeMin, REGIME_RULES.macroBeforeMin);
  assert.equal(CALENDAR_STUDY.macro.afterMin, REGIME_RULES.macroAfterMin);
  assert.equal(CALENDAR_STUDY.macro.impact, REGIME_RULES.macroImpact);
  const rows = [
    { kind: "MACRO", impact: "High", at: at("2026-12-10T13:30:00Z"), title: "CPI m/m" },
    { kind: "MACRO", impact: "Medium", at: at("2026-12-10T15:00:00Z"), title: "Something" },
    { kind: "MARKET", impact: "High", at: at("2026-12-10T16:00:00Z"), title: "A market" },
    { kind: "MACRO", impact: "High", at: at("2026-12-09T19:00:00Z"), title: "Federal Funds Rate" },
    { kind: "MACRO", impact: "High", at: "nope", title: "bad" },
  ];
  assert.deepEqual(highImpactReleases(rows), highImpactMacro(rows));
  assert.equal(highImpactReleases(null), null);
  // window membership equals regime.macroAt on every minute across two days
  const rel = highImpactReleases(rows);
  const ats = rel.map((r) => r.at);
  for (let t = at("2026-12-09T12:00:00Z"); t < at("2026-12-11T00:00:00Z"); t += MIN) {
    assert.equal(inMacroWindow(t, ats), macroAt(t, rel).state === "ACTIVE", new Date(t).toISOString());
  }
});

test("macro: boundaries around a 13:30 UTC print (15 min before to 30 min after, both ends in)", () => {
  const T = at("2026-12-10T13:30:00Z");
  const ats = [T];
  assert.equal(inMacroWindow(T - 16 * MIN, ats), false);
  assert.equal(inMacroWindow(T - 15 * MIN, ats), true);
  assert.equal(inMacroWindow(T, ats), true);
  assert.equal(inMacroWindow(T + 30 * MIN, ats), true);   // the 14:00 decision close is IN
  assert.equal(inMacroWindow(T + 31 * MIN, ats), false);
  assert.equal(inMacroWindow(T + 90 * MIN, ats), false);
  assert.equal(inMacroWindow(T, []), false);
});

test("macro: a time the log didn't cover is unlabelled, never OUT", () => {
  const T = at("2026-12-10T13:30:00Z");
  const log = { ats: [T], covered: [[T - 5 * H, T + 2 * H]] };
  assert.equal(macroLabel(T + 30 * MIN, log), "IN");
  assert.equal(macroLabel(T + 60 * MIN, log), "OUT");
  assert.equal(macroLabel(T + 2 * H - 14 * MIN, log), null); // its +15 min is past the covered span
  assert.equal(macroLabel(T - 5 * H + 10 * MIN, log), null); // its −30 min is before it
  assert.equal(macroCovered(T, []), false);
});

test("mergeSpans joins touching and overlapping spans", () => {
  assert.deepEqual(mergeSpans([[5, 9], [1, 3], [3, 4], [8, 12], [20, 21]]), [[1, 4], [5, 12], [20, 21]]);
});

test("the log: a release is kept once it is out; each read covers its 6h; an unread calendar covers nothing", () => {
  const now = at("2026-12-10T14:00:00Z");
  const reply = { unread: [], events: [
    { kind: "MACRO", impact: "High", at: at("2026-12-10T13:30:00Z"), title: "CPI m/m" },
    { kind: "MACRO", impact: "High", at: at("2026-12-17T19:00:00Z"), title: "Federal Funds Rate" }, // ahead: not yet
    { kind: "MACRO", impact: "Medium", at: at("2026-12-10T12:00:00Z"), title: "Medium thing" },
  ] };
  const a = foldCalendarRead(emptyMacroLog(), reply, now);
  assert.equal(a.changed, true);
  assert.equal(a.added, 1);
  assert.deepEqual(a.log.releases, [{ at: at("2026-12-10T13:30:00Z"), title: "CPI m/m" }]);
  assert.deepEqual(a.log.covered, [[now - PAST_KEEP_MS + LOG_MARGIN_MS, now]]);
  assert.equal(a.log.startedAt, now);
  // the same release seen again is logged once; the next read extends the span
  const b = foldCalendarRead(a.log, reply, now + 5 * MIN);
  assert.equal(b.added, 0);
  assert.equal(b.log.releases.length, 1);
  assert.deepEqual(b.log.covered, [[now - PAST_KEEP_MS + LOG_MARGIN_MS, now + 5 * MIN]]);
  assert.equal(b.log.startedAt, now);
  // unread macro calendar: nothing changes
  for (const bad of [{ unread: ["macro"], events: reply.events }, { events: null }, null]) {
    const c = foldCalendarRead(b.log, bad, now + 10 * MIN);
    assert.equal(c.changed, false);
    assert.deepEqual(c.log, b.log);
  }
  // a gap longer than 6h leaves a hole
  const d = foldCalendarRead(b.log, { unread: [], events: [] }, now + 20 * H);
  assert.equal(d.log.covered.length, 2);
  const idx = macroIndex(d.log);
  assert.equal(macroLabel(now + 8 * H, idx), null);
  assert.equal(macroLabel(now + 18 * H, idx), "OUT");
  assert.equal(macroIndex(null), null);
});
