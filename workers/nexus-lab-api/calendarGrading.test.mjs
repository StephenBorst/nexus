// The calendar-windows study's judge (calendarGrading.mjs). Run: node --test calendarGrading.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { judgeCalendarStudy, drawWeekendPhases, drawMacroShifts, windowShiftTest, windowPopulation, CALENDAR_VERDICT_LABELS } from "./calendarGrading.mjs";
import { CALENDAR_STUDY, inWeekend } from "./calendarWindows.mjs";
import { mulberry32 } from "./stressGrading.mjs";

const H = 3_600_000, D = 24 * H, MIN = 60_000;
const START = Date.parse(CALENDAR_STUDY.from);
const LIMIT = Date.parse(CALENDAR_STUDY.limit);
const SIGNED = CALENDAR_STUDY; // signed 2026-12-13
const UNSIGNED = Object.freeze({ ...CALENDAR_STUDY, signature: "pending" }); // the rule for any page not yet signed
const REG = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, "2026-11-01T00:00:00Z"]));
const noEvents = () => Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, []]));
const fullLog = (ats = []) => ({ ats, covered: [[START - 30 * D, LIMIT + 30 * D]] });

/** Events every `stepH` hours over `days`, R by label + seeded noise. */
function tape({ days, stepH = 3, rIn, rOut, isIn, seed = 7, pendingAt = null }) {
  const rnd = mulberry32(seed);
  const out = [];
  for (let t = START + stepH * H; t < START + days * D; t += stepH * H) {
    const noise = (rnd() - 0.5) * 0.4;
    out.push({ t, r: pendingAt != null && t === pendingAt ? null : (isIn(t) ? rIn : rOut) + noise });
  }
  return out;
}

test("golden draws: the weekend phases and the macro shifts are pinned", () => {
  assert.deepEqual(drawWeekendPhases().slice(0, 6), [79, 106, 106, 125, 95, 95]);
  assert.deepEqual(drawMacroShifts(30 * 24).shiftsH.slice(0, 6), [396, 243, 423, 202, 289, 425]);
  const ph = drawWeekendPhases();
  assert.equal(ph.length, 1000);
  assert.ok(ph.every((k) => Number.isInteger(k) && k >= 24 && k <= 144));
  const ms = drawMacroShifts(60 * 24).shiftsH;
  assert.ok(ms.every((k) => k >= 7 * 24 && 60 * 24 - k >= 7 * 24));
  assert.deepEqual(drawMacroShifts(13 * 24), { ok: false, error: "span_too_short" });
});

test("an empty study: every read accrues at zero, the macro arm too; nothing is judged", () => {
  const j = judgeCalendarStudy({ events: noEvents(), registeredAt: REG, macroIdx: fullLog(), at: START + 30 * D, study: SIGNED });
  for (const r of Object.values(j.weekend.reads)) {
    assert.equal(r.status, "ACCRUING");
    assert.deepEqual(r.counts, { IN: 0, OUT: 0, UNLABELLED: 0, pending: 0 });
    assert.equal(r.verdict, null);
  }
  assert.equal(j.macro.status, "ACCRUING");
  assert.equal(j.macro.counts.IN, 0);
  assert.equal(windowShiftTest([], [1, 2], () => "IN").p, null);
});

test("macro log unread = the macro arm UNREAD (weekend unaffected); a missing registration = REFUSED", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 10, rIn: 0, rOut: 0, isIn: inWeekend });
  const reg = { ...REG }; delete reg.btc_lead_lag;
  const j = judgeCalendarStudy({ events: ev, registeredAt: reg, macroIdx: null, at: START + 20 * D, study: SIGNED });
  assert.equal(j.macro.status, "UNREAD");
  assert.equal(j.weekend.reads.btc_lead_lag.status, "REFUSED");
  assert.ok(j.weekend.reads.level_reclaim.counts.IN > 0);
});

test("minimum sample: under 30 IN accrues; 30/30 waits 168h (RIPENING); a pending R before the cutoff waits", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 12, rIn: -1, rOut: 1, isIn: inWeekend });
  const short = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 12 * D, study: SIGNED }).weekend.reads.level_reclaim;
  assert.ok(short.counts.IN < 30);
  assert.equal(short.status, "ACCRUING");

  ev.level_reclaim = tape({ days: 40, rIn: -1, rOut: 1, isIn: inWeekend });
  const pop = windowPopulation(ev.level_reclaim, (t) => (inWeekend(t) ? "IN" : "OUT"), { endMs: START + 40 * D, minEach: 30 });
  assert.ok(pop.reached);
  const ripe = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: pop.cutoffT + 100 * H, study: SIGNED }).weekend.reads.level_reclaim;
  assert.equal(ripe.status, "RIPENING");
  assert.equal(ripe.p, null);

  ev.level_reclaim = tape({ days: 40, rIn: -1, rOut: 1, isIn: inWeekend, pendingAt: START + 3 * H });
  const wait = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 60 * D, study: SIGNED }).weekend.reads.level_reclaim;
  assert.equal(wait.status, "WAITING_ON_PENDING");
});

