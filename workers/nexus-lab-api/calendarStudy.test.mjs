// The calendar-windows study: its page, its wiring, and the guarantee that nothing that trades reads it.
// Run: node --test calendarStudy.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { CALENDAR_STUDY } from "./calendarWindows.mjs";
import { TREND_GATE_STUDY } from "./trendGate.mjs";
import { runCalendarStudy, CALENDAR_DOC } from "./calendarStudy.mjs";
import { runMacroLog, readMacroIndex, MACRO_LOG_KEY } from "./macroLog.mjs";

// Signed by borst 2026-12-13 ("sign the calendar windows study"). Text above Results is final: a change = a new page.
const CALENDAR_PAGE_SHA256 = "2fa93b02b37f11b58df7f72c5f84a2489195700ebbcbf8a7eb17deee301f684d";
const doc = readFileSync(new URL(`../../${CALENDAR_DOC}`, import.meta.url), "utf8");

test("signed 2026-12-13: the page is pinned above Results, and its numbers are the code's", () => {
  const above = doc.slice(0, doc.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), CALENDAR_PAGE_SHA256);
  assert.equal(CALENDAR_STUDY.signature, "signed");
  assert.match(above, /\*\*Signed by borst 2026-12-13 \("sign the calendar windows study", in a Claude session\), as drafted\./);
  assert.deepEqual([CALENDAR_STUDY.from, CALENDAR_STUDY.limit], ["2026-12-14T00:00:00Z", "2027-06-14T00:00:00Z"]);
  assert.match(above, /Out-of-sample from\n2026-12-14T00:00:00Z/);
  assert.match(above, /Limit 2027-06-14T00:00:00Z\./);
  assert.match(above, /from 15 minutes before to 30 minutes after a HIGH-impact US release/);
  assert.match(above, /Friday 21:00 UTC \(included\) to Sunday 21:00 UTC \(excluded\)/);
  assert.match(above, new RegExp(`seed ${CALENDAR_STUDY.macro.seed}`));
  assert.match(above, new RegExp(`seed ${CALENDAR_STUDY.weekend.seed}`));
  assert.match(above, /k in \[24, 144\]/);
  assert.match(above, /30 IN and 30 OUT/);
  assert.match(above, /20 or more on BOTH sides/);
  assert.match(above, /1,000 shifts/);
  for (const r of CALENDAR_STUDY.reads) assert.ok(above.includes(r), r);
  assert.deepEqual([CALENDAR_STUDY.macro.minEach, CALENDAR_STUDY.weekend.minEach, CALENDAR_STUDY.macro.minSmallAtLimit, CALENDAR_STUDY.weekend.minSmallAtLimit], [30, 30, 20, 20]);
  assert.deepEqual([CALENDAR_STUDY.macro.shifts, CALENDAR_STUDY.weekend.shifts, CALENDAR_STUDY.macro.minShiftDays, CALENDAR_STUDY.weekend.minPhaseH, CALENDAR_STUDY.alpha], [1000, 1000, 7, 24, 0.05]);
});

test("the reads are the trend gate's 13 exactly (their events are already built)", () => {
  assert.deepEqual([...CALENDAR_STUDY.reads], [...TREND_GATE_STUDY.reads]);
});

test("no loaded words in the page or the served note", () => {
  const served = runCalendarStudy({ events: Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, { main: [] }])), registeredAt: {}, macroIdx: null });
  for (const text of [served.note, doc.slice(0, doc.indexOf("## Results"))]) {
    assert.doesNotMatch(text, /\bchop|risk[- ]?on|risk[- ]?off|\bbull|\bbear|proven|guaranteed|\+EV/i);
  }
});

test("brain, exec and the agent UI never read the study; only index.js wires it", () => {
  const banned = /calendarWindows|calendarGrading|calendarStudy|macroLog/;
  for (const d of ["../nexus-agent-brain/", "../nexus-agent-exec/"]) {
    const dir = new URL(d, import.meta.url);
    for (const f of readdirSync(dir).filter((x) => /\.m?js$/.test(x))) assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), banned, `${d}${f}`);
  }
  assert.doesNotMatch(readFileSync(new URL("../../app/pages/lab/AgentView.tsx", import.meta.url), "utf8"), banned);
  assert.doesNotMatch(readFileSync(new URL("../../app/lib/agentGuardrails.mjs", import.meta.url), "utf8"), banned);
  const here = new URL("./", import.meta.url);
  const users = readdirSync(here).filter((f) => /\.m?js$/.test(f) && !f.endsWith(".test.mjs"))
    .filter((f) => /from "\.\/(calendarStudy|macroLog)\.mjs"/.test(readFileSync(new URL(f, here), "utf8")));
  assert.deepEqual(users, ["index.js"]);
  const idx = readFileSync(new URL("index.js", here), "utf8");
  assert.match(idx, /holdout,\n\s+calendarStudy,\n\s+stressStudy,/);
  assert.match(idx, /runMacroLog\(env, \{ dispatch \}\)/);
});

