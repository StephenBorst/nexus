// /proof/studies words (studiesView.mjs). Run: node --test app/lib/studiesView.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calendarStudyView, stressStudyView, trendStudyView, statusWord, NOT_ACTIVE_LINE } from "./studiesView.mjs";
import { CALENDAR_VERDICT_LABELS } from "../../workers/nexus-lab-api/calendarGrading.mjs";
import { VERDICT_LABELS } from "../../workers/nexus-lab-api/stressGrading.mjs";
import { TREND_VERDICT_LABELS } from "../../workers/nexus-lab-api/trendGrading.mjs";
import { runCalendarStudy } from "../../workers/nexus-lab-api/calendarStudy.mjs";
import { CALENDAR_STUDY } from "../../workers/nexus-lab-api/calendarWindows.mjs";

const curly = (s) => s.replace(/'/g, "’");
const served = (over = {}) => ({
  ...runCalendarStudy({
    events: Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, { main: [] }])),
    registeredAt: Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, "2026-11-01T00:00:00Z"])),
    macroIdx: { ats: [], covered: [], startedAt: Date.parse("2026-12-13T10:00:00Z"), lastRead: Date.parse("2026-12-13T11:00:00Z") },
    now: Date.parse("2026-12-20T00:00:00Z"),
  }),
  ...over,
});

test("unread blocks say unread, never empty", () => {
  for (const b of [null, undefined, { error: "x" }]) {
    assert.deepEqual(calendarStudyView(b), { unread: true, line: "Calendar windows: unread." });
    assert.equal(stressStudyView(b).line, "Stress hours: unread.");
    assert.equal(trendStudyView(b).line, "Trend gate: unread.");
  }
  assert.equal(statusWord(null), "Unread");
});

test("signed: header states the windows, the sample, the count dates and that no filter is active", () => {
  const v = calendarStudyView(served(), { level_reclaim: "Level reclaim" });
  assert.equal(v.badge, "Pre-registered · signed");
  assert.match(v.rules[0], /from 15 min before to 30 min after a high-impact US release/);
  assert.match(v.rules[1], /Fri 21:00 UTC to Sun 21:00 UTC/);
  assert.match(v.rules[2], /Worked out at 30 trades in the window and 30 outside/);
  assert.equal(v.rules[3], "Counting from Dec 14, 2026 to Jun 14, 2027.");
  const draft = calendarStudyView(served({ signature: "pending" }));
  assert.equal(draft.badge, "Pre-registered · draft, signature pending");
  assert.match(draft.rules[3], /^Proposed count from Dec 14, 2026 to Jun 14, 2027\. Nothing is worked out until the page is signed\.$/);
  assert.equal(v.notActive, NOT_ACTIVE_LINE);
  assert.equal(v.macro.progress, "In the window 0 / 30 · outside 0 / 30");
  assert.equal(v.macro.stats, null);
  assert.equal(v.macro.verdict, null);
  assert.match(v.macro.log, /^Release log since Dec 13, 2026 · 0 releases/);
  assert.equal(v.weekend.reads.length, 13);
  assert.equal(v.weekend.reads.find((r) => r.axis === "level_reclaim").name, "Level reclaim");
  assert.equal(v.weekend.reads[0].status, "Collecting");
});

test("means and p appear only once judged; the verdict is the judge's own word", () => {
  const judged = { status: "JUDGED", counts: { IN: 31, OUT: 30, UNLABELLED: 2, pending: 0 }, meanIn: -0.4, meanOut: 0.31, p: 0.0004, verdict: "WORSE_IN_WINDOW", judgedAt: "2027-02-01T00:00:00.000Z" };
  const v = calendarStudyView(served({ macro: { ...served().macro, ...judged } }));
  assert.equal(v.badge, "Pre-registered · signed");
  assert.deepEqual(v.macro.stats, [
    { k: "Mean R in the window", v: "−0.40R" }, { k: "Mean R outside", v: "+0.31R" }, { k: "Random-timing test", v: "p < 0.001" },
  ]);
  assert.equal(v.macro.verdict, "Result: worse in the window (Feb 1, 2027).");
  assert.equal(v.macro.progress, "In the window 30 / 30 · outside 30 / 30");
  assert.equal(v.macro.counts, "31 in · 30 outside · 2 not labelled");
  const ripe = calendarStudyView(served({ macro: { ...served().macro, status: "RIPENING", counts: { IN: 30, OUT: 40 }, meanIn: -1, p: 0.01 } }));
  assert.equal(ripe.macro.stats, null);
  const unread = calendarStudyView(served({ macro: { ...served().macro, status: "UNREAD" } }));
  assert.equal(unread.macro.status, "Unread");
  assert.equal(statusWord({ status: "JUDGED", pending: "PENDING_HOLM" }), "Result in · waiting on the other reads (Holm)");
  assert.equal(statusWord({ status: "HELD_UNSIGNED" }), "Sample reached · held until the page is signed");
});

