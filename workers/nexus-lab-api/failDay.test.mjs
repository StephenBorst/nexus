// The FAIL-day drill (borst 2026-12-05: "start with the FAIL verdict-day drill … so level_reclaim lands cleanly"). The
// clear-day drill (clearDay.test.mjs) rehearses the day a read clears and proves a FAIL flips nothing. This one proves a
// FAIL is SAID, everywhere, the same way: the two runs closest to their verdict were level_reclaim (26 of 30, served
// Registered under a promotion lock, failing label, its own wallet) and funding_basis_split (26 of 30, a house run,
// served Lead, failing label). Before this drill, their FAIL reached the paper run page and the graveyard only.
// Every surface below runs its real code. A FAIL ends nothing, licenses nothing and never says "proven" or "edge".
import { test } from "node:test";
import assert from "node:assert/strict";
import { proofHeadline } from "../../app/lib/proofCopy.mjs";
import { boardGroups } from "../../app/lib/signalCard.mjs";
import { statusCounts } from "../../app/lib/proofLayout.mjs";
import { statusLine } from "../../app/lib/wireStatus.mjs";
import { first30Rows } from "../../app/lib/openBoardView.mjs";
import { readRows, readStageLine } from "../../app/lib/signals.mjs";
import { bellRows } from "../../app/lib/wire.mjs";
import { alertsFor, digestText, digestState } from "../../app/lib/opsDigest.mjs";
import { graveyard } from "../../app/lib/graveyard.mjs";
import { diffPipeline, stateFromScorecard } from "../../app/lib/pipelineWatch.mjs";
import { timelineEvents, eventLine, filterRows, TIMELINE_KINDS } from "../../app/lib/pipelineTimeline.mjs";
import { paperRunForCopilot } from "../../app/lib/copilotLive.mjs";
import { paperCountLine, ofTarget } from "../../app/lib/paperRun.mjs";
import { readChecklist } from "../../app/lib/readChecklist.mjs";
import { slimVerdict, verdictWords, verdictTitle, VERDICT_NEWS_MS } from "../../app/lib/paperVerdicts.mjs";
import { slimJudgment } from "../../app/lib/wirePipeline.mjs";
import { pushPick, pushText } from "./signal-delivery.mjs";
import { recordedVerdicts, handlePaperVerdicts } from "./paperJudge.mjs";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const judgedAt = new Date(NOW - 3 * 3600e3).toISOString();
const OWN = "level_reclaim";            // own wallet, demoted + locked + failing label
const HOUSE = "funding_basis_split";    // house run, served Lead, failing label
const OK = "smart_consensus_2x";        // still counting: nothing about it may change
const NAMES = { [OWN]: "Level reclaim (4h)", [HOUSE]: "Funding high, basis low (split)", [OK]: "Smart money 2× consensus" };
const BANNED = /\bproven\b|\bprovably\b|\bedge\b|guarantee|\+EV|\bCLEARED\b(?!\.? Nothing)/i;

const row = (axis, stage, extra = {}) => ({ axis, side: "BOTH", stage, failing: null, registeredAt: "2026-11-08T00:00:00Z",
  numbers: { events: 150, meanR: -0.05, stable: false, beatsRandomPct: 40 }, ...extra });
