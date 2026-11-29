// The public timeline (app/lib/pipelineTimeline.mjs, /proof/timeline): built from recorded snapshots and records already
// in the repo; replays to the watcher's own snapshot; appended by the watcher; numbers and stage names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  timelineEvents, appendHistory, historyModule, replayStages, timelineRows, eventLine, RULE_EVENTS, HISTORY_MODULE_PATH,
} from "./pipelineTimeline.mjs";
import { PIPELINE_HISTORY } from "./pipelineHistory.mjs";
import { PROMOTION_LOCKS } from "./promotionLocks.mjs";
import { FAILING_READS } from "./failingReads.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { PAPER_JUDGMENTS } from "./paperJudge.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const SNAP = JSON.parse(readFileSync(root("docs/research/pipeline-stages.json"), "utf8"));
const ms = (s) => Date.parse(s);

test("the history replays to the watcher's own snapshot: every read's last recorded stage is the snapshot's", () => {
  const replay = replayStages(PIPELINE_HISTORY);
  for (const [read, r] of Object.entries(SNAP.reads)) assert.equal(replay[read], r.stage, `${read}: timeline and snapshot agree`);
  for (const read of Object.keys(replay)) assert.ok(read in SNAP.reads, `${read}: in the snapshot`);
});

test("every lock and failing label the repo holds today is on the timeline, dated, and not cleared after", () => {
  const last = (read, kinds) => PIPELINE_HISTORY.filter((e) => e.read === read && kinds.includes(e.kind)).sort((a, b) => ms(a.at) - ms(b.at)).at(-1);
  for (const [read, l] of Object.entries(PROMOTION_LOCKS)) {
    const e = last(read, ["lock", "unlock"]);
    assert.equal(e?.kind, "lock", `${read}: locked on the timeline`);
    assert.equal(e.at, l.demotedAt, `${read}: dated by the lock's own demotion`);
  }
  for (const [read, f] of Object.entries(FAILING_READS)) {
    const e = last(read, ["failing", "failing_off"]);
    assert.equal(e?.kind, "failing", `${read}: failing on the timeline`);
    assert.equal(e.at, f.since, `${read}: dated by the label's own record`);
  }
});

test("the history module is machine-written, sorted, and every event once", () => {
  assert.equal(readFileSync(root(HISTORY_MODULE_PATH), "utf8"), historyModule(PIPELINE_HISTORY), "written by historyModule only");
  assert.deepEqual(appendHistory([], PIPELINE_HISTORY), [...PIPELINE_HISTORY], "already sorted and unique");
  for (const e of PIPELINE_HISTORY) assert.ok(Number.isFinite(ms(e.at)), `${e.read} ${e.kind}: dated`);
});

test("events between two snapshots: stage moves, first sightings, locks, passes, unlocks, failing on and off", () => {
  const a = { asOf: "2026-11-01T00:00:00Z", reads: { x: { stage: "REGISTERED", events: 10 }, y: { stage: "LEAD", events: 40 } }, locks: {}, failing: {} };
  const b = {
    asOf: "2026-11-02T00:00:00Z",
    reads: { x: { stage: "LEAD", events: 31 }, y: { stage: "REGISTERED", events: 41 }, z: { stage: "REGISTERED", events: 0 } },
    locks: { y: { lostStage: "LEAD", demotedAt: "2026-11-02T00:00:00Z", eventsAtDemotion: 41, cleanPasses: 0, lastPassAt: null } },
    failing: { x: { since: "2026-11-02T00:00:00Z", reasons: ["main card: 100 events, mean R 0"] } },
  };
  const ev = timelineEvents(a, b);
  assert.deepEqual(ev.find((e) => e.read === "x" && e.kind === "stage"), { at: b.asOf, read: "x", kind: "stage", from: "REGISTERED", to: "LEAD", events: 31 });
  assert.deepEqual(ev.find((e) => e.read === "z"), { at: b.asOf, read: "z", kind: "first", to: "REGISTERED", events: 0 });
  assert.deepEqual(ev.find((e) => e.kind === "lock"), { at: "2026-11-02T00:00:00Z", read: "y", kind: "lock", from: "LEAD", events: 41 });
  assert.equal(ev.find((e) => e.kind === "failing").note, "main card: 100 events, mean R 0");
  const c = { ...b, asOf: "2026-11-10T00:00:00Z", locks: { y: { ...b.locks.y, cleanPasses: 1, lastPassAt: "2026-11-09T00:00:00Z" } }, failing: {} };
  const ev2 = timelineEvents(b, c);
  assert.deepEqual(ev2.find((e) => e.kind === "lock_pass"), { at: "2026-11-09T00:00:00Z", read: "y", kind: "lock_pass", passes: 1 });
  assert.deepEqual(ev2.find((e) => e.kind === "failing_off"), { at: c.asOf, read: "x", kind: "failing_off" });
  const d = { ...c, asOf: "2026-11-20T00:00:00Z", locks: {} };
  assert.deepEqual(timelineEvents(c, d).find((e) => e.kind === "unlock"), { at: d.asOf, read: "y", kind: "unlock" });
});

