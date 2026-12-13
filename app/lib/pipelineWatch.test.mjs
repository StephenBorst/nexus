// pipelineWatch: the watcher reports a stage change once, never a count change, never acts.
// Run: node --test app/lib/pipelineWatch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  gradedExitStatus, stateFromScorecard, diffPipeline, changeReport,
  STAGE_TRIGGERS, GRADED_EXIT_TRIGGERS, IF_THEN_PAGE, GRADED_EXIT_PAGE, SNAPSHOT_PATH,
} from "./pipelineWatch.mjs";
import { STAGES } from "./readPipeline.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const axis = ({ verdict = "PREDICTIVE", trades = 4, net = 44.9, longPct = 96, longVerdict = "BEATS_RANDOM" } = {}) => ({
  name: "basis_x_cvd", verdict,
  exitGraded: { oos: { samples: trades, netBps: net } },
  random: { bySide: { LONG: { pctBeaten: longPct, verdict: longVerdict } } },
});
const sc = (stages, ax = axis()) => ({
  asOf: "2026-10-26T00:00:00Z",
  pipeline: { reads: Object.entries(stages).map(([a, s]) => ({ axis: a, stage: s, next: "x", numbers: { events: 10 } })) },
  axes: [ax],
});

test("graded-exit bar = the prereg's words", () => {
  assert.equal(gradedExitStatus(axis()).status, "NOT_YET");
  assert.equal(gradedExitStatus(axis({ verdict: "PROMISING" })).status, "FAILS");
  assert.equal(gradedExitStatus(axis({ trades: 30, net: 0 })).status, "FAILS");
  assert.equal(gradedExitStatus(axis({ trades: 30, net: -5 })).status, "FAILS");
  assert.equal(gradedExitStatus(axis({ trades: 30, net: 12 })).status, "CLEARS");
  assert.equal(gradedExitStatus(axis({ trades: 30, net: 12, longPct: 90, longVerdict: "LEANS_ABOVE" })).status, "NOT_YET");
  assert.equal(gradedExitStatus(axis({ trades: 29, net: -50 })).status, "NOT_YET"); // under 30 a loss decides nothing
  assert.equal(gradedExitStatus(null), null);
  const page = read(GRADED_EXIT_PAGE);
  assert.match(page, /at least 30 trades/);
  assert.match(page, /falls below PREDICTIVE/);
  assert.match(page, /BEATS_RANDOM \(95%\+\)/);
});

test("an unreadable scoreboard is not a state (never a change)", () => {
  assert.equal(stateFromScorecard(null), null);
  assert.equal(stateFromScorecard({ axes: [] }), null);
});

test("same stages, different counts → no change", () => {
  const a = stateFromScorecard(sc({ r1: "REGISTERED" }));
  const b = stateFromScorecard(sc({ r1: "REGISTERED" }, axis({ trades: 9 })));
  b.reads.r1.next = "3 more"; b.reads.r1.events = 27;
  assert.deepEqual(diffPipeline(a, b).changes, []);
});

test("a stage change is reported with the page's trigger, then recorded", () => {
  const prev = stateFromScorecard(sc({ r1: "REGISTERED", r2: "REGISTERED" }));
  const cur = stateFromScorecard(sc({ r1: "LEAD", r2: "REGISTERED" }));
  const { changes, next } = diffPipeline(prev, cur);
  assert.equal(changes.length, 1);
  assert.deepEqual([changes[0].key, changes[0].from, changes[0].to], ["read:r1", "REGISTERED", "LEAD"]);
  assert.equal(changes[0].trigger, STAGE_TRIGGERS.LEAD);
  assert.deepEqual(diffPipeline(next, cur).changes, [], "once recorded, the same change isn't reported again");
});

test("a stage going back down is reported too (the served stage stands)", () => {
  const { changes } = diffPipeline(stateFromScorecard(sc({ r1: "LEAD" })), stateFromScorecard(sc({ r1: "REGISTERED" })));
  assert.equal(changes[0].to, "REGISTERED");
});

test("a FAILED graded exit is final: kept, disagreement reported as an issue", () => {
  const prev = stateFromScorecard(sc({ r1: "LEAD" }, axis({ verdict: "PROMISING" })));
  const cur = stateFromScorecard(sc({ r1: "LEAD" }, axis()));
  const { changes, issues, next } = diffPipeline(prev, cur);
  assert.deepEqual(changes, []);
  assert.equal(issues.length, 1);
  assert.equal(next.gradedExit.basis_x_cvd.status, "FAILS");
});

// borst 2026-11-20 (pipeline-if-then.md "Reads no longer retire"): RETIRED isn't a stage; the 100-event check is a label.
test("reads no longer retire: a served RETIRED is an issue and the recorded stage is kept; there's no Retired trigger", () => {
  const prev = stateFromScorecard(sc({ r1: "REGISTERED" }));
  const { changes, issues, next } = diffPipeline(prev, stateFromScorecard(sc({ r1: "RETIRED" })));
  assert.deepEqual(changes, []);
  assert.match(issues[0], /no longer a stage/);
  assert.equal(next.reads.r1.stage, "REGISTERED");
  assert.equal(STAGE_TRIGGERS.RETIRED, undefined);
});

test("a read missing from the board is kept and named; a new one is a change", () => {
  const { changes, issues, next } = diffPipeline(stateFromScorecard(sc({ r1: "REGISTERED" })), stateFromScorecard(sc({ r2: "REGISTERED" })));
  assert.equal(next.reads.r1.stage, "REGISTERED");
  assert.match(issues[0], /r1: recorded but not served/);
  assert.equal(changes[0].kind, "new_read");
});

test("graded exit change carries the prereg's trigger", () => {
  const { changes } = diffPipeline(stateFromScorecard(sc({})), stateFromScorecard(sc({}, axis({ verdict: "PROMISING" }))));
  assert.equal(changes[0].to, "FAILS");
  assert.equal(changes[0].page, GRADED_EXIT_PAGE);
});

test("every stage has a trigger, and every trigger's section is on the signed page", () => {
  const ifThen = read(IF_THEN_PAGE), prereg = read(GRADED_EXIT_PAGE);
  for (const s of STAGES) {
    assert.ok(STAGE_TRIGGERS[s], s);
    assert.ok(ifThen.includes(STAGE_TRIGGERS[s].section), `${s}: ${STAGE_TRIGGERS[s].section}`);
  }
  for (const [k, t] of Object.entries(GRADED_EXIT_TRIGGERS)) assert.ok(prereg.includes(t.section), k);
});

test("no trigger line arms anything: live money stays borst's, in person", () => {
  const all = [...Object.values(STAGE_TRIGGERS), ...Object.values(GRADED_EXIT_TRIGGERS)].flatMap((t) => t.does).join("\n");
  assert.doesNotMatch(all, /\b(arm it|turn on|set CARRY_LIVE|go live)\b/i);
  assert.match(STAGE_TRIGGERS.TRADEABLE.does.join(" "), /Live money: none/);
});

test("the PR text names the change, the page and that it doesn't merge", () => {
  const prev = stateFromScorecard(sc({ r1: "REGISTERED" }));
  const { changes } = diffPipeline(prev, stateFromScorecard(sc({ r1: "LEAD" })));
  const { title, body } = changeReport(changes, [], "2026-10-26T00:00:00Z");
  assert.equal(title, "Pipeline watch: r1 REGISTERED → LEAD");
  assert.match(body, /pipeline-if-then\.md/);
  assert.match(body, /merges only when checks are green/);
});