const board = () => ({
  asOf: new Date(NOW - 20 * 60000).toISOString(),
  axes: Object.entries(NAMES).map(([name, label]) => ({ name, label, r: { samples: 200, hitRate: 38, meanR: -0.05 }, oos: { r: { samples: 150, hitRate: 37, meanR: -0.05 } } })),
  pipeline: { reads: [
    row(OWN, "REGISTERED", { paperWallet: "0x95e26e980e300c34360933b849457f42c6bd7622", failing: ["main card: 150 events, mean R −0.05"] }),
    row(HOUSE, "LEAD", { failing: ["main card: 160 events, mean R −0.02"] }),
    row(OK, "LEAD", { numbers: { events: 60, meanR: 0.3, stable: true, beatsRandomPct: 88 } }),
  ] },
});
const LOCKS = { [OWN]: { lostStage: "PAPER", demotedAt: "2026-11-15T00:00:00Z", eventsAtDemotion: 140, cleanPasses: 0, lastPassAt: null } };
const raw = (verdict, extra = {}) => ({ axis: "x", target: 30, verdict, final: true, meanNetBps: -14.2, judgedAt, trades: [], ...extra });
const RECORDED = { [OWN]: raw("FAIL"), [HOUSE]: raw("FAIL", { meanNetBps: -3.1 }) };
const verdicts = Object.fromEntries(Object.entries(RECORDED).map(([a, j]) => [a, slimVerdict(j)]));
const runs = {
  [OWN]: { ok: true, count: 31, target: 30, open: null, trades: [{ n: 31, coin: "ETH", side: "LONG", reason: "SL", outcome: "STOP", r: -1, closedAt: new Date(NOW - 2 * 3600e3).toISOString() }] },
  [HOUSE]: { ok: true, count: 30, target: 30, open: { coin: "SOL", side: "SHORT", openedAt: new Date(NOW - 3600e3).toISOString() }, trades: [] },
  [OK]: { ok: true, count: 21, target: 30, open: { coin: "BTC", side: "LONG", openedAt: new Date(NOW - 1800e3).toISOString() }, trades: [] },
};

const kv = (init = {}) => { const m = new Map(Object.entries(init)); return {
  get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); },
  list: async ({ prefix = "" } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
}; };

test("the verdicts route serves every recorded verdict, any stage, slim; never HELD / PENDING; unread is named", async () => {
  const env = { LAB_STORE: kv({ [`pjudge:${OWN}`]: JSON.stringify(RECORDED[OWN]), [`pjudge:${HOUSE}`]: JSON.stringify(RECORDED[HOUSE]),
    "pjudge:held": JSON.stringify(raw("HELD")), "pjudge:broken": "{not json", "other:key": "1" }) };
  const r = await recordedVerdicts(env);
  assert.deepEqual(Object.keys(r.verdicts), [HOUSE, OWN]);
  assert.deepEqual(r.verdicts[OWN], { recorded: true, verdict: "FAIL", target: 30, judgedAt, meanNetBps: -14.2, random: null, randomPct: null, randomUsable: null });
  assert.deepEqual(r.unread, ["broken"]);
  const res = await handlePaperVerdicts(["signals", "paper-verdicts"], new Request("https://x/signals/paper-verdicts"), env, { nowMs: NOW });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.verdicts[HOUSE].meanNetBps, -3.1);
  const down = await handlePaperVerdicts(["signals", "paper-verdicts"], new Request("https://x/signals/paper-verdicts"), { LAB_STORE: { list: async () => { throw new Error("down"); } } });
  assert.equal(down.status, 503, "a store that won't list = unread, never an empty list");
  // the slim shape reads the same through the badge's one copy
  assert.deepEqual(slimJudgment(r.verdicts[OWN]).verdict, "FAIL");
  assert.equal(slimJudgment({ ...r.verdicts[OWN], verdict: "PASS", random: "BEAT", randomPct: 93 }).random, "BEAT", "an already-slim verdict keeps its random check");
});