test("a snapshot that never recorded locks or failing labels implies nothing about them", () => {
  const old = { asOf: "2026-11-01T00:00:00Z", reads: { y: { stage: "PAPER" } } };
  const now = { asOf: "2026-11-02T00:00:00Z", reads: { y: { stage: "PAPER" } } };
  assert.deepEqual(timelineEvents(old, now), []);
  const seeded = { ...now, locks: { y: { lostStage: "PAPER", demotedAt: "2026-10-30T00:00:00Z", eventsAtDemotion: 9, cleanPasses: 0 } } };
  assert.deepEqual(timelineEvents(now, seeded), [{ at: "2026-10-30T00:00:00Z", read: "y", kind: "lock", from: "PAPER", events: 9 }], "a lock first recorded keeps its own date");
  assert.deepEqual(timelineEvents(null, null), []);
});

test("appending never rewrites a recorded event and never repeats one", () => {
  const e1 = { at: "2026-11-01T00:00:00Z", read: "x", kind: "stage", from: "REGISTERED", to: "LEAD", events: 30 };
  const e2 = { at: "2026-11-03T00:00:00Z", read: "x", kind: "stage", from: "LEAD", to: "EDGE", events: 40 };
  const h = appendHistory([e1], [e2, { ...e1 }]);
  assert.deepEqual(h, [e1, e2]);
});

test("the watcher appends with every snapshot it writes, from the old snapshot to the new one", () => {
  const src = readFileSync(root("tools/pipeline/watch.mjs"), "utf8");
  assert.match(src, /historyModule\(appendHistory\(\[\.\.\.PIPELINE_HISTORY\], timelineEvents\(snap, written\)\)\)/);
  assert.match(readFileSync(root("docs/routines/pipeline-watch.md"), "utf8"), /app\/lib\/pipelineHistory\.mjs/, "the routine commits it");
});

test("the page's rows: registrations from code, own judgment pages only, signed rule pages that exist, newest first", () => {
  const rows = timelineRows({ history: PIPELINE_HISTORY, reads: REGISTERED_READS, judgments: PAPER_JUDGMENTS });
  for (const r of REGISTERED_READS) assert.ok(rows.some((x) => x.read === r.axis && x.kind === "registered" && x.at === r.registeredAt), `${r.axis}: registered`);
  assert.ok(!rows.some((x) => x.kind === "first" && x.to === "REGISTERED"), "the registration row says it");
  const signed = rows.filter((x) => x.kind === "judgment_signed").map((x) => x.read).sort();
  assert.deepEqual(signed, Object.entries(PAPER_JUDGMENTS).filter(([, j]) => j.signature === "signed" && !j.house).map(([k]) => k).sort());
  for (const r of RULE_EVENTS) assert.ok(existsSync(root(r.doc)), `${r.doc} exists`);
  for (let i = 1; i < rows.length; i++) assert.ok(ms(rows[i - 1].at) >= ms(rows[i].at), "newest first");
});

test("words: numbers and stage names only, no comparative words, no grade", () => {
  const kinds = ["registered", "first", "stage", "lock", "lock_pass", "unlock", "failing", "failing_off", "graded_exit", "study", "wallet", "judgment_signed"];
  const fixture = (kind) => kind === "graded_exit" ? { kind, from: "NOT_YET", to: "FAILS" }
    : kind === "study" ? { kind, study: "stress", to: "NO_DIFFERENCE" }
    : { kind, from: "LEAD", to: "EDGE", events: 5, passes: 1, wallet: "0x1234567890abcdef" };
  const lines = [...kinds.map((kind) => eventLine(fixture(kind))), ...RULE_EVENTS.map((r) => r.line)];
  // "Edge" is a stage's name (Still testing → Lead → Edge → Tradeable → Paper), never a claim: dropped before the check.
  for (const l of lines) assert.doesNotMatch(l.replace(/\bEdge\b/g, ""), /\b(better|worse|beat|beats|outperform|edge|proven|strong|weak|promising|winning|losing)\b/i, l);
  assert.equal(eventLine({ kind: "stage", from: "RETIRED", to: "REGISTERED" }), "Back to Still testing: reads no longer retire.");
  const page = readFileSync(root("app/pages/proof/Timeline.tsx"), "utf8");
  assert.doesNotMatch(page, /C\.pos|C\.neg|fetch\(|sharedJson/, "ink only; the page is the record as committed, no request");
});

test("the route is wired: the page, its redirect lines, the board and each paper page link to it", () => {
  assert.match(readFileSync(root("app/main.tsx"), "utf8"), /\{ path: 'timeline', element: <TimelinePage \/> \}/);
  assert.match(readFileSync(root("public/_redirects"), "utf8"), /\/proof\/timeline\s+\/ 200\n\/proof\/timeline\/\s+\/ 200/);
  assert.match(readFileSync(root("app/pages/proof/SignalBoard.tsx"), "utf8"), /to="\/proof\/timeline"/);
  assert.match(readFileSync(root("app/pages/proof/PaperRun.tsx"), "utf8"), /\/proof\/timeline\?read=\$\{encodeURIComponent\(axis\)\}/);
});
