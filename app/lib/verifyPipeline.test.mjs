// public/verify/pipeline.mjs — "verify the rules were applied to the published numbers". The script carries its own
// copies of the bars, the stage rule and the lock rule (it has no dependencies); these tests keep every copy equal to
// the app's, and prove each check fails on the thing it says it catches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BARS, LOCK, RANK, NAME, REGISTRATION, FREEZE_SHA256, LOCK_RULE_FROM, API, REPO_RAW, FREEZE_PAGE, HISTORY_FILE, LOCKS_FILE,
  allowedUrl, barSentences, checkBars, stageOf, checkStages, frozenJson, checkLocks, verifyPipeline,
  CLEAR, verdictClears, checkCleared,
} from "../../public/verify/pipeline.mjs";
import { BADGE_BAR, beatsRandom } from "./badgeBar.mjs";
import { isCleared } from "./signalCard.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { PIPELINE_RULES, REGISTERED_READS, STAGE_NAME, pipelineStage } from "./readPipeline.mjs";
import { LOCK_RULE, STAGE_RANK } from "./promotionLock.mjs";
import { PIPELINE_HISTORY } from "./pipelineHistory.mjs";
import { PROMOTION_LOCKS } from "./promotionLocks.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const PAGE = readFileSync(root(FREEZE_PAGE), "utf8");
const SCRIPT = readFileSync(root("public/verify/pipeline.mjs"), "utf8");
const clone = (x) => JSON.parse(JSON.stringify(x));
// The hash the repo's own freeze test pins (read from its text, so that test isn't run twice).
const PIPELINE_BARS_FREEZE_SHA256 = readFileSync(root("app/lib/pipelineBarsFreeze.test.mjs"), "utf8").match(/PIPELINE_BARS_FREEZE_SHA256 = "([0-9a-f]{64})"/)[1];

test("the script's copies equal the app's: bars, lock rule, stage ranks and names, the freeze hash", () => {
  assert.deepEqual({ ...BARS }, { ...PIPELINE_RULES });
  assert.deepEqual({ ...LOCK }, { ...LOCK_RULE });
  assert.deepEqual({ ...RANK }, { ...STAGE_RANK });
  assert.deepEqual({ ...NAME }, { ...STAGE_NAME });
  assert.equal(FREEZE_SHA256, PIPELINE_BARS_FREEZE_SHA256);
  // Each read's lines are its own, served on the board (index.js) and read by the script — not every read has a
  // holdout line (liquidation_flush_absorb, 2026-12-08: no holdout coin has a liq:hist series), and a read with
  // no holdout line stays at Lead needing one. The fallback (REGISTRATION) is only for boards served before
  // the flags existed, when every read had both lines.
  for (const _r of REGISTERED_READS) {
    assert.equal(REGISTRATION.holdout, true, "the fallback is the old world: every read then had a holdout line");
    assert.equal(REGISTRATION.gradedExit, true, "… and a graded-exit line");
  }
  assert.deepEqual(REGISTERED_READS.filter((r) => !r.holdout).map((r) => r.axis), ["liquidation_flush_absorb"], "one read has no holdout line");
  assert.deepEqual(REGISTERED_READS.filter((r) => !r.gradedExit).map((r) => r.axis), [], "every read has a graded-exit line");
  assert.ok(!PIPELINE_HISTORY.some((e) => e.kind === "lock" && Date.parse(e.at) < Date.parse(LOCK_RULE_FROM)), "no lock before the lock rule");
});

test("no dependencies, public reads only: two node built-ins, and only the board and the public repo are fetched", () => {
  const imports = [...SCRIPT.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imports, ["node:crypto", "node:url"]);
  assert.ok(allowedUrl(`${API}/intel/axis-backtest`));
  assert.ok(allowedUrl(REPO_RAW + FREEZE_PAGE));
  for (const u of ["https://evil.example/x", "https://og.nexustradinglabs.com.evil.example/x", "https://raw.githubusercontent.com/someone/else/main/x"]) assert.ok(!allowedUrl(u), u);
  assert.match(SCRIPT, /Not checked here: the events behind the numbers/, "says what it doesn't check");
  // "Edge" / EDGE is a stage's name (Still testing → Lead → Edge → …), never a claim: dropped before the check.
  assert.doesNotMatch(SCRIPT.replace(/\b(Edge|EDGE)\b/g, ""), /\b(proven|edge|beats the market|guaranteed)\b/i);
});