test("the committed snapshot reads and covers every registered read", async () => {
  const snap = JSON.parse(read(SNAPSHOT_PATH));
  const { REGISTERED_READS } = await import("./readPipeline.mjs");
  for (const r of REGISTERED_READS) assert.ok(STAGES.includes(snap.reads[r.axis]?.stage), r.axis);
  assert.ok(["NOT_YET", "CLEARS", "FAILS"].includes(snap.gradedExit.basis_x_cvd.status));
});

import { REGIME_TRIGGERS, REGIME_TEST_KEY, REGIME_PAGE } from "./pipelineWatch.mjs";
import { regimeFromMs, regimeLimitMs } from "./regimeWindow.mjs";

const rwBlock = (trades, net) => ({ exitGraded: { samples: trades, netBps: net }, r: { samples: 40, meanR: 0.2, stable: true }, random: { bySide: { LONG: { pctBeaten: 96 } } } });
const rwSc = ({ trades = 5, net = 10, verdict = "PROMISING", regime = { counts: { UP: 3, DOWN: 0, FLAT: 2 }, missing: 0 } } = {}) => ({
  asOf: "x", pipeline: { reads: [] },
  axes: [{ ...axis({ verdict }), regimeWindow: rwBlock(trades, net) }],
  holdout: { axes: [{ name: "basis_x_cvd", regimeWindow: { r: { samples: 30, meanR: 0.1 }, random: { bySide: { LONG: { pctBeaten: 85 } } } } }] },
  regimeWindow: { regime },
});
const IN = regimeFromMs() + 10 * 86_400_000;
// Only the regime-window entries (the fixture also carries the retired graded-exit line).
const rw = (d) => ({ ...d, changes: d.changes.filter((c) => /^(test|note):/.test(c.key)), issues: d.issues.filter((x) => x.startsWith(REGIME_TEST_KEY)) });

test("regime window: counting is recorded quietly; a judgment is a change carrying the page's trigger; it stays final", () => {
  const counting = stateFromScorecard(rwSc(), IN);
  assert.equal(counting.tests[REGIME_TEST_KEY].status, "COUNTING");
  const seeded = { reads: {}, gradedExit: {}, tests: { [REGIME_TEST_KEY]: { status: "COUNTING", belowPredictive: true } } };
  assert.deepEqual(rw(diffPipeline(seeded, counting)).changes, []);
  const failed = stateFromScorecard(rwSc({ trades: 31, net: -4 }), regimeLimitMs());
  const d = rw(diffPipeline(seeded, failed));
  assert.equal(d.changes[0].to, "FAILS");
  assert.equal(d.changes[0].page, REGIME_PAGE);
  assert.equal(d.changes[0].trigger, REGIME_TRIGGERS.FAILS);
  assert.match(changeReport(d.changes).title, /basis_x_cvd regime window COUNTING → FAILS/);
  // once recorded, a later recovery is an issue, never a change
  const later = rw(diffPipeline(d.next, stateFromScorecard(rwSc({ trades: 40, net: 50 }), regimeLimitMs())));
  assert.deepEqual(later.changes, []);
  assert.match(later.issues[0], /recorded FAILS, which is final/);
  assert.equal(later.next.tests[REGIME_TEST_KEY].status, "FAILS");
});

test("regime window: a grade note only inside the window, both ways; an unread board is an issue", () => {
  const seeded = { reads: {}, gradedExit: {}, tests: { [REGIME_TEST_KEY]: { status: "COUNTING", belowPredictive: true } } };
  const before = rw(diffPipeline(seeded, stateFromScorecard(rwSc({ verdict: "PREDICTIVE" }), regimeFromMs() - 1000)));
  assert.deepEqual(before.changes, [], "no note before the window opens");
  assert.equal(before.next.tests[REGIME_TEST_KEY].belowPredictive, true, "the record keeps its value before the window");
  const up = rw(diffPipeline(seeded, stateFromScorecard(rwSc({ verdict: "PREDICTIVE" }), IN)));
  assert.equal(up.changes.length, 1);
  assert.equal(up.changes[0].kind, "regime_note");
  assert.equal(up.changes[0].trigger, REGIME_TRIGGERS.NOTE);
  const down = rw(diffPipeline(up.next, stateFromScorecard(rwSc({ verdict: "NOISE" }), IN)));
  assert.equal(down.changes[0].to, "below PREDICTIVE (NOISE)");
  const unread = stateFromScorecard({ ...rwSc(), regimeWindow: { regime: { error: "rate_limited 429" } } }, IN);
  const u = rw(diffPipeline(seeded, unread));
  assert.deepEqual(u.changes, []);
  assert.match(u.issues[0], /not served/);
  assert.equal(u.next.tests[REGIME_TEST_KEY].status, "COUNTING");
});

test("every regime trigger's section is on the signed page", () => {
  const p = read(REGIME_PAGE);
  for (const [k, t] of Object.entries(REGIME_TRIGGERS)) assert.ok(p.includes(t.section), `${k}: ${t.section}`);
});

import { STRESS_TRIGGERS, STRESS_PAGE } from "./pipelineWatch.mjs";
import { VERDICT_LABELS } from "../../workers/nexus-lab-api/stressGrading.mjs";

const stressRow = ({ status = "ACCRUING", verdict = null, final = false, S = 3, C = 10, extra = {} } = {}) => ({
  status, verdict, final, counts: { STRESS: S, CALM: C, UNJUDGED: 0, pending: 0 }, label: verdict ? VERDICT_LABELS[verdict] : undefined,
  d: verdict ? -1.2 : null, p: verdict ? 0.004 : null, meanStress: verdict ? -0.6 : null, meanCalm: verdict ? 0.6 : null,
  holm: verdict ? { threshold: 0.0071 } : undefined, judgedAt: verdict ? "2027-01-10T00:00:00.000Z" : null, ...extra,
});
const stSc = (reads) => ({ asOf: "x", pipeline: { reads: [] }, axes: [], stressStudy: { reads } });
const st = (d) => ({ ...d, changes: d.changes.filter((c) => c.key.startsWith("stress:")), issues: d.issues.filter((x) => x.startsWith("stress_hours")) });