test("runCalendarStudy: served shape; an unread log names why; missing events throw", () => {
  const events = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, { main: [], holdout: [] }]));
  const reg = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, "2026-11-01T00:00:00Z"]));
  const s = runCalendarStudy({ events, registeredAt: reg, macroIdx: null, macroError: "series_unread: study:macro:log:v1 (kv 429)" });
  assert.equal(s.name, "calendar_windows");
  assert.equal(s.signature, "signed");
  assert.equal(s.macro.status, "UNREAD");
  assert.match(s.macro.error, /kv 429/);
  assert.equal(s.macroLog, null);
  assert.equal(Object.keys(s.weekend.reads).length, 13);
  assert.deepEqual(s.weekend.window, { from: "Fri 21:00 UTC", to: "Sun 21:00 UTC" });
  const t = runCalendarStudy({ events, registeredAt: reg, macroIdx: { ats: [Date.parse("2026-12-20T13:30:00Z")], covered: [], startedAt: 1, lastRead: 2 }, now: Date.parse("2026-12-21T00:00:00Z") });
  assert.equal(t.macro.status, "ACCRUING");
  assert.equal(t.macroLog.releasesInStudy, 1);
  assert.throws(() => runCalendarStudy({ events: {}, registeredAt: reg, macroIdx: null }), /events missing/);
});

const kv = () => {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } };
};
const ok = (body) => new Response(JSON.stringify(body), { status: 200 });

test("the */5 log: folds a read; an unread calendar writes nothing; an unreadable log is never rewritten", async () => {
  const LAB = kv();
  const env = { LAB_STORE: LAB };
  const now = Date.parse("2026-12-16T14:00:00Z");
  const cpi = { kind: "MACRO", impact: "High", at: Date.parse("2026-12-16T13:30:00Z"), title: "CPI m/m" };
  const r = await runMacroLog(env, { dispatch: async () => ok({ unread: [], events: [cpi] }), now });
  assert.deepEqual(r, { read: true, added: 1 });
  const idx = await readMacroIndex(env);
  assert.deepEqual(idx.ats, [cpi.at]);

  const before = LAB.m.get(MACRO_LOG_KEY);
  assert.deepEqual(await runMacroLog(env, { dispatch: async () => new Response("x", { status: 500 }), now: now + 5 * 60_000 }), { read: false, added: 0 });
  assert.deepEqual(await runMacroLog(env, { dispatch: async () => ok({ unread: ["macro"], events: [] }), now: now + 10 * 60_000 }), { read: false, added: 0 });
  assert.equal(LAB.m.get(MACRO_LOG_KEY), before);

  const get = LAB.get;
  LAB.get = async (k) => { if (k === MACRO_LOG_KEY) throw new Error("kv 429"); return get(k); };
  await assert.rejects(runMacroLog(env, { dispatch: async () => ok({ unread: [], events: [] }), now: now + 15 * 60_000 }));
  await assert.rejects(readMacroIndex(env));
  assert.equal(LAB.m.get(MACRO_LOG_KEY), before);
  LAB.get = get;
  LAB.m.set(MACRO_LOG_KEY, "{not json");
  await assert.rejects(readMacroIndex(env));
  LAB.m.delete(MACRO_LOG_KEY);
  assert.deepEqual((await readMacroIndex(env)).ats, []); // absent = an empty log, nothing covered
});

test("macroLog health: every stretch since the study start (up to the last read) the log never covered, in hours; none before the start", async () => {
  const { uncoveredSpans } = await import("./calendarWindows.mjs");
  const { macroLogHealth } = await import("./calendarStudy.mjs");
  const H = 3_600_000, S = Date.parse(CALENDAR_STUDY.from);
  assert.deepEqual(uncoveredSpans([[0, 10], [20, 30]], 5, 40), [[10, 20], [30, 40]]);
  assert.deepEqual(uncoveredSpans([[0, 50]], 5, 40), []);
  assert.deepEqual(uncoveredSpans([], 5, 40), [[5, 40]]);
  assert.deepEqual(uncoveredSpans([[10, 20]], 40, 5), [], "an empty range has no gap");
  // Reads every 5 min cover overlapping 5h50m spans: no gap. A 7h stall leaves the hours no later read reached.
  const covered = [[S - 6 * H, S + 24 * H], [S + 31 * H - (6 * H - 10 * 60_000), S + 48 * H]];
  const h = macroLogHealth({ ats: [S + 2 * H, S - 3 * H], covered, startedAt: S - 6 * H, lastRead: S + 48 * H }, S, S + 50 * H);
  assert.deepEqual(h.gaps, [{ from: new Date(S + 24 * H).toISOString(), to: new Date(S + 25 * H + 10 * 60_000).toISOString(), hours: 1.2 }]);
  assert.equal(h.uncoveredHours, 1.2);
  assert.equal(h.releasesInStudy, 1);
  assert.equal(h.lastRead, new Date(S + 48 * H).toISOString());
  // The open tail since the last read isn't a gap (the watcher judges its age); before the start there is nothing.
  assert.deepEqual(macroLogHealth({ ats: [], covered: [[S - 6 * H, S + H]], startedAt: S - 6 * H, lastRead: S + H }, S, S + 30 * H).gaps, []);
  assert.deepEqual(macroLogHealth({ ats: [], covered: [], startedAt: null, lastRead: null }, S, S - H).gaps, []);
  // Served on the study, from the index the build already read.
  const events = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, { main: [] }]));
  const reg = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, "2026-11-01T00:00:00Z"]));
  const s = runCalendarStudy({ events, registeredAt: reg, macroIdx: { ats: [], covered, startedAt: S - 6 * H, lastRead: S + 48 * H }, now: S + 50 * H });
  assert.equal(s.macroLog.uncoveredHours, 1.2);
  assert.equal(s.macroLog.gaps.length, 1);
});