test("1. the bars: the real page passes; a changed page, a missing bar or different served bars fail", () => {
  assert.ok(checkBars(PAGE, PIPELINE_RULES).every((c) => c.ok), "the signed page and the app's bars");
  const edited = PAGE.replace("At least 95% of 300", "At least 90% of 300");
  const out = checkBars(edited, PIPELINE_RULES);
  assert.equal(out[0].ok, false, "the hash catches an edit");
  assert.equal(out[1].ok, false, "and the sentence check names the bar");
  assert.equal(checkBars(PAGE, { ...PIPELINE_RULES, edgePct: 90 })[2].ok, false, "the board serving another bar");
  assert.equal(checkBars(PAGE, { ...PIPELINE_RULES, extra: 1 })[2].ok, false, "a bar the page doesn't have");
  assert.equal(checkBars(PAGE, null)[2].ok, false);
  assert.equal(barSentences().length, 7);
});

// mulberry32, a fixed seed: a failure is reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function randomRow(rand) {
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const n = Math.floor(rand() * 180);
  const meanR = Math.round((rand() - 0.45) * 100) / 100;
  const sideRnd = () => (rand() < 0.15 ? undefined : { n: Math.floor(rand() * 90), pctBeaten: Math.round(rand() * 1000) / 10, verdict: pick(["BEATS_RANDOM", "LEANS_ABOVE", "NOT_DISTINGUISHABLE", "BELOW_RANDOM", "TOO_FEW"]) });
  return {
    r: { samples: n, meanR, stable: rand() < 0.6 },
    random: { pooled: sideRnd(), bySide: { LONG: sideRnd(), SHORT: sideRnd() } },
    ...(rand() < 0.8 ? { exitGraded: { samples: Math.floor(rand() * 60), netBps: Math.round((rand() - 0.4) * 2000) / 10 } } : {}),
  };
}

test("2. the stage: the script's copy gives what the app's pipelineStage gives, on 600 seeded rows", () => {
  const rand = rng(20261129);
  for (let i = 0; i < 600; i++) {
    const side = ["BOTH", "LONG", "SHORT"][i % 3];
    const reg = { axis: `r${i}`, side, holdout: i % 4 !== 0, gradedExit: i % 5 !== 0, paperWallet: rand() < 0.5 ? "0xabc" : null };
    const oos = rand() < 0.05 ? null : randomRow(rand);
    const hold = rand() < 0.1 ? null : randomRow(rand);
    assert.deepEqual(stageOf(reg, oos, hold), pipelineStage(reg, oos, hold), `row ${i}`);
  }
});

/** A board served the way index.js serves it: pipeline.reads from pipelineStage on each axis's own oos rows. */
function board(seed = 7) {
  const rand = rng(seed);
  const axes = [], hold = [], reads = [];
  for (const r of REGISTERED_READS) {
    const oos = randomRow(rand), h = randomRow(rand);
    axes.push({ name: r.axis, oos }); hold.push({ name: r.axis, oos: h });
    reads.push({ axis: r.axis, side: r.side, registeredAt: r.registeredAt, doc: r.doc, paperWallet: r.paperWallet || null, holdout: r.holdout, gradedExit: r.gradedExit, ...pipelineStage(r, oos, h) });
  }
  return { asOf: "2026-11-29T04:53:40Z", axes, holdout: { axes: hold }, pipeline: { rules: PIPELINE_RULES, reads } };
}

test("2. the stage: a board built by the app re-runs clean; a changed stage, label, gate or number is caught", () => {
  const sc = board();
  assert.ok(checkStages(sc).every((c) => c.ok), "every read re-runs to what was served");
  const read = sc.pipeline.reads[0].axis;
  const tamper = (fn) => { const t = clone(sc); fn(t.pipeline.reads[0]); return checkStages(t).find((c) => c.read === read); };
  assert.equal(tamper((r) => { r.stage = r.stage === "PAPER" ? "LEAD" : "PAPER"; }).ok, false, "a stage the numbers don't give");
  assert.equal(tamper((r) => { r.failing = r.failing ? null : ["main card: 120 events, mean R 0"]; }).ok, false, "a label the numbers don't give");
  assert.equal(tamper((r) => { r.next = "something else"; }).ok, false);
  assert.equal(tamper((r) => { r.gates = []; }).ok, false);
  assert.equal(tamper((r) => { r.numbers = { ...r.numbers, events: r.numbers.events + 1 }; }).ok, false, "numbers that aren't its own rows'");
  const t = clone(sc); t.axes[0].oos.r.samples += 50; t.axes[0].oos.r.meanR = 1; t.axes[0].oos.r.stable = true;
  assert.equal(checkStages(t).find((c) => c.read === t.axes[0].name).ok, false, "the rows moved, the served stage didn't");
  assert.equal(checkStages(sc, "no_such_read")[0].ok, false);
  assert.equal(checkStages({}).at(0).ok, false, "no reads served = a disagreement, never a pass");
});