test("stress study: counts and in-between statuses are recorded quietly; a FINAL verdict is the change, with the page's trigger", () => {
  const seeded = { reads: {}, gradedExit: {}, tests: {}, stress: { level_reclaim: { status: "ACCRUING", verdict: null, final: false } } };
  for (const status of ["ACCRUING", "RIPENING", "WAITING_ON_PENDING"]) {
    assert.deepEqual(st(diffPipeline(seeded, stateFromScorecard(stSc({ level_reclaim: stressRow({ status, S: 31, C: 40 }) })))).changes, [], status);
  }
  const pending = stressRow({ status: "JUDGED", S: 30, C: 30, extra: { verdict: null, final: false, pending: "PENDING_HOLM" } });
  assert.deepEqual(st(diffPipeline(seeded, stateFromScorecard(stSc({ level_reclaim: pending })))).changes, [], "PENDING_HOLM is not final");
  const worse = stateFromScorecard(stSc({ level_reclaim: stressRow({ status: "JUDGED", verdict: "WORSE_IN_STRESS", final: true, S: 30, C: 34 }) }));
  const d = st(diffPipeline(seeded, worse));
  assert.equal(d.changes.length, 1);
  assert.deepEqual([d.changes[0].from, d.changes[0].to, d.changes[0].page], ["ACCRUING", "WORSE_IN_STRESS", STRESS_PAGE]);
  assert.equal(d.changes[0].trigger, STRESS_TRIGGERS.WORSE_IN_STRESS);
  assert.match(d.changes[0].reason, /worse in stress: STRESS -0\.60R vs CALM \+0\.60R \(d -1\.20R\), p 0\.004, Holm threshold 0\.0071, 30 STRESS \/ 34 CALM/);
  assert.equal(changeReport(d.changes).title, "Pipeline watch: stress_hours level_reclaim ACCRUING → WORSE_IN_STRESS");
  assert.match(changeReport(d.changes).body, /stress-hours-prereg\.md/);
  assert.match(changeReport(d.changes).body, /borst's go: it licenses ONE reviewed PR/);
  // recorded once, then final: the same verdict is quiet, a different one is an issue, the record stands
  assert.deepEqual(st(diffPipeline(d.next, worse)).changes, []);
  const flip = st(diffPipeline(d.next, stateFromScorecard(stSc({ level_reclaim: stressRow({ status: "JUDGED", verdict: "NO_DIFFERENCE", final: true }) }))));
  assert.deepEqual(flip.changes, []);
  assert.match(flip.issues[0], /recorded WORSE_IN_STRESS, which is final; served NO_DIFFERENCE/);
  assert.equal(flip.next.stress.level_reclaim.verdict, "WORSE_IN_STRESS");
});

test("stress study: NOT_ENOUGH_STRESS and LOWER_STILL_POSITIVE are final too; unserved or errored is an issue, never a change", () => {
  const seeded = { reads: {}, gradedExit: {}, tests: {}, stress: { oi_coil_break: { status: "ACCRUING", verdict: null, final: false } } };
  const nes = st(diffPipeline(seeded, stateFromScorecard(stSc({ oi_coil_break: stressRow({ status: "NOT_ENOUGH_STRESS", verdict: "NOT_ENOUGH_STRESS", final: true, S: 12, C: 80 }) }))));
  assert.equal(nes.changes[0].to, "NOT_ENOUGH_STRESS");
  assert.match(nes.changes[0].reason, /12 STRESS events at the limit \(needs 20\); 80 CALM/);
  const lsp = st(diffPipeline(seeded, stateFromScorecard(stSc({ oi_coil_break: stressRow({ status: "JUDGED", verdict: "LOWER_STILL_POSITIVE", final: true }) }))));
  assert.equal(lsp.changes[0].trigger, STRESS_TRIGGERS.LOWER_STILL_POSITIVE);
  assert.match(lsp.changes[0].trigger.does.join(" "), /licenses nothing/);
  const err = st(diffPipeline(seeded, stateFromScorecard({ asOf: "x", pipeline: { reads: [] }, axes: [], stressStudy: { error: "boom" } })));
  assert.deepEqual(err.changes, []);
  assert.match(err.issues[0], /stress_hours: not served \(boom\)/);
  assert.equal(err.next.stress.oi_coil_break.status, "ACCRUING", "kept as recorded");
  const missing = st(diffPipeline(seeded, stateFromScorecard(stSc({}))));
  assert.match(missing.issues[0], /oi_coil_break: recorded but not served/);
});

test("every stress verdict has a trigger on the signed page, and none arms anything", () => {
  const p = read(STRESS_PAGE);
  for (const [k, t] of Object.entries(STRESS_TRIGGERS)) assert.ok(p.includes(t.section), `${k}: ${t.section}`);
  assert.deepEqual(Object.keys(STRESS_TRIGGERS).sort(), Object.keys(VERDICT_LABELS).sort(), "one trigger per verdict the judge can give");
  const all = Object.values(STRESS_TRIGGERS).flatMap((t) => t.does).join("\n");
  assert.doesNotMatch(all, /\b(arm it|turn on|set CARRY_LIVE|go live)\b/i);
  assert.match(STRESS_TRIGGERS.WORSE_IN_STRESS.does.join(" "), /The watcher doesn't open it/);
});

test("the committed snapshot records the stress study for each of its seven reads", async () => {
  const snap = JSON.parse(read(SNAPSHOT_PATH));
  const { STRESS_STUDY } = await import("../../workers/nexus-lab-api/stressHours.mjs");
  assert.deepEqual(Object.keys(snap.stress || {}).sort(), [...STRESS_STUDY.reads].sort());
  for (const [n, r] of Object.entries(snap.stress)) assert.ok(typeof r.status === "string" && "final" in r, n);
});

// ── The trend gate (trend-gate-prereg.md, signed 2026-11-16), watched like the stress study (2026-11-17) ──────────
import { TREND_TRIGGERS, TREND_PAGE } from "./pipelineWatch.mjs";
import { TREND_VERDICT_LABELS } from "../../workers/nexus-lab-api/trendGrading.mjs";

const trendRow = ({ status = "ACCRUING", verdict = null, final = false, W = 3, A = 10, extra = {} } = {}) => ({
  status, verdict, final, counts: { WITH: W, AGAINST: A, UNLABELLED: 0, pending: 0 }, label: verdict ? TREND_VERDICT_LABELS[verdict] : undefined,
  d: verdict ? 1.2 : null, p: verdict ? 0.002 : null, meanWith: verdict ? 0.6 : null, meanAgainst: verdict ? -0.6 : null,
  holm: verdict ? { threshold: 0.0038 } : undefined, judgedAt: verdict ? "2027-02-01T00:00:00.000Z" : null, ...extra,
});
const tgSc = (reads) => ({ asOf: "x", pipeline: { reads: [] }, axes: [], trendGate: { reads } });
const tg = (d) => ({ ...d, changes: d.changes.filter((c) => c.key.startsWith("trend:")), issues: d.issues.filter((x) => x.startsWith("trend_gate")) });

test("trend gate: counts and in-between statuses are quiet; a FINAL verdict is the change, recorded once, then terminal", () => {
  const seeded = { reads: {}, gradedExit: {}, tests: {}, trend: { level_reclaim: { status: "ACCRUING", verdict: null, final: false } } };
  for (const status of ["ACCRUING", "RIPENING", "WAITING_ON_PENDING"]) {
    assert.deepEqual(tg(diffPipeline(seeded, stateFromScorecard(tgSc({ level_reclaim: trendRow({ status, W: 31, A: 40 }) })))).changes, [], status);
  }
  const pending = trendRow({ status: "JUDGED", W: 30, A: 30, extra: { pending: "PENDING_HOLM" } });
  assert.deepEqual(tg(diffPipeline(seeded, stateFromScorecard(tgSc({ level_reclaim: pending })))).changes, [], "PENDING_HOLM is not final");
  const worse = stateFromScorecard(tgSc({ level_reclaim: trendRow({ status: "JUDGED", verdict: "AGAINST_WORSE", final: true, W: 30, A: 41 }) }));
  const d = tg(diffPipeline(seeded, worse));
  assert.equal(d.changes.length, 1);
  assert.deepEqual([d.changes[0].from, d.changes[0].to, d.changes[0].page, d.changes[0].kind], ["ACCRUING", "AGAINST_WORSE", TREND_PAGE, "trend_verdict"]);
  assert.equal(d.changes[0].trigger, TREND_TRIGGERS.AGAINST_WORSE);
  assert.match(d.changes[0].reason, /worse against BTC's trend: WITH \+0\.60R vs AGAINST -0\.60R \(d \+1\.20R\), p 0\.002, Holm threshold 0\.0038, 30 WITH \/ 41 AGAINST/);
  assert.equal(changeReport(d.changes).title, "Pipeline watch: trend_gate level_reclaim ACCRUING → AGAINST_WORSE");
  assert.match(changeReport(d.changes).body, /trend-gate-prereg\.md/);
  assert.deepEqual(tg(diffPipeline(d.next, worse)).changes, []);
  const flip = tg(diffPipeline(d.next, stateFromScorecard(tgSc({ level_reclaim: trendRow({ status: "JUDGED", verdict: "NO_DIFFERENCE", final: true }) }))));
  assert.deepEqual(flip.changes, []);
  assert.match(flip.issues[0], /recorded AGAINST_WORSE, which is final; served NO_DIFFERENCE/);
  assert.equal(flip.next.trend.level_reclaim.verdict, "AGAINST_WORSE");
});

test("trend gate: NOT_ENOUGH is final with its counts; unserved or errored is an issue, never a change; stress and trend never mix", () => {
  const seeded = { reads: {}, gradedExit: {}, tests: {}, trend: { btc_lead_lag: { status: "ACCRUING", verdict: null, final: false } } };
  const ne = tg(diffPipeline(seeded, stateFromScorecard(tgSc({ btc_lead_lag: trendRow({ status: "NOT_ENOUGH", verdict: "NOT_ENOUGH", final: true, W: 12, A: 80 }) }))));
  assert.equal(ne.changes[0].to, "NOT_ENOUGH");
  assert.match(ne.changes[0].reason, /12 WITH \/ 80 AGAINST at the limit \(needs 20 on each side\)/);
  const err = tg(diffPipeline(seeded, stateFromScorecard({ asOf: "x", pipeline: { reads: [] }, axes: [], trendGate: { error: "boom" } })));
  assert.deepEqual(err.changes, []);
  assert.match(err.issues[0], /trend_gate: not served \(boom\)/);
  assert.equal(err.next.trend.btc_lead_lag.status, "ACCRUING", "kept as recorded");
  const both = diffPipeline({ reads: {}, gradedExit: {}, tests: {}, stress: {}, trend: {} },
    stateFromScorecard({ asOf: "x", pipeline: { reads: [] }, axes: [], stressStudy: { reads: { level_reclaim: stressRow({ status: "JUDGED", verdict: "NO_DIFFERENCE", final: true }) } }, trendGate: { reads: { level_reclaim: trendRow({ status: "JUDGED", verdict: "WITH_WORSE", final: true }) } } }));
  assert.deepEqual(both.changes.map((c) => c.key).sort(), ["stress:level_reclaim", "trend:level_reclaim"]);
  assert.equal(both.next.stress.level_reclaim.verdict, "NO_DIFFERENCE");
  assert.equal(both.next.trend.level_reclaim.verdict, "WITH_WORSE");
});

test("every trend verdict has a trigger on the signed page, and none arms anything", () => {
  const p = read(TREND_PAGE);
  for (const [k, t] of Object.entries(TREND_TRIGGERS)) assert.ok(p.includes(t.section), `${k}: ${t.section}`);
  assert.deepEqual(Object.keys(TREND_TRIGGERS).sort(), Object.keys(TREND_VERDICT_LABELS).sort(), "one trigger per verdict the judge can give");
  const all = Object.values(TREND_TRIGGERS).flatMap((t) => t.does).join("\n");
  assert.doesNotMatch(all, /\b(arm it|turn on|set CARRY_LIVE|go live)\b/i);
  assert.match(TREND_TRIGGERS.AGAINST_WORSE.does.join(" "), /The watcher doesn't open it/);
  assert.match(TREND_TRIGGERS.WITH_WORSE.does.join(" "), /Never a licence to trade only against the trend/);
});

test("the committed snapshot records the trend gate for each of its thirteen reads", async () => {
  const snap = JSON.parse(read(SNAPSHOT_PATH));
  const { TREND_GATE_STUDY } = await import("../../workers/nexus-lab-api/trendGate.mjs");
  assert.deepEqual(Object.keys(snap.trend || {}).sort(), [...TREND_GATE_STUDY.reads].sort());
  for (const [n, r] of Object.entries(snap.trend)) assert.ok(typeof r.status === "string" && "final" in r, n);
});

test("the routine names the trend page next to the stress page", () => {
  const r = read("docs/routines/pipeline-watch.md");
  assert.match(r, /trend_gate <read>/);
  assert.match(r, /trend-gate-prereg\.md/);
});

// ── Backwards moves: the promotion lock (pipeline-if-then.md, borst 2026-11-15) ─────────────────────────
import { LOCK_TRIGGERS, promotionLocksModule, LOCKS_MODULE_PATH } from "./pipelineWatch.mjs";
const scAt = (asOf, stages, events = 10) => ({
  asOf, axes: [axis()],
  pipeline: { reads: Object.entries(stages).map(([a, s]) => ({ axis: a, stage: s, next: "x", numbers: { events: typeof events === "number" ? events : events[a] } })) },
});
const D = (n) => new Date(Date.parse("2026-11-15T13:53:54.714Z") + n * 86_400_000).toISOString();

test("a demotion records a promotion lock and carries the Backwards moves trigger; paper keeps running", () => {
  const prev = stateFromScorecard(scAt(D(-1), { r1: "PAPER", r2: "LEAD" }, 99));
  const { changes, next } = diffPipeline(prev, stateFromScorecard(scAt(D(0), { r1: "REGISTERED", r2: "LEAD" }, 99)));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].trigger, LOCK_TRIGGERS.LOCKED);
  assert.match(changes[0].reason, /promotion locked since 2026-11-15 \(lost PAPER\): 0 of 2/);
  assert.deepEqual(next.locks, { r1: { lostStage: "PAPER", demotedAt: D(0), eventsAtDemotion: 99, cleanPasses: 0, lastPassAt: null } });
  assert.match(LOCK_TRIGGERS.LOCKED.does[0], /paper wallet keeps running/);
  assert.match(LOCK_TRIGGERS.LOCKED.does[0], /live-plan signing is refused in code/);
});

test("the lock's whole path: quiet while failing, a pass, a held re-promotion, a reset, two spaced passes + events = unlocked", () => {
  let snap = stateFromScorecard(scAt(D(-1), { r1: "PAPER" }, 99));
  const run = (n, stage, events) => { const r = diffPipeline(snap, stateFromScorecard(scAt(D(n), { r1: stage }, events))); snap = r.next; return r.changes; };
  run(0, "REGISTERED", 99);
  assert.deepEqual(run(1, "REGISTERED", 101), [], "still demoted, no pass yet: nothing to record");
  let c = run(2, "PAPER", 103);
  assert.deepEqual(c.map((x) => x.key), ["read:r1", "lock:r1"]);
  assert.equal(c[0].trigger, LOCK_TRIGGERS.HELD, "a stage back up while locked applies nothing of PAPER's section");
  assert.equal(c[1].trigger, LOCK_TRIGGERS.PASS);
  assert.equal(snap.locks.r1.cleanPasses, 1);
  assert.deepEqual(run(5, "PAPER", 108), [], "passing again inside 7 days: not counted, not news");
  c = run(6, "REGISTERED", 110);
  assert.deepEqual(c.map((x) => x.key), ["read:r1"], "dropping back below the lost stage is a second demotion: the lock restarts, count 0");
  assert.equal(c[0].trigger, LOCK_TRIGGERS.LOCKED);
  assert.deepEqual(snap.locks.r1, { lostStage: "PAPER", demotedAt: D(6), eventsAtDemotion: 110, cleanPasses: 0, lastPassAt: null });
  run(7, "PAPER", 112);
  assert.equal(snap.locks.r1.cleanPasses, 1);
  c = run(14, "PAPER", 120);
  assert.equal(snap.locks.r1.cleanPasses, 2, "two passes, 7 days apart");
  assert.match(c[0].reason, /5 more new events/);
  c = run(15, "PAPER", 125);
  assert.deepEqual(c.map((x) => [x.key, x.to]), [["lock:r1", "unlocked"]]);
  assert.equal(c[0].trigger, LOCK_TRIGGERS.UNLOCKED);
  assert.deepEqual(snap.locks, {});
  assert.deepEqual(run(16, "PAPER", 126), [], "unlocked: back to the plain rules");
});

test("a failing daily read that is not a new demotion resets a counted pass to 0", () => {
  // Lost PAPER, back at PAPER once (a pass), then served TRADEABLE: below the lost stage, so the count resets.
  let snap = stateFromScorecard(scAt(D(-1), { r1: "PAPER" }));
  snap = diffPipeline(snap, stateFromScorecard(scAt(D(0), { r1: "REGISTERED" }))).next;
  snap = diffPipeline(snap, stateFromScorecard(scAt(D(1), { r1: "PAPER" }))).next;
  assert.equal(snap.locks.r1.cleanPasses, 1);
  // PAPER → TRADEABLE is itself a demotion (restart); a flat fail at the same stage needs a lock already below it:
  const flat = { ...snap, reads: { r1: { stage: "TRADEABLE", next: "x", events: 10 } }, locks: { r1: { ...snap.locks.r1 } } };
  const r = diffPipeline(flat, stateFromScorecard(scAt(D(3), { r1: "TRADEABLE" })));
  assert.deepEqual(r.changes.map((x) => [x.key, x.trigger]), [["lock:r1", LOCK_TRIGGERS.RESET]]);
  assert.equal(r.next.locks.r1.cleanPasses, 0);
});

test("a reset only matters once a pass was counted; a read missing from the board keeps its lock", () => {
  let snap = stateFromScorecard(scAt(D(-1), { r1: "TRADEABLE" }));
  snap = diffPipeline(snap, stateFromScorecard(scAt(D(0), { r1: "LEAD" }))).next;
  const gone = diffPipeline(snap, stateFromScorecard(scAt(D(1), { r2: "REGISTERED" })));
  assert.deepEqual(gone.next.locks.r1, snap.locks.r1);
  assert.equal(diffPipeline(snap, stateFromScorecard(scAt(D(1), { r1: "EDGE" }))).changes.find((c) => c.key === "lock:r1"), undefined);
});

test("every lock trigger points at the page's Backwards moves section, and none arms anything", () => {
  const page = read(IF_THEN_PAGE);
  for (const [k, t] of Object.entries(LOCK_TRIGGERS)) {
    assert.ok(page.includes(t.section), `${k}: section ${t.section} is on the page`);
    for (const d of t.does) assert.doesNotMatch(d, /\barm (it|the)|GRADED_EXIT_LIVE_LIFT/i, k);
  }
});

test("the generated locks module is the snapshot's locks (run the watcher with --write)", async () => {
  const snap = JSON.parse(read(SNAPSHOT_PATH));
  assert.equal(read(LOCKS_MODULE_PATH), promotionLocksModule(snap.locks || {}));
  const { PROMOTION_LOCKS } = await import("./promotionLocks.mjs");
  assert.deepEqual(JSON.parse(JSON.stringify(PROMOTION_LOCKS)), Object.fromEntries(Object.keys(snap.locks || {}).sort().map((k) => [k, snap.locks[k]])));
  for (const [a, l] of Object.entries(snap.locks || {})) {
    assert.ok(snap.reads[a], `${a}: a lock on a recorded read`);
    assert.ok(["LEAD", "EDGE", "TRADEABLE", "PAPER"].includes(l.lostStage), a);
    assert.ok(Number.isFinite(l.eventsAtDemotion) && l.cleanPasses >= 0 && l.cleanPasses <= 2, a);
  }
});

test("failing labels: dated from git on the first snapshot, from the watcher's own run after; cleared = a record-only change", async () => {
  const { diffPipeline, stateFromScorecard, FAILING_SEEDS, FAILING_TRIGGERS, failingReadsModule, FAILING_MODULE_PATH } = await import("./pipelineWatch.mjs");
  const sc = (asOf, rows) => ({ asOf, pipeline: { reads: rows.map(([axis, stage, failing]) => ({ axis, stage, next: null, numbers: { events: 120 }, ...(failing ? { failing } : {}) })) } });
  const prevNoMap = { reads: { level_reclaim: { stage: "REGISTERED", next: null, events: 118 }, session_fade: { stage: "REGISTERED", next: null, events: 100 } } };
  // first run with the map: a seeded read keeps its git date, a new one gets this run's asOf
  let cur = stateFromScorecard(sc("2026-11-27T13:53:00.000Z", [["level_reclaim", "REGISTERED", ["main card: 129 events, mean R -0.1"]], ["session_fade", "REGISTERED", ["main card: 104 events, mean R -0.2, worse than random"]]]));
  let { changes, next } = diffPipeline(prevNoMap, cur);
  assert.equal(next.failing.level_reclaim.since, FAILING_SEEDS.level_reclaim);
  assert.equal(next.failing.session_fade.since, "2026-11-27T13:53:00.000Z");
  assert.deepEqual(next.failing.session_fade.reasons, ["main card: 104 events, mean R -0.2, worse than random"]);
  const fc = changes.filter((c) => c.kind === "failing");
  assert.deepEqual(fc.map((c) => [c.key, c.from, c.to]), [["failing:level_reclaim", "passing", "failing"], ["failing:session_fade", "passing", "failing"]]);
  assert.equal(fc[0].trigger, FAILING_TRIGGERS.ON);
  const page = readFileSync(new URL("../../docs/research/pipeline-if-then.md", import.meta.url), "utf8");
  for (const t of Object.values(FAILING_TRIGGERS)) assert.ok(page.includes(t.section), "the trigger names a section on the page");
  // next run: still failing = no change, date kept; one clears = a change; reasons refresh
  cur = stateFromScorecard(sc("2026-11-28T13:53:00.000Z", [["level_reclaim", "REGISTERED", ["main card: 131 events, mean R -0.1"]], ["session_fade", "REGISTERED", null]]));
  ({ changes, next } = diffPipeline({ ...prevNoMap, failing: next.failing }, cur));
  assert.equal(next.failing.level_reclaim.since, FAILING_SEEDS.level_reclaim);
  assert.deepEqual(next.failing.level_reclaim.reasons, ["main card: 131 events, mean R -0.1"]);
  assert.equal("session_fade" in next.failing, false);
  assert.deepEqual(changes.filter((c) => c.kind === "failing").map((c) => [c.key, c.to, c.trigger]), [["failing:session_fade", "passing", FAILING_TRIGGERS.OFF]]);
  // a seed never re-applies once the map exists: failing again later = that run's date
  cur = stateFromScorecard(sc("2026-12-01T13:53:00.000Z", [["level_reclaim", "REGISTERED", null], ["session_fade", "REGISTERED", null], ["session_momentum", "REGISTERED", ["x"]]]));
  ({ next } = diffPipeline({ reads: { ...prevNoMap.reads, session_momentum: { stage: "REGISTERED" } }, failing: {} }, cur));
  assert.equal(next.failing.session_momentum.since, "2026-12-01T13:53:00.000Z");
  // not served = kept as recorded, no change
  cur = stateFromScorecard(sc("2026-12-02T13:53:00.000Z", [["session_fade", "REGISTERED", null]]));
  ({ changes, next } = diffPipeline({ reads: prevNoMap.reads, failing: { level_reclaim: { since: "x", reasons: [] } } }, cur));
  assert.deepEqual(next.failing.level_reclaim, { since: "x", reasons: [] });
  assert.equal(changes.filter((c) => c.kind === "failing").length, 0);
  // the generated module matches the recorded snapshot
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  const snap = JSON.parse(read("docs/research/pipeline-stages.json"));
  assert.equal(read(FAILING_MODULE_PATH), failingReadsModule(snap.failing || {}));
});

// ── CLEARED, dated (2026-12-04) ─────────────────────────────────────────────────────────────────────────────────────
import { CLEARED_TRIGGERS } from "./pipelineWatch.mjs";
import { isCleared } from "./signalCard.mjs";

const PASS_BEAT = { recorded: true, verdict: "PASS", random: "BEAT", randomPct: 93.4, randomUsable: 300, target: 30, judgedAt: "2026-12-10T21:47:00Z" };
const clr = (at, stages, judgments, events = 99) => ({ ...stateFromScorecard(scAt(at, stages, events)), ...(judgments === undefined ? {} : { judgments }) });

test("CLEARED: the board's own rule on this run's stage, label, locks and recorded verdict; a record-only change, dated", () => {
  const prev = diffPipeline({}, clr(D(-1), { r1: "PAPER", r2: "PAPER" }, { r1: null, r2: null })).next;
  assert.deepEqual(prev.cleared, {});
  // r1 passed and its PASS beat random: CLEARED. r2's PASS didn't beat random: not cleared, no change.
  const { changes, next, issues } = diffPipeline(prev, clr(D(0), { r1: "PAPER", r2: "PAPER" }, { r1: PASS_BEAT, r2: { ...PASS_BEAT, random: "DIDNT_BEAT", randomPct: 71 } }));
  assert.deepEqual(issues.filter((i) => /verdict/.test(i)), []);
  assert.deepEqual(next.cleared, { r1: { since: D(0), judgedAt: PASS_BEAT.judgedAt, randomPct: 93.4, trades: 30 } });
  const c = changes.find((x) => x.kind === "cleared");
  assert.equal(c.trigger, CLEARED_TRIGGERS.ON);
  assert.equal(c.to, "CLEARED");
  assert.equal(changes.filter((x) => x.kind === "cleared").length, 1);
  // the watcher's rule = the board's: same inputs, same answer
  assert.equal(isCleared({ axis: "r1", stage: "PAPER", failing: null }, PASS_BEAT, {}), true);
  // staying cleared: no change, the first date kept
  const again = diffPipeline(next, clr(D(1), { r1: "PAPER", r2: "PAPER" }, { r1: PASS_BEAT, r2: null }));
  assert.equal(again.changes.filter((x) => x.kind === "cleared").length, 0);
  assert.equal(again.next.cleared.r1.since, D(0));
  // a fall: the lock and the stage break it on the same run; the reason names both
  const fell = diffPipeline(again.next, clr(D(2), { r1: "REGISTERED", r2: "PAPER" }, { r1: PASS_BEAT, r2: null }));
  const off = fell.changes.find((x) => x.kind === "cleared");
  assert.equal(off.trigger, CLEARED_TRIGGERS.OFF);
  assert.match(off.reason, /now served Still testing, a promotion lock/);
  assert.deepEqual(fell.next.cleared, {});
});

test("CLEARED: an unread verdict decides nothing (kept, reported); a stage that can't clear needs no verdict", () => {
  const cleared = { r1: { since: D(0), judgedAt: PASS_BEAT.judgedAt, randomPct: 93.4, trades: 30 } };
  const prev = { ...diffPipeline({}, clr(D(0), { r1: "PAPER", r2: "LEAD" }, { r1: PASS_BEAT })).next, cleared };
  const kept = diffPipeline(prev, clr(D(1), { r1: "PAPER", r2: "LEAD" }, {}));
  assert.deepEqual(kept.next.cleared, cleared, "unread: kept as recorded");
  assert.equal(kept.changes.filter((x) => x.kind === "cleared").length, 0);
  assert.ok(kept.issues.some((i) => /r1: its paper verdict wasn't read/.test(i)));
  assert.ok(!kept.issues.some((i) => /^r2:/.test(i)), "a Lead read can't clear: no verdict needed, nothing reported");
  const none = diffPipeline(prev, clr(D(1), { r1: "PAPER", r2: "LEAD" }, undefined));
  assert.deepEqual(none.next.cleared, cleared, "no verdicts read at all: kept as recorded");
  // never recorded and unread: not recorded, reported
  const fresh = diffPipeline({ ...prev, cleared: {} }, clr(D(1), { r1: "PAPER", r2: "LEAD" }, {}));
  assert.deepEqual(fresh.next.cleared, {});
  // a read missing from the board keeps its entry
  const gone = diffPipeline(prev, clr(D(1), { r2: "LEAD" }, {}));
  assert.deepEqual(gone.next.cleared, cleared);
});

test("every CLEARED trigger points at the page's CLEARED section, and none arms anything", () => {
  const page = read(IF_THEN_PAGE);
  for (const [k, t] of Object.entries(CLEARED_TRIGGERS)) {
    assert.ok(page.includes(t.section), `${k}: section ${t.section} is on the page`);
    for (const d of t.does) {
      assert.match(d, /^Record only/, k);
      assert.doesNotMatch(d, /\b(arm it|arm the|turn on|go live)\b|GRADED_EXIT_LIVE_LIFT/i, k);
    }
  }
});

// ── The calendar-windows study (macro-weekend-prereg.md, signed 2026-12-13), watched like the stress + trend studies ────
import { CALENDAR_TRIGGERS, CALENDAR_PAGE, CALENDAR_MACRO_KEY, MACRO_LOG_STALE_MS, calendarReason } from "./pipelineWatch.mjs";
import { CALENDAR_VERDICT_LABELS } from "../../workers/nexus-lab-api/calendarGrading.mjs";
import { runCalendarStudy } from "../../workers/nexus-lab-api/calendarStudy.mjs";
import { CALENDAR_STUDY, inWeekend } from "../../workers/nexus-lab-api/calendarWindows.mjs";

const CH = 3_600_000;
const C_START = Date.parse(CALENDAR_STUDY.from);
const calRow = ({ status = "ACCRUING", verdict = null, final = false, I = 3, O = 10, extra = {} } = {}) => ({
  status, verdict, final, counts: { IN: I, OUT: O, UNLABELLED: 0, pending: 0 }, label: verdict ? CALENDAR_VERDICT_LABELS[verdict] : undefined,
  d: verdict ? 0.9 : null, p: verdict ? 0.01 : null, meanIn: verdict ? -0.4 : null, meanOut: verdict ? 0.5 : null,
  holm: verdict ? { threshold: 0.0038 } : undefined, judgedAt: verdict ? "2027-02-01T00:00:00.000Z" : null, ...extra,
});
const calSc = ({ macro = calRow(), weekend = {}, macroLog, asOf = new Date(C_START + 20 * 24 * CH).toISOString() } = {}) => ({
  asOf, pipeline: { reads: [] }, axes: [],
  calendarStudy: { macro, weekend: { reads: weekend }, macroLog: macroLog === undefined ? { lastRead: asOf, gaps: [], uncoveredHours: 0 } : macroLog },
});
const cal = (d) => ({ ...d, changes: d.changes.filter((c) => c.key.startsWith("calendar")), issues: d.issues.filter((x) => x.startsWith("calendar_windows")) });
const calSeed = () => ({ reads: {}, gradedExit: {}, tests: {},
  calendarMacro: { [CALENDAR_MACRO_KEY]: { status: "ACCRUING", verdict: null, final: false } },
  calendarWeekend: { level_reclaim: { status: "ACCRUING", verdict: null, final: false } } });

test("calendar study: collecting is silent on both arms (ACCRUING, RIPENING, WAITING_ON_PENDING, PENDING_HOLM)", () => {
  for (const status of ["ACCRUING", "RIPENING", "WAITING_ON_PENDING"]) {
    const d = cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ macro: calRow({ status, I: 31, O: 400 }), weekend: { level_reclaim: calRow({ status, I: 40, O: 90 }) } }))));
    assert.deepEqual([d.changes, d.issues], [[], []], status);
    assert.equal(d.next.calendarMacro[CALENDAR_MACRO_KEY].in, 31, "counts recorded quietly");
  }
  const holm = calRow({ status: "JUDGED", I: 30, O: 30, extra: { pending: "PENDING_HOLM", d: 0.9, p: 0.02 } });
  assert.deepEqual(cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ weekend: { level_reclaim: holm } })))).changes, [], "PENDING_HOLM is not final");
});