test("FAIL day: /proof claims nothing new, its first-30 list says each result, the graveyard lists both runs", () => {
  const sc = board();
  const h = proofHeadline(sc, NOW, { judgments: verdicts, locks: LOCKS });
  assert.equal(h.cleared, false);
  assert.equal(h.title, "");
  assert.equal(statusLine(statusCounts(boardGroups(sc.axes, sc.pipeline.reads, [], { judgments: verdicts, locks: LOCKS }))), "0 cleared · 2 leads · 1 still testing", "statusCounts without passing judgments preserves the unjudged 3-count format");
  // /proof lists each recorded first 30 as plain data, whatever the stage (openBoardView.mjs)
  const first = Object.fromEntries(first30Rows(verdicts).map((r) => [r.axis, r]));
  for (const a of [OWN, HOUSE]) { assert.equal(first[a].recorded, "fail"); assert.equal(first[a].tone, "neg"); }
  assert.equal(first[OK], undefined);
  const g = graveyard({ scorecard: sc, locks: LOCKS, judgments: verdicts });
  assert.deepEqual(g.paper.map((p) => [p.axis, p.verdict]), [[HOUSE, "FAIL"], [OWN, "FAIL"]]);
});

test("FAIL day: the Wire + bell carry one 'was judged' row per run for a week, even on a failing read; the push names it", () => {
  const sc = board();
  const rows = readRows(sc, runs, NOW, { judgments: verdicts, locks: LOCKS });
  const judged = rows.filter((r) => r.judged);
  assert.deepEqual(judged.map((r) => r.id).sort(), [`read-judged-${HOUSE}`, `read-judged-${OWN}`]);
  const own = judged.find((r) => r.id === `read-judged-${OWN}`);
  assert.equal(own.title, "A paper run finished its first 30 trades: Level reclaim · fail");
  assert.equal(own.detail, "Its 30 paper trades are recorded as a fail: −14.2 bps a trade after fees and funding. Nothing goes live. The run keeps trading as data.");
  assert.match(own.graded, /^paper run failed its first 30 · 31 trades so far · all its signals since Nov 8/);
  assert.equal(own.ts, Date.parse(judgedAt), "dated by the judgment");
  for (const r of judged) for (const t of [r.title, r.detail, r.graded]) assert.doesNotMatch(t, BANNED);
  // failing reads still make no open / close rows (unchanged); the counting read keeps its own
  assert.ok(!rows.some((r) => /^read-(open|close)-(level_reclaim|funding_basis_split)/.test(r.id)));
  assert.match(rows.find((r) => r.id.startsWith(`read-open-${OK}`)).graded, /^21 paper trades closed · /);
  // the Wire maps it with no coin tag (the title starts with "A")
  const wire = bellRows(judged, {}, NOW);
  assert.ok(wire.every((w) => w.kind === "READ" && w.coin === null && w.t === Date.parse(judgedAt)));
  // the hourly push sends the newest READ row: a judged run, with its own header
  // a verdict recorded since the last push goes first, even with a newer paper open in the same hour; once sent, it waits
  const top = pushPick(rows, { id: "read-open-old", ts: NOW - 6 * 3600e3 });
  assert.equal(top.judged, "FAIL");
  assert.match(pushText(top), /Nexus · a paper run finished its first 30 trades<\/b>\nA paper run finished its first 30 trades: /);
  assert.equal(pushPick(rows, { id: top.id, ts: NOW - 600e3 }).id.startsWith(`read-open-${OK}`), true, "after it went out, the newest row again");
  assert.equal(pushPick(rows).judged, "FAIL", "no push recorded yet: the verdict first");
  // after a week the row is gone; the stage line keeps the verdict
  const later = readRows(sc, runs, NOW + VERDICT_NEWS_MS + 3600e3, { judgments: verdicts, locks: LOCKS });
  assert.ok(!later.some((r) => r.judged));
});