test("2. the stage: a read with no holdout line stays at Lead needing one, and a board that claims it has one is caught", () => {
  const sc = board();
  const lfa = sc.pipeline.reads.find((r) => r.axis === "liquidation_flush_absorb");
  assert.equal(lfa.holdout, false, "the board serves the read's own lines");
  // Put the read at Lead with the main gates passed, so the holdout line is the only thing it needs.
  const t = clone(sc);
  const row = t.axes.find((a) => a.name === "liquidation_flush_absorb").oos;
  row.r = { samples: 60, meanR: 0.5, stable: true };
  row.random = { pooled: { n: 60, pctBeaten: 99, verdict: "BEATS_RANDOM" }, bySide: { LONG: { n: 40, pctBeaten: 99, verdict: "BEATS_RANDOM" }, SHORT: { n: 20, pctBeaten: 99, verdict: "BEATS_RANDOM" } } };
  const reg = REGISTERED_READS.find((r) => r.axis === "liquidation_flush_absorb");
  const h = t.holdout.axes.find((a) => a.name === "liquidation_flush_absorb").oos;
  const served = t.pipeline.reads.find((r) => r.axis === "liquidation_flush_absorb");
  Object.assign(served, { holdout: reg.holdout, gradedExit: reg.gradedExit, ...pipelineStage(reg, row, h) });
  assert.equal(served.stage, "LEAD", "main gates passed, holdout line missing: Lead");
  assert.match(served.next, /a holdout line/, "what it needs is the line itself");
  assert.ok(checkStages(t).every((c) => c.ok), "the board with no holdout line re-runs clean");
  const lie = clone(t); lie.pipeline.reads.find((r) => r.axis === "liquidation_flush_absorb").holdout = true;
  assert.equal(checkStages(lie).find((c) => c.read === "liquidation_flush_absorb").ok, false, "a board claiming a holdout line it has no record of");
});

test("3. locks: the real record replays clean and matches the locks file", () => {
  const out = checkLocks(clone(PIPELINE_HISTORY), clone(PROMOTION_LOCKS), board());
  assert.deepEqual(out.filter((c) => c.ok === false), []);
  for (const r of Object.keys(PROMOTION_LOCKS)) assert.ok(out.some((c) => c.ok && c.read === r && /the timeline and the locks file agree/.test(c.text)), r);
  assert.deepEqual(frozenJson(readFileSync(root(LOCKS_FILE), "utf8")), JSON.parse(JSON.stringify(PROMOTION_LOCKS)), "read as JSON, never run");
  assert.deepEqual(frozenJson(readFileSync(root(HISTORY_FILE), "utf8")), JSON.parse(JSON.stringify(PIPELINE_HISTORY)));
  assert.throws(() => frozenJson("export const X = 1;"));
});

// A small record: y falls Lead → Still testing on Nov 16 (lock at 40 events), climbs back and counts clean reads.
const T = (d) => `2026-11-${String(d).padStart(2, "0")}T13:53:00Z`;
const base = () => [
  { at: T(1), read: "y", kind: "first", to: "REGISTERED", events: 10 },
  { at: T(10), read: "y", kind: "stage", from: "REGISTERED", to: "LEAD", events: 35 },
  { at: T(16), read: "y", kind: "stage", from: "LEAD", to: "REGISTERED", events: 40 },
  { at: T(16), read: "y", kind: "lock", from: "LEAD", events: 40 },
  { at: T(18), read: "y", kind: "stage", from: "REGISTERED", to: "LEAD", events: 45 },
  { at: T(18), read: "y", kind: "lock_pass", passes: 1, events: 45 },
];
const fails = (hist, locks = {}) => checkLocks(hist, locks, null).filter((c) => c.ok === false).map((c) => c.text);

