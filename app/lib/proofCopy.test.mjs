import { test } from "node:test";
import assert from "node:assert/strict";
import { pipelineLine, countingSince, callsRecordLine, callersLine } from "./proofCopy.mjs";

test("pipelineLine: under the bar says how many it needs", () => {
  const l = pipelineLine({ stage: "REGISTERED", next: "21 more out-of-sample events", numbers: { events: 9 } }, 30);
  assert.equal(l.text, "9 events · needs 30");
  assert.equal(l.sub, "");
  assert.equal(l.state, "counting");
  assert.equal(pipelineLine({ stage: "REGISTERED", numbers: { events: 1 } }).text, "1 event · needs 30");
  assert.equal(pipelineLine({ stage: "REGISTERED" }).text, "0 events · needs 30");
});

test("pipelineLine: past the count but still REGISTERED says what it still needs, never \"failing\" without the label", () => {
  // borst 2026-11-29 (pipeline-if-then.md "What we say", Nov 29 note): only the served 100-event label says failing.
  const l = pipelineLine({ stage: "REGISTERED", next: "mean R > 0 with both halves agreeing", reasons: ["mean R -0.76"], numbers: { events: 31 } }, 30);
  assert.equal(l.text, "31 events · Still testing");
  assert.equal(l.sub, "Hasn't passed its first bar. Needs mean R > 0 with both halves agreeing.");
  assert.equal(l.state, "counting");
  assert.doesNotMatch(`${l.text} ${l.sub}`, /fail/i);
  assert.equal(pipelineLine({ stage: "REGISTERED", numbers: { events: 30 } }, 30).text, "30 events · Still testing");
  assert.equal(pipelineLine({ stage: "REGISTERED", numbers: { events: 30 } }, 30).sub, "Hasn't passed its first bar.");
});

