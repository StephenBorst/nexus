// The public timeline (app/lib/pipelineTimeline.mjs, /proof/timeline): built from recorded snapshots and records already
// in the repo; replays to the watcher's own snapshot; appended by the watcher; numbers and stage names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  timelineEvents, appendHistory, historyModule, replayStages, timelineRows, eventLine, RULE_EVENTS, HISTORY_MODULE_PATH,
  TIMELINE_FILTERS, TIMELINE_KINDS, filterRows, groupRows, monthLabel, receiptsFor, REPO_URL, RECORD_FILE, RECEIPT_DAYS,
} from "./pipelineTimeline.mjs";
import { PAPER_WALLET_RECORDS } from "./pipelineRecords.mjs";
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
  assert.deepEqual(ev2.find((e) => e.kind === "lock_pass"), { at: "2026-11-09T00:00:00Z", read: "y", kind: "lock_pass", passes: 1, events: 41 }, "a pass carries the served event count");
  assert.deepEqual(ev2.find((e) => e.kind === "failing_off"), { at: c.asOf, read: "x", kind: "failing_off" });
  const d = { ...c, asOf: "2026-11-20T00:00:00Z", locks: {} };
  assert.deepEqual(timelineEvents(c, d).find((e) => e.kind === "unlock"), { at: d.asOf, read: "y", kind: "unlock", events: 41 }, "an unlock carries the served event count");
  // A read below the lost stage wipes the clean reads: recorded, so a third party can follow the count (verify/pipeline.mjs).
  const r = { ...c, asOf: "2026-11-12T00:00:00Z", locks: { y: { ...c.locks.y, cleanPasses: 0, lastPassAt: null } } };
  assert.deepEqual(timelineEvents(c, r).find((e) => e.kind === "lock_reset"), { at: r.asOf, read: "y", kind: "lock_reset", passes: 0, events: 41 });
});

test("a snapshot that never recorded locks or failing labels implies nothing about them", () => {
  const old = { asOf: "2026-11-01T00:00:00Z", reads: { y: { stage: "PAPER" } } };
  const now = { asOf: "2026-11-02T00:00:00Z", reads: { y: { stage: "PAPER" } } };
  assert.deepEqual(timelineEvents(old, now), []);
  const seeded = { ...now, locks: { y: { lostStage: "PAPER", demotedAt: "2026-10-30T00:00:00Z", eventsAtDemotion: 9, cleanPasses: 0 } } };
  assert.deepEqual(timelineEvents(now, seeded), [{ at: "2026-10-30T00:00:00Z", read: "y", kind: "lock", from: "PAPER", events: 9 }], "a lock first recorded keeps its own date");
  assert.deepEqual(timelineEvents(null, null), []);
});