test("3. locks: the rule's checks each catch what they name", () => {
  const ok = [...base(), { at: T(25), read: "y", kind: "unlock", events: 56 }];
  assert.deepEqual(fails(ok), [], "a lock that cleared by the rule: 2 clean reads 7 days apart (the second is the clearing read), 16 new events");
  assert.ok(checkLocks(ok, {}, null).some((c) => c.ok && /lock cleared on 2026-11-25 after 2 clean reads and 16 new events/.test(c.text)));
  // a fall with no lock
  assert.match(fails(base().filter((e) => e.kind !== "lock" && e.kind !== "lock_pass")).join(), /fell Lead → Still testing on 2026-11-16 with no lock recorded/);
  // a lock with no fall
  assert.match(fails(base().filter((e) => !(e.kind === "stage" && e.at === T(16)))).join(), /no fall to a lower stage recorded/);
  // a pass while below the lost stage
  assert.match(fails(base().filter((e) => !(e.kind === "stage" && e.at === T(18)))).join(), /while served Still testing, below the lost Lead/);
  // a second pass inside 7 days
  assert.match(fails([...base(), { at: T(22), read: "y", kind: "lock_pass", passes: 2, events: 50 }]).join(), /under 7 days after the last/);
  // cleared too early (the clearing read only 4 days after the first pass), or on too few new events
  assert.match(fails([...base(), { at: T(22), read: "y", kind: "unlock", events: 60 }]).join(), /after 1 clean reads, needs 2/);
  assert.match(fails([...base(), { at: T(25), read: "y", kind: "unlock", events: 50 }]).join(), /at 50 events, needs 55/);
  // a reset wipes the count: the next pass is 1 again
  assert.deepEqual(fails([...base(), { at: T(20), read: "y", kind: "stage", from: "LEAD", to: "REGISTERED", events: 46 },
    { at: T(20), read: "y", kind: "lock", from: "LEAD", events: 46 }], { y: { lostStage: "LEAD", demotedAt: T(20), eventsAtDemotion: 46, cleanPasses: 0, lastPassAt: null } }),
    [], "a second fall restarts the lock: 0 clean reads, the new fall's events");
  // the open lock vs the locks file
  const open = { lostStage: "LEAD", demotedAt: T(16), eventsAtDemotion: 40, cleanPasses: 1, lastPassAt: T(18) };
  assert.deepEqual(fails(base(), { y: open }), []);
  assert.match(fails(base(), { y: { ...open, cleanPasses: 2 } }).join(), /≠ the locks file/);
  assert.match(fails(base(), {}).join(), /≠ the locks file none/);
  assert.match(fails([], { y: open }).join(), /the timeline's open lock none/);
});

// ── 4. CLEARED ───────────────────────────────────────────────────────────────────────────────────────────────────────
const JUDGED = { ok: true, recorded: true, verdict: "PASS", target: 30, judgedAt: T(19), randomCheck: { verdict: "BEAT", pctBeaten: 93.4, usable: 300 } };

test("4. the script's CLEARED copy equals the app's: stages, 30 trades, 300 runs, 90%, 250 usable", () => {
  assert.equal(CLEAR.trades, PAPER_MIN_TRADES);
  assert.deepEqual({ runs: CLEAR.runs, beatPct: CLEAR.beatPct, minUsable: CLEAR.minUsable }, { runs: BADGE_BAR.runs, beatPct: BADGE_BAR.beatPct, minUsable: BADGE_BAR.minUsable });
  for (const s of Object.keys(STAGE_RANK)) assert.equal(CLEAR.stages.includes(s), isCleared({ axis: "z", stage: s }, { recorded: true, verdict: "PASS", random: "BEAT" }), s);
  // a recorded verdict clears in the script exactly when the app's badge reads it as cleared (the random check stored as the judge stores it)
  for (const v of [JUDGED, { ...JUDGED, verdict: "FAIL" }, { ...JUDGED, recorded: false }, { ...JUDGED, randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71, usable: 300 } },
    { ...JUDGED, randomCheck: { verdict: "UNREAD", pctBeaten: null, usable: 120 } }, { ...JUDGED, randomCheck: null }]) {
    assert.equal(verdictClears(v), v.recorded === true && beatsRandom(v), JSON.stringify(v.randomCheck));
  }
});

const cbase = () => [
  { at: T(1), read: "y", kind: "first", to: "REGISTERED", events: 10 },
  { at: T(10), read: "y", kind: "stage", from: "REGISTERED", to: "PAPER", events: 60 },
  { at: T(20), read: "y", kind: "cleared", pct: 93.4, trades: 30 },
];
const cfails = (hist, j = { y: JUDGED }, locks = {}) => checkCleared(hist, locks, j, null).filter((c) => c.ok === false).map((c) => c.text);