test("calendar study, end to end on the real judge: the pooled macro arm and a weekend read turn final once, then stay recorded", () => {
  // Hourly events for 40 days: level_reclaim loses inside weekend hours, btc_lead_lag loses inside the macro window.
  const ats = Array.from({ length: 60 }, (_, i) => C_START + i * 24 * CH + ((i * 7) % 24) * CH + 30 * 60_000);
  const inMacro = (t) => ats.some((a) => a >= t - 30 * 60_000 && a <= t + 15 * 60_000);
  const events = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, { main: [] }]));
  for (let t = C_START; t < C_START + 40 * 24 * CH; t += CH) {
    events.level_reclaim.main.push({ t, r: inWeekend(t) ? -1 : 1 });
    events.btc_lead_lag.main.push({ t, r: inMacro(t) ? -1 : 0.5 });
  }
  const registeredAt = Object.fromEntries(CALENDAR_STUDY.reads.map((n) => [n, "2026-11-01T00:00:00Z"]));
  const macroIdx = { ats, covered: [[C_START - 10 * CH, C_START + 60 * 24 * CH]], startedAt: C_START - 10 * CH, lastRead: C_START + 59 * 24 * CH };
  const now = C_START + 59 * 24 * CH;
  const served = { asOf: new Date(now).toISOString(), pipeline: { reads: [] }, axes: [], calendarStudy: runCalendarStudy({ events, registeredAt, macroIdx, now }) };

  // Before: the same reads collecting (counts only) are silent.
  const early = { ...served, calendarStudy: runCalendarStudy({ events, registeredAt, macroIdx: { ...macroIdx, lastRead: C_START + 3 * 24 * CH }, now: C_START + 3 * 24 * CH }), asOf: new Date(C_START + 3 * 24 * CH).toISOString() };
  const quiet = cal(diffPipeline({ reads: {}, gradedExit: {}, tests: {} }, stateFromScorecard(early)));
  assert.deepEqual([quiet.changes, quiet.issues], [[], []]);

  const d = cal(diffPipeline(quiet.next, stateFromScorecard(served)));
  const byKey = Object.fromEntries(d.changes.map((c) => [c.key, c]));
  const m = byKey[`calendar:${CALENDAR_MACRO_KEY}`];
  assert.equal(m.to, "WORSE_IN_WINDOW");
  assert.equal(m.kind, "calendar_verdict");
  assert.equal(m.page, CALENDAR_PAGE);
  assert.equal(m.name, "calendar_windows macro_window (13 reads pooled)");
  assert.equal(m.trigger, CALENDAR_TRIGGERS.WORSE_IN_WINDOW);
  assert.match(m.reason, /^worse in the window: IN -0\.\d\dR vs OUT \+0\.\d\dR \(d \+0\.\d\dR\), p 0\.\d+, pooled across the 13 reads, one test at alpha 0\.05, \d+ IN \/ \d+ OUT, judged at 2027-/);
  const w = byKey["calendar_weekend:level_reclaim"];
  assert.equal(w.to, "WORSE_IN_WINDOW");
  assert.equal(w.name, "calendar_windows weekend_hours level_reclaim");
  assert.match(w.reason, /^worse in the window: IN -1\.00R vs OUT \+1\.00R \(d \+2\.00R\), p 0, Holm threshold [\d.]+, \d+ IN \/ \d+ OUT, judged at 2026-12-27/);
  // btc_lead_lag's weekend arm is judged too, and the real judge finds nothing there: a neutral verdict, recorded, licensing nothing.
  assert.equal(byKey["calendar_weekend:btc_lead_lag"].to, "NO_DIFFERENCE");
  assert.equal(byKey["calendar_weekend:btc_lead_lag"].trigger, CALENDAR_TRIGGERS.NO_DIFFERENCE);
  assert.equal(d.changes.length, 3, "nothing else: the other reads are still collecting");
  const report = changeReport(d.changes);
  assert.match(report.title, /calendar_windows macro_window \(13 reads pooled\) ACCRUING → WORSE_IN_WINDOW/);
  assert.match(report.body, /macro-weekend-prereg\.md/);
  assert.match(report.body, /OPT-IN agent switch/);

  // The next daily run: nothing new (dedupe), and a recorded final verdict never moves.
  assert.deepEqual(cal(diffPipeline(d.next, stateFromScorecard(served))).changes, []);
  const flipped = structuredClone(served);
  Object.assign(flipped.calendarStudy.macro, { verdict: "NO_DIFFERENCE", label: CALENDAR_VERDICT_LABELS.NO_DIFFERENCE });
  const f = cal(diffPipeline(d.next, stateFromScorecard(flipped)));
  assert.deepEqual(f.changes, []);
  assert.match(f.issues.join("\n"), /recorded WORSE_IN_WINDOW, which is final; served NO_DIFFERENCE/);
  assert.equal(f.next.calendarMacro[CALENDAR_MACRO_KEY].verdict, "WORSE_IN_WINDOW");
});