test("verdict words match the judges' own labels", () => {
  const words = (fn, block, row) => fn({ ...block, reads: { x: row } }).reads[0].verdict;
  for (const [k, label] of Object.entries(CALENDAR_VERDICT_LABELS)) {
    const v = calendarStudyView(served({ macro: { ...served().macro, status: "JUDGED", verdict: k } }));
    assert.equal(v.macro.verdict, `Result: ${label}.`);
  }
  for (const [k, label] of Object.entries(VERDICT_LABELS)) assert.equal(words(stressStudyView, { registeredAt: "2026-10-31T00:00:00Z" }, { status: "JUDGED", verdict: k }), `Result: ${curly(label)}.`);
  for (const [k, label] of Object.entries(TREND_VERDICT_LABELS)) assert.equal(words(trendStudyView, { from: "2026-11-17T00:00:00Z" }, { status: "JUDGED", verdict: k }), `Result: ${curly(label).replace("BTC’s trend", "BTC’s 4h trend")}.`); // the /proof row's words (trendCheck.mjs)
});

test("stress + trend: counts by their own sides", () => {
  const s = stressStudyView({ registeredAt: "2026-10-31T00:00:00Z", limit: "2027-04-30T00:00:00Z", reads: { a: { status: "ACCRUING", counts: { STRESS: 4, CALM: 45 } } } });
  assert.equal(s.reads[0].progress, "in stress 4 / 30 · calm 30 / 30");
  assert.match(s.rules[1], /Oct 31, 2026 to Apr 30, 2027/);
  const t = trendStudyView({ from: "2026-11-17T00:00:00Z", limit: "2027-05-17T00:00:00Z", reads: { a: { status: "ACCRUING", counts: { WITH: 12, AGAINST: 3 } } } });
  assert.equal(t.reads[0].progress, "with 12 / 30 · against 3 / 30");
});

test("the page formats nothing and wears ink only", () => {
  const ui = readFileSync(new URL("../pages/proof/Studies.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /toFixed|Math\.|toLocale/);
  assert.doesNotMatch(ui, /C\.(up|down|green|red|success|danger|warn)\b|SIGNAL\.|#[0-9a-fA-F]{3,6}\b/);
  assert.doesNotMatch(ui, /\bchop|risk[- ]?on|edge|proven/i);
});

test("a REFUSED row says why in plain words, never a verdict (2026-12-15)", async () => {
  const { refusedNote, MIN_SPAN_DAYS } = await import("./studiesView.mjs");
  assert.equal(MIN_SPAN_DAYS, 14);
  const t = trendStudyView({ from: "2026-11-17T00:00:00Z", limit: "2027-05-17T00:00:00Z", reads: {
    btc_lead_lag: { status: "REFUSED", error: "span_too_short", spanH: 327, counts: { WITH: 113, AGAINST: 109 }, verdict: null },
    a: { status: "REFUSED", error: "no_valid_shift", counts: {} }, b: { status: "REFUSED", error: "no_registration", counts: {} },
    c: { status: "REFUSED", error: "weird", counts: {} }, d: { status: "JUDGED", verdict: "NO_DIFFERENCE", counts: {} },
  } });
  const by = Object.fromEntries(t.reads.map((r) => [r.axis, r]));
  assert.equal(by.btc_lead_lag.status, "Couldn’t be computed");
  assert.equal(by.btc_lead_lag.progress, "with 30 / 30 · against 30 / 30", "the sample count stays: it is true, and the note says why it isn't a verdict");
  assert.match(by.btc_lead_lag.note, /13\.6 days from the study’s start\) is shorter than the 14 days the random-timing test needs/);
  assert.match(by.a.note, /one side of the window empty/);
  assert.match(by.b.note, /no registration time/);
  assert.match(by.c.note, /gave no reason/);
  assert.equal(by.d.note, null, "a judged row has no refusal note");
  assert.equal(by.btc_lead_lag.verdict, null);
  assert.equal(refusedNote({ status: "ACCRUING" }), null);
  const cal = calendarStudyView({ signature: "signed", from: "2026-12-14T00:00:00Z", limit: "2027-06-14T00:00:00Z", macro: { status: "REFUSED", error: "span_too_short", counts: {} }, weekend: { reads: {} } });
  assert.match(cal.macro.note, /random-timing test needs/);
});