test("FAIL day: the watcher records each verdict once and the timeline dates it by its judgment", () => {
  const sc = board();
  const prevCur = stateFromScorecard(sc, NOW - 86400e3);
  prevCur.verdicts = {}; prevCur.judgments = {};
  const prev = diffPipeline({ reads: {}, gradedExit: {} }, prevCur).next;
  assert.deepEqual(prev.verdicts, {});
  const cur = stateFromScorecard(sc, NOW);
  cur.verdicts = verdicts; cur.judgments = {};
  const { changes, next } = diffPipeline(prev, cur);
  const v = changes.filter((c) => c.kind === "verdict");
  assert.deepEqual(v.map((c) => [c.key, c.to]).sort(), [[`verdict:${HOUSE}`, "FAIL"], [`verdict:${OWN}`, "FAIL"]]);
  assert.match(v[0].trigger.does[0], /^Record only/);
  assert.deepEqual(next.verdicts[OWN], { verdict: "FAIL", judgedAt, trades: 30, meanNetBps: -14.2, randomPct: null });
  const ev = timelineEvents(prev, next).filter((e) => e.kind === "judged");
  assert.equal(ev.length, 2);
  assert.equal(ev.find((e) => e.read === OWN).at, judgedAt);
  assert.equal(eventLine(ev.find((e) => e.read === OWN)), "Paper run judged FAIL at 30 trades: −14.2 bps a trade after fees and funding. Nothing goes live; the run keeps trading as data.");
  assert.ok(TIMELINE_KINDS.includes("judged"));
  assert.equal(filterRows(ev, "cleared").length, 2, "the Verdicts filter keeps them");
  // the next day: nothing new, nothing rewritten; a changed record is an issue, never a write
  const again = diffPipeline(next, { ...cur, verdicts: { ...verdicts, [OWN]: { ...verdicts[OWN], verdict: "PASS" } } });
  assert.equal(again.changes.filter((c) => c.kind === "verdict").length, 0);
  assert.equal(again.next.verdicts[OWN].verdict, "FAIL");
  assert.ok(again.issues.some((i) => i.startsWith(`${OWN}: recorded verdict FAIL`)));
  // the route unread: kept, reported
  const blind = diffPipeline(next, { ...cur, verdicts: undefined });
  assert.deepEqual(blind.next.verdicts, next.verdicts);
  assert.ok(blind.issues.some((i) => /Paper verdicts weren't read/.test(i)));
});

test("FAIL day: the owner hears both FAILs once (the house run too), and the post-mortem is the one step", () => {
  const paper = [
    { axis: OWN, wallet: "0x95e2", count: 31, target: 30, closed24h: [], open: null, quiet: null, parity: "CLEAN", verdict: "FAIL", randomCheck: null, stage: "REGISTERED", lock: LOCKS[OWN], failing: ["x"] },
    { axis: HOUSE, house: true, verdict: "FAIL", randomCheck: null, meanNetBps: -3.1, target: 30, stage: "LEAD", lock: null, failing: ["x"] },
  ];
  const prev = { at: "x", stages: {}, parity: {}, verdicts: { [OWN]: null, [HOUSE]: null }, pending: [], quietEngines: null };
  const alerts = alertsFor(prev, { stages: null, pending: [], paper });
  assert.deepEqual(alerts.map((a) => a.key), [`verdict:${OWN}:FAIL`, `verdict:${HOUSE}:FAIL`]);
  for (const a of alerts) assert.match(a.text, /the 30-trade judgment is recorded: FAIL\. It licenses nothing by itself\. Nothing goes live\./);
  // no repeat next hour: the state remembers both
  const st = digestState({ asOf: NOW, stages: {}, paper, pending: [] });
  assert.deepEqual(alertsFor(st, { stages: null, pending: [], paper }), []);
  const text = digestText({ asOf: NOW, stages: null, paper, pending: [] });
  // Both post-mortems are written and listed (postmortems.mjs: level_reclaim 2026-12-18), so neither FAIL waits on borst.
  assert.match(text, /<b>Needs you<\/b>\nNothing waiting on you\./);
  assert.doesNotMatch(text, /Have Claude write the post-mortem/);
  // A FAIL with no listed post-mortem still names it as the one step. A made-up read: a real one gets its page one day.
  const unwritten = [{ ...paper[0], axis: "not_written_yet" }];
  assert.match(digestText({ asOf: NOW, stages: null, paper: unwritten, pending: [] }),
    /not_written_yet FAILED its 30-trade judgment\. Nothing goes live\.\n {2}1\. \[next\] Have Claude write the post-mortem \(docs\/research\/postmortem-not_written_yet\.md\)/);
  assert.match(text, /funding_basis_split · house run · verdict FAIL/);
  assert.match(text, /level_reclaim · 31 trades \(the first 30 judged\) · parity CLEAN · verdict FAIL/);
});

test("FAIL day: Ask Nexus, the read block and every count line say it the same way", () => {
  const c = paperRunForCopilot({ ok: true, count: 31, target: 30, trades: [] }, { axis: OWN, label: NAMES[OWN], verdict: verdicts[OWN], now: NOW });
  assert.equal(c.judgment.verdict, "FAIL");
  assert.equal(c.judgment.in_words, verdictWords(verdicts[OWN]));
  assert.equal(paperRunForCopilot({ ok: true, count: 21, target: 30, trades: [] }, { axis: OK, verdict: null }).judgment, "not judged yet");
  assert.equal(paperRunForCopilot({ ok: true, count: 21, target: 30, trades: [] }, { axis: OK }).judgment, "unread");
  assert.equal(paperCountLine({ count: 34, target: 30, exits: { target: 7, stop: 27 } }), "Paper run (separate, judged at 30): 34 trades (the first 30 judged) · 7 target · 27 stop");
  assert.equal(ofTarget(21, 30), "21 of 30");
  const list = readChecklist({ reg: board().pipeline.reads[0], judgment: { ok: true, ...RECORDED[OWN], count: 30, recorded: true }, paper: { count: 31, target: 30 }, locks: LOCKS });
  // the read block counts the JUDGED run (the judgment's own 30), never the trades after it
  assert.equal(list.rows.find((r) => r.key === "paper:count").line, "30 of 30");
  assert.equal(list.rows.find((r) => r.key === "paper:afterfees").line, "−14.2 bps a trade after fees and funding · needs above 0 · final for this run");
});

test("every other verdict reads plainly too: RESET, a PASS that didn't beat random, a PASS with its check unread", () => {
  const reset = slimVerdict(raw("RESET"));
  assert.equal(verdictTitle("Level reclaim", reset), "A paper run was reset before its first 30 trades: Level reclaim");
  assert.match(verdictWords(reset), /reset after the rules were signed/);
  const pass = slimVerdict(raw("PASS", { meanNetBps: 8.1, randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71.2, usable: 300 } }));
  assert.equal(verdictWords(pass), "Its 30 paper trades are recorded as a pass: +8.1 bps a trade after fees and funding, but they didn't beat random entries on the same coins and side (71% of 300; the bar is 90%). Not CLEARED. Nothing goes live.");
  const unread = slimVerdict(raw("PASS", { meanNetBps: 8.1, randomCheck: { verdict: "UNREAD", usable: 120 } }));
  assert.match(verdictWords(unread), /random-entry check is unread \(120 of 300 replays usable\)\. Not CLEARED\./);
  assert.equal(slimVerdict(raw("HELD")), null, "HELD is never recorded, so never a row");
  for (const v of [reset, pass, unread]) assert.doesNotMatch(verdictWords(v), /\bproven\b|\bedge\b|guarantee/i);
  // a judged PASS that didn't clear gets the judged row; its stage line says the verdict, never CLEARED
  const sc = board();
  sc.pipeline.reads[2] = { ...sc.pipeline.reads[2], stage: "PAPER", paperWallet: "0xabc" };
  const rows = readRows(sc, runs, NOW, { judgments: { [OK]: pass }, locks: {} });
  const j = rows.find((r) => r.id === `read-judged-${OK}`);
  assert.equal(j.judged, "PASS");
  assert.match(j.graded, /^paper run passed its first 30/);
  assert.equal(readStageLine(sc.pipeline.reads[2], runs[OK], false, null).startsWith("21 paper trades closed"), true);
});