test("calendar study: neutral verdicts are final and license nothing; NOT_ENOUGH says its counts", () => {
  for (const v of ["NO_DIFFERENCE", "LOWER_STILL_POSITIVE", "BETTER_IN_WINDOW"]) {
    const d = cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ weekend: { level_reclaim: calRow({ status: "JUDGED", verdict: v, final: true }) } }))));
    assert.equal(d.changes.length, 1, v);
    assert.equal(d.changes[0].trigger, CALENDAR_TRIGGERS[v]);
    assert.doesNotMatch(d.changes[0].trigger.does.join(" "), /licenses ONE/);
  }
  const ne = cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ macro: calRow({ status: "NOT_ENOUGH", verdict: "NOT_ENOUGH", final: true, I: 12, O: 900 }) }))));
  assert.equal(ne.changes[0].to, "NOT_ENOUGH");
  assert.equal(ne.changes[0].reason, "12 IN / 900 OUT at the limit (needs 20 on each side)");
  assert.equal(calendarReason({ verdict: "NOT_ENOUGH", counts: {} }), "0 IN / 0 OUT at the limit (needs 20 on each side)");
});

test("every calendar verdict has a trigger on the signed page; only WORSE_IN_WINDOW licenses anything, and never by itself", () => {
  const p = read(CALENDAR_PAGE);
  for (const [k, t] of Object.entries(CALENDAR_TRIGGERS)) assert.ok(p.includes(t.section), `${k}: ${t.section}`);
  assert.deepEqual(Object.keys(CALENDAR_TRIGGERS).sort(), Object.keys(CALENDAR_VERDICT_LABELS).sort(), "one trigger per verdict the judge can give");
  const all = Object.values(CALENDAR_TRIGGERS).flatMap((t) => t.does).join("\n");
  assert.doesNotMatch(all, /\b(arm it|turn on|set CARRY_LIVE|go live)\b/i);
  const licensing = Object.entries(CALENDAR_TRIGGERS).filter(([, t]) => /licenses ONE/.test(t.does.join(" "))).map(([k]) => k);
  assert.deepEqual(licensing, ["WORSE_IN_WINDOW"]);
  assert.match(CALENDAR_TRIGGERS.WORSE_IN_WINDOW.does.join(" "), /The watcher doesn't open it/);
  assert.match(CALENDAR_TRIGGERS.BETTER_IN_WINDOW.does.join(" "), /Never a licence to trade only in the window/);
});

test("calendar study: an unread log, a refused arm or an unserved study is an issue, never a change", () => {
  const unread = cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ macro: { status: "UNREAD", error: "series_unread: study:macro:log:v1 (kv 429)", verdict: null, final: false }, macroLog: null }))));
  assert.deepEqual(unread.changes, []);
  assert.match(unread.issues.join("\n"), /macro_window: the release log is unread at the build \(series_unread: study:macro:log:v1 \(kv 429\)\)/);
  const refused = cal(diffPipeline(calSeed(), stateFromScorecard(calSc({ weekend: { level_reclaim: { status: "REFUSED", error: "no_registration", final: false, verdict: null } } }))));
  assert.match(refused.issues.join("\n"), /weekend_hours level_reclaim: REFUSED \(no_registration\)/);
  const err = cal(diffPipeline(calSeed(), stateFromScorecard({ asOf: "x", pipeline: { reads: [] }, axes: [], calendarStudy: { error: "boom" } })));
  assert.deepEqual(err.changes, []);
  assert.match(err.issues.join("\n"), /calendar_windows: not served \(boom\)/);
  assert.equal(err.next.calendarWeekend.level_reclaim.status, "ACCRUING", "kept as recorded");
});