test("pipelineLine: an advanced read names its stage and what's next", () => {
  // The holdout caveat comes from the SERVED gates (a holdout bar still in the way), never from a second copy of the bar.
  const holdGates = [{ key: "holdout_events", now: 12, bar: 30, met: false }];
  const l = pipelineLine({ stage: "LEAD", next: "95% vs random on its side", numbers: { events: 34 }, gates: [{ key: "random", now: 60, bar: 95, met: false }, ...holdGates] }, 30);
  assert.equal(l.text, "34 events · Lead");
  assert.equal(l.sub, "A lead. Not an edge yet. Hasn't repeated on coins it was never picked on. Next: 95% vs random on its side.");
  const m = pipelineLine({ stage: "LEAD", numbers: { events: 53, meanR: 0.23, holdoutEvents: 36, holdoutMeanR: 0.22, holdoutBeatsRandomPct: 90 } }, 30);
  assert.equal(m.sub, "A lead. Not an edge yet. Mean +0.23R.");
  assert.ok(/Hasn't repeated/.test(pipelineLine({ stage: "LEAD", numbers: { events: 35, meanR: 0.2 }, gates: [{ key: "holdout_r", met: false }, { key: "holdout_random", met: false }] }).sub));
  assert.ok(/Hasn't repeated/.test(pipelineLine({ stage: "LEAD", numbers: { events: 35, meanR: 0.2 }, gates: [{ key: "holdout_r", met: true }, { key: "holdout_random", met: false }] }).sub), "half a holdout bar is still a bar");
  assert.ok(!/Hasn't repeated/.test(pipelineLine({ stage: "LEAD", numbers: { events: 35, meanR: 0.2, holdoutEvents: 2 }, gates: [{ key: "random", met: false }] }).sub), "the served gates decide, not the numbers");
  assert.equal(pipelineLine({ stage: "TRADEABLE", numbers: { events: 60 } }).text, "60 events · Tradeable");
});

test("countingSince: earliest registration date, UTC", () => {
  assert.equal(countingSince([{ registeredAt: "2026-10-20T00:00:00Z" }, { registeredAt: "2026-10-17T00:00:00Z" }]), "Oct 17");
  assert.equal(countingSince([]), "");
  assert.equal(countingSince([{ registeredAt: "nope" }]), "");
});

test("callsRecordLine: the full record first, 'most calls lose' only while true", () => {
  const l = callsRecordLine({ resolved: 383, wins: 142, hitRate: 37.1, avgR: -0.15 });
  assert.equal(l.record, "All 383 resolved public calls: 37% hit · −0.15R average.");
  assert.equal(l.caveat, "Most calls lose. Below are the best, not the typical.");
  assert.equal(l.avgR, -0.15);
  const up = callsRecordLine({ resolved: 1200, hitRate: 55, avgR: 0.2 });
  assert.equal(up.record, "All 1,200 resolved public calls: 55% hit · +0.20R average.");
  assert.equal(up.caveat, "Below are the best, not the typical.");
  assert.equal(callsRecordLine({ resolved: 0 }), null);
  assert.equal(callsRecordLine(undefined), null);
});

test("callersLine: the board's entry rule, and that callers aren't tested against chance", () => {
  assert.equal(callersLine(1), "1 caller qualifies for the board: 5+ graded calls and a positive record. Not tested against chance.");
  assert.equal(callersLine(3, 5), "3 callers qualify for the board: 5+ graded calls and a positive record. Not tested against chance.");
  assert.equal(callersLine(0), "No caller qualifies for the board yet: 5+ graded calls and a positive record.");
});

test("retired graded exits agree with the recorded snapshot, and read plainly", async () => {
  const { RETIRED_GRADED_EXITS, retiredGradedExit, retiredLine } = await import("./proofCopy.mjs");
  const { readFileSync } = await import("node:fs");
  const snap = JSON.parse(readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8"));
  for (const axis of Object.keys(RETIRED_GRADED_EXITS)) assert.equal(snap.gradedExit[axis]?.status, "FAILS", axis);
  for (const [axis, g] of Object.entries(snap.gradedExit)) if (g.status === "FAILS") assert.ok(RETIRED_GRADED_EXITS[axis], `${axis} FAILS in the snapshot but /proof doesn't say Retired`);
  assert.equal(retiredLine(retiredGradedExit("basis_x_cvd")), "Retired Oct 26, 2026: the read fell to PROMISING, below PREDICTIVE. The paper wallet stays as a record.");
  assert.equal(retiredGradedExit("nope"), null);
  assert.equal(retiredLine(null), "");
});

// borst 2026-11-20 (pipeline-if-then.md "Reads no longer retire").
test("reads no longer retire: nothing in the snapshot is RETIRED; the old retirements are said once on their rows", async () => {
  const { RETIRED_UNDER_OLD_RULE, oldRetirementLine, failingLine, NO_RETIRE_LINE, BADGE_RECHECK_LINE } = await import("./proofCopy.mjs");
  const { readFileSync } = await import("node:fs");
  const snap = JSON.parse(readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8"));
  for (const [axis, r] of Object.entries(snap.reads)) assert.notEqual(r.stage, "RETIRED", axis);
  assert.deepEqual(Object.keys(RETIRED_UNDER_OLD_RULE).sort(), ["confluence_follow", "level_reclaim", "session_momentum"], "a closed list: nothing retires any more");
  assert.equal(oldRetirementLine("session_momentum"), "Retired Nov 13 under the old rule (112 new events, mean \u22120.33R); that rule ended Nov 20.");
  assert.equal(oldRetirementLine("level_reclaim"), "Retired Nov 20 under the old rule (118 new events, mean 0.00R); that rule ended Nov 20.");
  assert.equal(oldRetirementLine("nope"), "");
  assert.equal(failingLine({ failing: ["main card: 118 events, mean R 0"] }), "Failing the 100-event check (main card: 118 events, mean R 0). Keeps running; re-checked daily.");
  assert.equal(failingLine({ failing: null }), "");
  assert.equal(NO_RETIRE_LINE, "Nov 20: reads no longer retire. Every read keeps running; only CLEARED is a claim.");
  assert.equal(BADGE_RECHECK_LINE, "Cleared reads are re-checked daily; a read that falls back loses the badge.");
  for (const l of [NO_RETIRE_LINE, BADGE_RECHECK_LINE]) assert.doesNotMatch(l, /proven|edge/i);
});

test("pipelineLine: the failing label and an old retirement ride on the row's line", () => {
  const l = pipelineLine({ axis: "level_reclaim", stage: "REGISTERED", next: "mean R > 0 with both halves agreeing", numbers: { events: 118 }, failing: ["main card: 118 events, mean R 0"] }, 30);
  assert.equal(l.text, "118 events · Still testing · failing");
  assert.equal(l.state, "failing");
  assert.equal(l.sub, "Hasn't passed its first bar. Needs mean R > 0 with both halves agreeing. Failing the 100-event check (main card: 118 events, mean R 0). Keeps running; re-checked daily. Retired Nov 20 under the old rule (118 new events, mean 0.00R); that rule ended Nov 20.");
  const lead = pipelineLine({ stage: "LEAD", numbers: { events: 140, meanR: 0.2 }, failing: ["holdout: 100 events, mean R -0.1"] }, 30);
  assert.equal(lead.state, "failing");
  assert.equal(lead.text, "140 events · Lead · failing");
  assert.match(lead.sub, /^A lead\. Not an edge yet\..*Failing the 100-event check \(holdout/);
  assert.equal(pipelineLine({ stage: "LEAD", numbers: { events: 40, meanR: 0.2 } }, 30).state, "advanced", "no label, no change");
});

test("pipelineLine: an Edge read states the Edge line from pipeline-if-then.md", () => {
  const e = pipelineLine({ stage: "EDGE", next: "1 more graded-exit trades", numbers: { events: 60 } }, 30);
  assert.equal(e.text, "60 events · Edge");
  assert.ok(e.sub.startsWith("Beats random on new data and on coins it was never picked on. Not tested as a trade yet."));
  assert.ok(/Next: 1 more graded-exit trades\./.test(e.sub));
});

test("proofHeadline: no claim until a read is CLEARED (served Tradeable/Paper, net positive, no lock, recorded paper PASS) on a fresh board", async () => {
  const { proofHeadline, HEADLINE_DEFAULT, HEADLINE_MAX_AGE_MS } = await import("./proofCopy.mjs");
  const now = Date.parse("2026-11-05T03:00:00Z");
  const asOf = "2026-11-05T02:53:15.484Z";
  const read = (stage, exitTrades, exitNetBps, axis = "level_reclaim") => ({ axis, stage, numbers: { events: 68, meanR: 0.38, exitTrades, exitNetBps } });
  const board = (...reads) => ({ asOf, axes: [], pipeline: { reads } });
  // The default holds while nothing has cleared, and whenever the board can't be trusted.
  assert.equal(HEADLINE_DEFAULT.title, "No bot has cleared for real money yet.");
  for (const sc of [null, undefined, { failed: true, axes: [] }, { axes: [] }, board(read("EDGE", 31, -0.8)), board(read("LEAD", 0, 0))]) {
    assert.deepEqual(proofHeadline(sc, now), HEADLINE_DEFAULT);
  }
  // Since 2026-11-17 (pipeline-if-then.md § "Board layout and the CLEARED badge"): served Tradeable with a positive
  // exit net is NOT a claim on its own. It needs the full ladder: no promotion lock and a RECORDED paper PASS.
  const PASS = { recorded: true, verdict: "PASS", randomCheck: { verdict: "BEAT", pctBeaten: 93 } }; // badge bar v2
  const tradeable = board(read("TRADEABLE", 37, 18.6), read("LEAD", 4, 216.7, "oi_div_reversal_4h"));
  assert.deepEqual(proofHeadline(tradeable, now, { judgments: { level_reclaim: { recorded: true, verdict: "PASS", randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 60 } } } }), HEADLINE_DEFAULT, "a PASS that didn't beat random entries makes no claim");
  assert.deepEqual(proofHeadline(tradeable, now), HEADLINE_DEFAULT, "Tradeable, still on paper: no claim");
  assert.deepEqual(proofHeadline(tradeable, now, { judgments: { level_reclaim: { recorded: false, verdict: "ACCRUING" } } }), HEADLINE_DEFAULT);
  assert.deepEqual(proofHeadline(tradeable, now, { judgments: { level_reclaim: { recorded: true, verdict: "FAIL" } } }), HEADLINE_DEFAULT);
  assert.deepEqual(proofHeadline(tradeable, now, { judgments: { level_reclaim: PASS }, locks: { level_reclaim: { lostStage: "PAPER" } } }), HEADLINE_DEFAULT, "a promotion lock holds the claim back");
  const h = proofHeadline(tradeable, now, { judgments: { level_reclaim: PASS } });
  assert.equal(h.cleared, true);
  assert.equal(h.title, "A read cleared the bar: level_reclaim.", "the board's label when it has one, else the id");
  assert.equal(h.sub, "37 graded-exit trades on new data, net positive after fees, then 30 paper trades passed after fees and beat 90% of random entries. As of Nov 5.");
  assert.ok(!/proven/i.test(h.title + h.sub), "a cleared read is never called proven");
  // It falls back the moment the grade does, and a stale or future-dated board makes no claim, even with a PASS.
  const j = { judgments: { level_reclaim: PASS, x_read: PASS } };
  assert.deepEqual(proofHeadline(board(read("EDGE", 38, -3.1)), now, j), HEADLINE_DEFAULT, "a paper PASS without the scoreboard ladder is no claim");
  assert.deepEqual(proofHeadline(board(read("TRADEABLE", 37, 18.6)), now + HEADLINE_MAX_AGE_MS + 60000, j), HEADLINE_DEFAULT);
  assert.deepEqual(proofHeadline({ ...board(read("TRADEABLE", 37, 18.6)), asOf: "2026-11-06T00:00:00Z" }, now, j), HEADLINE_DEFAULT);
  assert.deepEqual(proofHeadline({ ...board(read("TRADEABLE", 37, 18.6)), asOf: undefined }, now, j), HEADLINE_DEFAULT);
  // A stage label alone isn't enough: the served money line must be positive too.
  assert.deepEqual(proofHeadline(board(read("TRADEABLE", 37, -1)), now, j), HEADLINE_DEFAULT);
  // Two cleared reads are both named.
  const two = proofHeadline(board(read("PAPER", 40, 12), read("TRADEABLE", 31, 5, "x_read")), now, j);
  assert.equal(two.title, "2 reads cleared the bar.");
  assert.equal(two.sub, "level_reclaim (40 graded-exit trades), x_read (31 graded-exit trades), each net positive after fees on new data, then 30 paper trades passed after fees and beat 90% of random entries. As of Nov 5.");
});

test("the /proof headline is computed, not typed: FeaturedLead renders proofHeadline", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../pages/proof/FeaturedLead.tsx", import.meta.url), "utf8");
  assert.match(src, /proofHeadline\(/);
  assert.ok(!/>\s*No bot has cleared for real money yet\./.test(src), "the default line lives in proofCopy.mjs, not typed into the page");
});

test("PLAIN_WORDS: every tier word the signal board prints has a plain line; no tier is called proven or an edge", async () => {
  const { PLAIN_WORDS } = await import("./proofCopy.mjs");
  const { readFileSync } = await import("node:fs");
  const board = readFileSync(new URL("../pages/proof/SignalBoard.tsx", import.meta.url), "utf8");
  const shown = [...board.matchAll(/label: "([A-Z]+)"/g)].map((m) => m[1]);
  assert.ok(shown.length >= 4, "found the board's tier labels");
  const terms = new Set(PLAIN_WORDS.map((w) => w.term));
  for (const t of shown) assert.ok(terms.has(t), `plain line for ${t}`);
  assert.ok(terms.has("R") && terms.has("bps"));
  for (const w of PLAIN_WORDS) assert.doesNotMatch(w.text, /\bproven\b|\bedge\b/i, w.term);
});

test("engine notes: one per engine wallet in wrangler's ENGINE_CALLER_ADDRESSES, no results promised", async () => {
  const { ENGINE_NOTES, engineNote } = await import("./proofCopy.mjs");
  const { readFileSync } = await import("node:fs");
  const toml = readFileSync(new URL("../../workers/nexus-lab-api/wrangler.toml", import.meta.url), "utf8");
  const engines = /^ENGINE_CALLER_ADDRESSES = "([^"]+)"/m.exec(toml)[1].split(",").map((a) => a.trim().toLowerCase()).sort();
  assert.deepEqual(Object.keys(ENGINE_NOTES).sort(), engines);
  for (const t of Object.values(ENGINE_NOTES)) assert.ok(!/proven|edge|profit|guarantee|win rate/i.test(t), t);
  assert.equal(engineNote("0x3B2CD0961AEC641FB9C821661D173EEDF1BCFBE4"), ENGINE_NOTES["0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4"]);
  assert.equal(engineNote("0xd9f7b3273b504e1473c3faba6341299d0ec9b449"), null, "Apex Tape is a person now, no engine line");
  assert.equal(engineNote("0xperson"), null);
});

// borst 2026-12-03: Ember is v3.1.0 (short-only shelf flush), Ember M is B-INV v1.2.0 (short-only trap hunter). Rule only.
test("engine notes: Ember and Ember M describe the live v3.1.0 and B-INV v1.2.0 rules; the third wallet is unchanged", async () => {
  const { ENGINE_NOTES, engineNote } = await import("./proofCopy.mjs");
  assert.equal(engineNote("0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4"), "Shorts only. A 1h close below the prior 24h shelf, with volume, enters just under the shelf, or straight in on a hard flush. One target at 1.5R.");
  assert.equal(engineNote("0x493dc0ce72b8b761844cb25bc17b6aff9a28c086"), "Shorts only. Fades a failed long breakout: a 1h pierce above the prior 24h resistance that closes back below it. One target at 0.75R.");
  assert.equal(engineNote("0x493Dc0CE72b8b761844Cb25bC17B6AFF9A28C086"), ENGINE_NOTES["0x493dc0ce72b8b761844cb25bc17b6aff9a28c086"], "checksummed lookups still resolve");
  assert.equal(ENGINE_NOTES["0xbce4b16be2088696d11d271ad29149f2dd97f432"], "Two scanners: shorts under a broken 24h shelf in a 4h downtrend, and band + RSI momentum with the 4h trend. Half off at 1.5R, the rest trails 1R behind.", "not touched");
  for (const k of ["0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4", "0x493dc0ce72b8b761844cb25bc17b6aff9a28c086"]) {
    assert.doesNotMatch(ENGINE_NOTES[k], /breaks of the prior|half off|rest at 3R|breakout track/i, "the scrapped rules are gone");
  }
});
