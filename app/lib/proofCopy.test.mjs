import { test } from "node:test";
import assert from "node:assert/strict";
import { callsRecordLine, callersLine } from "./proofCopy.mjs";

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

test("retired graded exits agree with the recorded snapshot", async () => {
  const { RETIRED_GRADED_EXITS } = await import("./proofCopy.mjs");
  const { readFileSync } = await import("node:fs");
  const snap = JSON.parse(readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8"));
  for (const axis of Object.keys(RETIRED_GRADED_EXITS)) assert.equal(snap.gradedExit[axis]?.status, "FAILS", axis);
  for (const [axis, g] of Object.entries(snap.gradedExit)) if (g.status === "FAILS") assert.ok(RETIRED_GRADED_EXITS[axis], `${axis} FAILS in the snapshot but /proof doesn't say Retired`);
});

// borst 2026-11-20 (pipeline-if-then.md "Reads no longer retire").
test("reads no longer retire: nothing in the snapshot is RETIRED", async () => {
  const { readFileSync } = await import("node:fs");
  const snap = JSON.parse(readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8"));
  for (const [axis, r] of Object.entries(snap.reads)) assert.notEqual(r.stage, "RETIRED", axis);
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