const macroSeed = () => ({ reads: {}, gradedExit: {}, tests: {}, calendarMacro: { [CALENDAR_MACRO_KEY]: { status: "ACCRUING", verdict: null, final: false } } });
test("release log health: a late log is said every run; a gap once, the run after it closed; an unread log keeps the record", () => {
  const asOfMs = C_START + 20 * 24 * CH;
  const asOf = new Date(asOfMs).toISOString();
  const fresh = cal(diffPipeline(macroSeed(), stateFromScorecard(calSc({ macroLog: { lastRead: new Date(asOfMs - 5 * 60_000).toISOString(), gaps: [], uncoveredHours: 0 } }))));
  assert.deepEqual(fresh.issues, []);
  const late = (ageMs) => cal(diffPipeline(macroSeed(), stateFromScorecard(calSc({ macroLog: { lastRead: new Date(asOfMs - ageMs).toISOString(), gaps: [], uncoveredHours: 0 } })))).issues;
  assert.deepEqual(late(MACRO_LOG_STALE_MS), [], "at the edge is not late");
  assert.match(late(MACRO_LOG_STALE_MS + 60_000).join("\n"), /release log: last read the macro calendar .*5\.9h before the board was built\. Past ~5h50m the calendar may already have dropped/);
  assert.match(cal(diffPipeline(macroSeed(), stateFromScorecard(calSc({ macroLog: { lastRead: null, gaps: [], uncoveredHours: 0 } })))).issues.join("\n"), /never read the macro calendar/);

  const gap = { from: new Date(asOfMs - 18 * CH).toISOString(), to: new Date(asOfMs - 10 * CH).toISOString(), hours: 8 };
  const withGap = stateFromScorecard(calSc({ asOf, macroLog: { lastRead: asOf, gaps: [gap], uncoveredHours: 8 } }));
  const first = cal(diffPipeline(macroSeed(), withGap));
  assert.deepEqual(first.changes, [], "a gap is never a change");
  assert.equal(first.issues.length, 1);
  assert.match(first.issues[0], /a gap .* \(8h\) was never covered\. Events in it stay unlabelled for the macro arm \(8h uncovered since the study start\)/);
  assert.deepEqual(first.next.calendarLog.gaps, [gap]);
  // The next day: the gap closed more than 24h ago, so it is not repeated (even with no snapshot written in between).
  const nextDay = new Date(asOfMs + 24 * CH).toISOString();
  assert.deepEqual(cal(diffPipeline(macroSeed(), stateFromScorecard(calSc({ asOf: nextDay, macroLog: { lastRead: nextDay, gaps: [gap], uncoveredHours: 8 } })))).issues, []);
  // A recorded snapshot that already holds it: not repeated either.
  assert.deepEqual(cal(diffPipeline(first.next, withGap)).issues, []);
  // An unread log keeps the recorded health.
  const kept = diffPipeline(first.next, stateFromScorecard(calSc({ macro: { status: "UNREAD", error: "x", final: false }, macroLog: null })));
  assert.deepEqual(kept.next.calendarLog.gaps, [gap]);
});