test("unsigned page: a population that would be judged is HELD_UNSIGNED, no test, no verdict", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 60, rIn: -1, rOut: 1, isIn: inWeekend });
  const j = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 90 * D, study: UNSIGNED });
  assert.equal(CALENDAR_STUDY.signature, "signed");
  const r = j.weekend.reads.level_reclaim;
  assert.equal(r.status, "HELD_UNSIGNED");
  assert.equal(r.p, null);
  assert.equal(r.verdict, null);
  assert.equal(r.final, false);
  // at the limit, a thin read is held too (NOT_ENOUGH needs a signed page)
  const thin = judgeCalendarStudy({ events: { ...noEvents(), level_reclaim: tape({ days: 3, rIn: 0, rOut: 0, isIn: inWeekend }) }, registeredAt: REG, macroIdx: fullLog(), at: LIMIT, study: UNSIGNED });
  assert.equal(thin.weekend.reads.level_reclaim.status, "HELD_UNSIGNED");
  assert.equal(thin.weekend.reads.level_reclaim.verdict, null);
});

test("weekend, signed: a read losing in weekend hours = WORSE_IN_WINDOW; one without an effect = NO_DIFFERENCE", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 60, rIn: -0.8, rOut: 0.6, isIn: inWeekend });
  ev.session_fade = tape({ days: 60, rIn: 0.2, rOut: 0.2, isIn: inWeekend, seed: 99 });
  const j = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 90 * D, study: SIGNED });
  const w = j.weekend.reads.level_reclaim;
  assert.equal(w.status, "JUDGED");
  assert.ok(w.d > 0 && w.meanIn < 0);
  assert.equal(w.p, 0);
  assert.equal(w.verdict, "WORSE_IN_WINDOW");
  assert.equal(w.label, CALENDAR_VERDICT_LABELS.WORSE_IN_WINDOW);
  assert.equal(w.licensesSwitch, true);
  const n = j.weekend.reads.session_fade;
  assert.equal(n.status, "JUDGED");
  assert.ok(n.p > SIGNED.alpha, `p ${n.p}`);
  assert.equal(n.verdict, "NO_DIFFERENCE");
  assert.equal(n.licensesSwitch, false);
  // reproducible: the same inputs give the same p
  const again = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 120 * D, study: SIGNED });
  assert.equal(again.weekend.reads.session_fade.p, n.p);
  assert.equal(again.weekend.reads.level_reclaim.judgedAt, w.judgedAt);
});

test("weekend, signed: better in the window = BETTER_IN_WINDOW, licenses nothing", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 60, rIn: 1, rOut: -0.5, isIn: inWeekend });
  const r = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: START + 90 * D, study: SIGNED }).weekend.reads.level_reclaim;
  assert.equal(r.verdict, "BETTER_IN_WINDOW");
  assert.equal(r.licensesSwitch, false);
});

test("macro, signed: pooled across reads; IN events losing = WORSE_IN_WINDOW; reproducible", () => {
  // a 13:30 UTC release every 3 days, the log covering everything
  const ats = [];
  for (let d = 1; d < 100; d += 3) ats.push(START + d * D + 13.5 * H);
  const isIn = (t) => ats.some((a) => t >= a - 15 * MIN && t <= a + 30 * MIN);
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 100, stepH: 1, rIn: -1, rOut: 0.5, isIn });
  ev.btc_lead_lag = tape({ days: 100, stepH: 1, rIn: -1, rOut: 0.5, isIn, seed: 3 });
  const j = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(ats), at: START + 150 * D, study: SIGNED });
  const m = j.macro;
  assert.equal(m.status, "JUDGED");
  assert.equal(m.counts.IN >= 30, true);
  assert.equal(m.perRead.level_reclaim.IN, m.perRead.btc_lead_lag.IN);
  assert.equal(m.p, 0);
  assert.equal(m.verdict, "WORSE_IN_WINDOW");
  const again = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(ats), at: START + 170 * D, study: SIGNED });
  assert.deepEqual([again.macro.p, again.macro.d, again.macro.judgedAt], [m.p, m.d, m.judgedAt]);
});

test("macro: events in hours the log didn't cover are UNLABELLED and never counted", () => {
  const ev = noEvents();
  ev.level_reclaim = tape({ days: 10, stepH: 1, rIn: 0, rOut: 0, isIn: () => false });
  const j = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: { ats: [], covered: [] }, at: START + 20 * D, study: SIGNED });
  assert.equal(j.macro.counts.IN + j.macro.counts.OUT, 0);
  assert.ok(j.macro.counts.UNLABELLED > 0);
});

test("at the limit: 20+ on both sides is judged as it stands; fewer = NOT_ENOUGH (signed)", () => {
  // weekend events only on a handful of days: few IN
  const ev = noEvents();
  const few = [];
  for (let i = 0; i < 25; i++) few.push({ t: START + i * 7 * D + 4 * D + 23 * H, r: -0.5 }); // Saturdays 23:00 → IN
  for (let i = 0; i < 25; i++) few.push({ t: START + i * 7 * D + 2 * D + 12 * H, r: 0.5 });  // Thursdays → OUT
  ev.level_reclaim = few;
  ev.session_fade = few.slice(0, 10).concat(few.slice(25, 35));
  assert.ok(few.slice(0, 25).every((e) => inWeekend(e.t)) && few.slice(25).every((e) => !inWeekend(e.t)));
  const j = judgeCalendarStudy({ events: ev, registeredAt: REG, macroIdx: fullLog(), at: LIMIT, study: SIGNED });
  assert.equal(j.weekend.reads.level_reclaim.status, "JUDGED");
  assert.equal(j.weekend.reads.session_fade.status, "NOT_ENOUGH");
  assert.equal(j.weekend.reads.session_fade.verdict, "NOT_ENOUGH");
  assert.equal(j.weekend.reads.session_fade.final, true);
  assert.equal(j.atLimit, true);
});