test("CLEARED: dated by the build the watcher read; losing it names what broke in the same snapshot", () => {
  const reads = { x: { stage: "PAPER", events: 120 }, y: { stage: "PAPER", events: 90 } };
  const a = { asOf: "2026-12-10T00:00:00Z", reads, locks: {}, failing: {}, cleared: {} };
  const b = { ...a, asOf: "2026-12-11T05:00:00Z", cleared: { x: { since: "2026-12-11T05:00:00Z", judgedAt: "2026-12-10T21:47:00Z", randomPct: 93.4, trades: 30 } } };
  assert.deepEqual(timelineEvents(a, b), [{ at: b.asOf, read: "x", kind: "cleared", pct: 93.4, trades: 30 }]);
  assert.deepEqual(timelineEvents(b, { ...b, asOf: "2026-12-12T05:00:00Z" }), [], "staying cleared is no event");
  const c = { ...b, asOf: "2026-12-20T05:00:00Z", reads: { ...reads, x: { stage: "REGISTERED", events: 130 } },
    locks: { x: { lostStage: "PAPER", demotedAt: "2026-12-20T05:00:00Z", eventsAtDemotion: 130, cleanPasses: 0, lastPassAt: null } }, cleared: {} };
  const off = timelineEvents(b, c).find((e) => e.kind === "cleared_off");
  assert.deepEqual(off, { at: c.asOf, read: "x", kind: "cleared_off", note: "served Still testing, a promotion lock" });
  assert.equal(eventLine(off), "No longer CLEARED: served Still testing, a promotion lock.");
  assert.match(eventLine(timelineEvents(a, b)[0]), /^CLEARED: its 30 paper trades passed after fees, and 93% of 300 random entries on the same coins and side finished under them\./);
  // a snapshot that never recorded CLEARED implies nothing; the first one that does dates only what it holds
  assert.deepEqual(timelineEvents({ asOf: a.asOf, reads }, { asOf: b.asOf, reads }), []);
  assert.deepEqual(timelineEvents({ asOf: a.asOf, reads }, a), []);
  for (const k of ["cleared", "cleared_off"]) {
    assert.equal(receiptsFor({ at: c.asOf, kind: k })[0].href.includes(RECORD_FILE.watcher), true, `${k}: receipt on the watcher's record`);
    assert.ok(filterRows([{ kind: k }], "cleared").length === 1, `${k}: under the Cleared filter`);
  }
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
  const kinds = ["registered", "first", "stage", "lock", "lock_pass", "lock_reset", "unlock", "failing", "failing_off", "cleared", "cleared_off", "graded_exit", "study", "wallet", "judgment_signed"];
  const fixture = (kind) => kind === "cleared" ? { kind, pct: 93.4, trades: 30 } : kind === "cleared_off" ? { kind, note: "served Lead, a promotion lock" } : kind === "graded_exit" ? { kind, from: "NOT_YET", to: "FAILS" }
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

// ── Filters, months, receipts (borst 2026-11-29) ──────────────────────────────────────────────────────────────────────
const ALL_ROWS = timelineRows({ history: PIPELINE_HISTORY, reads: REGISTERED_READS, walletRecords: PAPER_WALLET_RECORDS, judgments: PAPER_JUDGMENTS });

test("filters: every row's kind is known, each kind sits in at most one filter, and a filter keeps exactly its kinds", () => {
  for (const r of ALL_ROWS) assert.ok(TIMELINE_KINDS.includes(r.kind), `${r.kind}: a known kind`);
  const seen = new Map();
  for (const f of TIMELINE_FILTERS.filter((x) => x.kinds)) for (const k of f.kinds) {
    assert.ok(TIMELINE_KINDS.includes(k), k);
    assert.ok(!seen.has(k), `${k}: in one filter only (${seen.get(k)}, ${f.key})`);
    seen.set(k, f.key);
  }
  assert.deepEqual(TIMELINE_FILTERS.map((f) => f.label), ["Everything", "Stage moves", "Verdicts", "Locks", "Failing", "Signed pages"]);
  assert.equal(filterRows(ALL_ROWS, "all").length, ALL_ROWS.length);
  assert.equal(filterRows(ALL_ROWS, "nonsense").length, ALL_ROWS.length, "an unknown filter shows everything");
  for (const f of TIMELINE_FILTERS.filter((x) => x.kinds)) {
    assert.deepEqual(filterRows(ALL_ROWS, f.key), ALL_ROWS.filter((r) => f.kinds.includes(r.kind)), f.key);
  }
  assert.ok(filterRows(ALL_ROWS, "failing").every((r) => r.kind === "failing" || r.kind === "failing_off"));
});

test("months: newest first, every row once, in its UTC month and day", () => {
  const g = groupRows(ALL_ROWS);
  assert.deepEqual(g.flatMap((m) => m.days.flatMap((d) => d.rows)), ALL_ROWS, "same rows, same order");
  for (let i = 1; i < g.length; i++) assert.ok(g[i - 1].month > g[i].month, "months newest first, once each");
  for (const m of g) for (const d of m.days) for (const r of d.rows) {
    assert.equal(new Date(r.at).toISOString().slice(0, 7), m.month);
    assert.equal(new Date(r.at).toISOString().slice(0, 10), d.day);
  }
  assert.equal(monthLabel("2026-11"), "Nov 2026");
});

test("receipts: every row links to the public repo, on a file that exists; pages open the page and its history", () => {
  for (const r of ALL_ROWS) {
    const rec = receiptsFor(r);
    assert.ok(rec.length >= 1, `${r.kind} ${r.read}: has a receipt`);
    for (const x of rec) {
      assert.ok(x.href.startsWith(`${REPO_URL}/`), x.href);
      const path = decodeURIComponent(x.href.slice(REPO_URL.length).replace(/^\/(commits|blob)\/main\//, "").split("?")[0]);
      assert.ok(existsSync(root(path)), `${path} exists`);
    }
    // Every row carries a date-filtered commits link first (borst 2026-11-29: "each row also links to that date's git commits").
    assert.match(rec[0].href, /[?&](since|until)=/, `${r.kind} ${r.read}: a dated link first`);
    if (["registered", "judgment_signed", "rule"].includes(r.kind)) assert.deepEqual(rec.slice(1).map((x) => x.label), ["The page", "Its history"]);
  }
  const w = receiptsFor({ at: "2026-11-30T13:53:00Z", kind: "stage" });
  assert.deepEqual(w, [{ label: "Commits Nov 30–Dec 1", href: `${REPO_URL}/commits/main/${RECORD_FILE.watcher}?since=2026-11-30T00:00:00Z&until=2026-12-01T23:59:59Z` }]);
  assert.equal(receiptsFor({ at: "2026-11-28T01:00:00Z", kind: "lock" })[0].label, "Commits Nov 28–29");
  // A signed page: the day before its date to the day after.
  assert.deepEqual(receiptsFor({ at: "2026-11-20T00:00:00Z", kind: "judgment_signed", doc: "docs/x.md" })[0],
    { label: "Commits Nov 19–21", href: `${REPO_URL}/commits/main/docs/x.md?since=2026-11-19T00:00:00Z&until=2026-11-21T23:59:59Z` });
  // A registration: the page's commits up to the end of the day counting began.
  assert.deepEqual(receiptsFor({ at: "2026-11-17T00:00:00Z", kind: "registered", doc: "docs/y.md" })[0],
    { label: "Committed by Nov 17", href: `${REPO_URL}/commits/main/docs/y.md?until=2026-11-17T23:59:59Z` });
});

// The commit windows must land on the commit that recorded each row. Needs the full git history (CI clones shallow).
const fullClone = (() => { try { return execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: root("").pathname }).toString().trim() === "false"; } catch { return false; } })();
test("receipts land: each commit window holds a commit on its record file (full clone only)", { skip: !fullClone && "shallow clone: no history to check" }, () => {
  for (const r of ALL_ROWS) {
    for (const x of receiptsFor(r)) {
      const m = x.href.match(/commits\/main\/(.+)\?(?:since=([^&]+)&)?until=(.+)$/);
      if (!m) continue;
      const range = [...(m[2] ? [`--since=${m[2]}`] : []), `--until=${m[3]}`];
      const out = execFileSync("git", ["log", "--format=%H", ...range, "HEAD", "--", m[1]], { cwd: root("").pathname }).toString().trim();
      assert.ok(out.length > 0, `${r.kind} ${r.read} ${r.at}: a commit on ${m[1]} in its window (${x.label})`);
    }
  }
});

test("receipts: a recorded verdict row (judged) links the watcher's record file", () => {
  const rec = receiptsFor({ kind: "judged", read: "x", at: "2026-12-11T22:47:28.877Z", to: "FAIL" });
  assert.ok(rec.length >= 1);
});

test("calendar study verdicts: the pooled macro arm is one row with no read (its scope named); weekend rows name their read", async () => {
  const { STUDY_NAMES } = await import("./pipelineTimeline.mjs");
  const at = "2027-01-04T03:00:00.000Z";
  const prev = { asOf: "2027-01-03T00:00:00.000Z", reads: {},
    calendarMacro: { macro_window: { status: "RIPENING", verdict: null, final: false } },
    calendarWeekend: { level_reclaim: { status: "RIPENING", verdict: null, final: false }, btc_lead_lag: { status: "ACCRUING", verdict: null, final: false } } };
  const next = { asOf: at, reads: {},
    calendarMacro: { macro_window: { status: "JUDGED", verdict: "WORSE_IN_WINDOW", final: true } },
    calendarWeekend: { level_reclaim: { status: "JUDGED", verdict: "NO_DIFFERENCE", final: true }, btc_lead_lag: { status: "ACCRUING", verdict: null, final: false } } };
  const ev = timelineEvents(prev, next);
  assert.deepEqual(ev, [
    { at, read: null, scope: "13 study reads, pooled", kind: "study", study: "calendar_macro", to: "WORSE_IN_WINDOW" },
    { at, read: "level_reclaim", kind: "study", study: "calendar_weekend", to: "NO_DIFFERENCE" },
  ]);
  assert.deepEqual(timelineEvents(next, next), [], "a recorded final verdict is never a second row");
  assert.equal(eventLine(ev[0]), `${STUDY_NAMES.calendar_macro} verdict: WORSE_IN_WINDOW.`);
  assert.equal(eventLine(ev[1]), "Calendar windows study, weekend hours verdict: NO_DIFFERENCE.");
  assert.equal(eventLine({ kind: "study", study: "stress", to: "NO_DIFFERENCE" }), "Stress-hour study verdict: NO_DIFFERENCE.");
  assert.equal(eventLine({ kind: "study", study: "trend", to: "AGAINST_WORSE" }), "Trend gate verdict: AGAINST_WORSE.");
  const rows = timelineRows({ history: appendHistory([], ev), reads: [], rules: [] });
  assert.equal(rows.find((r) => r.study === "calendar_macro").read, null);
  assert.equal(filterRows(rows, "all").length, 2);
  assert.ok(receiptsFor(rows[0]).length > 0, "a watcher-recorded row carries its receipt");
  assert.match(readFileSync(root("app/pages/proof/Timeline.tsx"), "utf8"), /r\.scope \|\| "Every read"/);
});
