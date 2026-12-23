import { test } from "node:test";
import assert from "node:assert/strict";
import { callsRecordLine, callersLine, proofHeadline, HEADLINE_DEFAULT, HEADLINE_MAX_AGE_MS, PROOF_LINE } from "./proofCopy.mjs";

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
  assert.equal(callersLine(1), "1 caller qualifies for the board: 5+ closed calls and a positive record. Not tested against chance.");
  assert.equal(callersLine(3, 5), "3 callers qualify for the board: 5+ closed calls and a positive record. Not tested against chance.");
  assert.equal(callersLine(0), "No caller qualifies for the board yet: 5+ closed calls and a positive record.");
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

test("proofHeadline: names a strategy only while the registry says it is live; no number earns it", () => {
  const now = Date.parse("2026-12-23T03:00:00Z"), asOf = "2026-12-23T02:53:15.484Z";
  const board = (over = {}) => ({ asOf, axes: [{ name: "btc_lead_lag", label: "BTC impulse, lagging alt follows (1h)" }],
    pipeline: { reads: [{ axis: "btc_lead_lag", live: true, numbers: { events: 400, meanR: 0.9, beatsRandomPct: 100, exitNetBps: 90 } }, { axis: "level_reclaim", numbers: {} }] }, ...over });
  assert.deepEqual(proofHeadline(board(), now), HEADLINE_DEFAULT, "the registry decides: a served flag or a great record is no claim");
  const live = { live: (axis) => axis === "btc_lead_lag" };
  const h = proofHeadline(board(), now, live);
  assert.deepEqual([h.cleared, h.axes, h.title], [true, ["btc_lead_lag"], "Live now: BTC impulse, lagging alt follows."]);
  assert.match(h.sub, /^Switched live by hand\. .*losses included\. As of Dec 23\.$/);
  for (const sc of [null, undefined, { failed: true }, { axes: [] }, board({ asOf: undefined }), board({ asOf: "2026-12-24T00:00:00Z" })]) assert.deepEqual(proofHeadline(sc, now, live), HEADLINE_DEFAULT);
  assert.deepEqual(proofHeadline(board(), now + HEADLINE_MAX_AGE_MS + 60000, live), HEADLINE_DEFAULT, "a stale board claims nothing");
  for (const t of [h.title, h.sub, PROOF_LINE]) assert.doesNotMatch(t, /proven|edge|cleared/i);
});

test("no story headline on /proof", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../pages/proof/index.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /FeaturedLead|FamilyRadar|longs made money/);
  assert.ok(!/>\s*No (bot|strategy) has cleared for real money yet\./.test(src), "the default line lives in proofCopy.mjs, not typed into the page");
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