test("4. CLEARED: the real record replays clean; each check catches what it names", () => {
  assert.deepEqual(checkCleared(clone(PIPELINE_HISTORY), clone(PROMOTION_LOCKS), {}, null).filter((c) => c.ok === false), []);
  assert.deepEqual(cfails(cbase()), []);
  assert.ok(checkCleared(cbase(), {}, { y: JUDGED }, null).some((c) => c.ok && /cleared on 2026-11-20: served Paper, no lock, no failing label; PASS on 30 trades beat 93.4% of 300/.test(c.text)));
  // the record says it couldn't have cleared that day
  assert.match(cfails([cbase()[0], cbase()[2]]).join(), /while the record shows served Still testing/);
  assert.match(cfails([...cbase().slice(0, 2), { at: T(15), read: "y", kind: "failing", note: "x" }, cbase()[2]]).join(), /the failing label/);
  // the verdict doesn't clear, came after, or can't be read
  assert.match(cfails(cbase(), { y: { ...JUDGED, randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71, usable: 300 } } }).join(), /random check DIDNT_BEAT 71%/);
  assert.match(cfails(cbase(), { y: null }).join(), /its recorded verdict is missing/);
  assert.match(cfails(cbase(), { y: { ...JUDGED, judgedAt: T(21) } }).join(), /before its verdict was recorded/);
  assert.match(cfails(cbase(), {}).join(), /couldn't be read to check it/);
  // losing it: must follow a CLEARED, must name a break, and a break must bring it the same day
  const fall = [{ at: T(25), read: "y", kind: "stage", from: "PAPER", to: "LEAD", events: 70 }, { at: T(25), read: "y", kind: "lock", from: "PAPER", events: 70 }];
  assert.deepEqual(cfails([...cbase(), ...fall, { at: T(25), read: "y", kind: "cleared_off", note: "served Lead, a promotion lock" }]), []);
  assert.match(cfails([...cbase(), ...fall]).join(), /while cleared, with no "no longer cleared" that day/);
  assert.match(cfails([...cbase(), { at: T(25), read: "y", kind: "cleared_off" }]).join(), /shows nothing that broke that day/);
  assert.match(cfails([...cbase().slice(0, 2), { at: T(25), read: "y", kind: "cleared_off" }]).join(), /with no CLEARED before it/);
  // nothing recorded = information, never a pass or a fail
  assert.ok(checkCleared([], {}, {}, null).some((c) => c.ok === null && /nothing to replay/.test(c.text)));
});

test("the run: fetches only the public addresses it names and says nothing disagrees on a clean board", async () => {
  // the first seeded board (from 11) that serves a read at Tradeable / Paper, so the verdict fetch is exercised
  let seed = 11; while (!board(seed).pipeline.reads.some((x) => CLEAR.stages.includes(x.stage)) && seed < 400) seed++;
  const sc = board(seed);
  const asked = [];
  const files = { [`${API}/intel/axis-backtest`]: JSON.stringify(sc), [REPO_RAW + FREEZE_PAGE]: PAGE,
    [REPO_RAW + HISTORY_FILE]: readFileSync(root(HISTORY_FILE), "utf8"), [REPO_RAW + LOCKS_FILE]: readFileSync(root(LOCKS_FILE), "utf8") };
  // each read served Tradeable / Paper: its recorded verdict (none recorded yet here)
  for (const r of sc.pipeline.reads.filter((x) => CLEAR.stages.includes(x.stage))) files[`${API}/signals/paper-judge/${r.axis}`] = JSON.stringify({ ok: true, recorded: false, verdict: "ACCRUING" });
  assert.ok(Object.keys(files).some((u) => u.includes("/signals/paper-judge/")), "the seeded board has a clearable read");
  const fetchText = async (u) => { asked.push(u); if (!(u in files)) throw new Error(`unexpected ${u}`); return files[u]; };
  const res = await verifyPipeline({ fetchText });
  assert.equal(res.ok, true, res.problems.join("\n"));
  assert.deepEqual(asked.sort(), Object.keys(files).sort());
  assert.match(res.lines.join("\n"), /^Nothing disagrees\.$/m);
  const bad = clone(sc); bad.pipeline.reads[1].stage = "PAPER"; bad.pipeline.reads[1].paperWallet = null;
  files[`${API}/intel/axis-backtest`] = JSON.stringify(bad);
  const res2 = await verifyPipeline({ fetchText });
  assert.equal(res2.ok, false);
  assert.match(res2.lines.join("\n"), /disagreement\(s\)/);
});

test("the timeline page offers it, with the same command and what it doesn't check", () => {
  const page = readFileSync(root("app/pages/proof/Timeline.tsx"), "utf8");
  assert.match(page, /curl -sO https:\/\/trade\.nexustradinglabs\.com\/verify\/pipeline\.mjs/);
  assert.match(page, /node pipeline\.mjs/);
  assert.match(page, /doesn’t recount the events behind the numbers/);
  assert.match(page, /github\.com\/StephenBorst\/nexus\/blob\/main\/public\/verify\/pipeline\.mjs/);
});
