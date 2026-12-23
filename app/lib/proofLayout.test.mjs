// The /proof reads half, visual-first (proofLayout.mjs + the page): counts from the board's own groups, mean R never
// alone, gates as tracks not progress bars, paper as a count only where a run exists, and the layout wiring.
// Run: node --test app/lib/proofLayout.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { statusCounts, randomWord, vsRandomCards, RANDOM_WORDS } from "./proofLayout.mjs";
import { baselineVerdict } from "../../workers/nexus-lab-api/backtest.mjs";
import { boardGroups } from "./signalCard.mjs";

const page = (f) => readFileSync(new URL(`../pages/proof/${f}`, import.meta.url), "utf8");

// btc_lead_lag as served 2026-11-21 01:53 UTC (GET /intel/axis-backtest): a LEAD at +0.19R that beat 0% of random.
const BTC_LEAD_LAG = {
  name: "btc_lead_lag", label: "BTC impulse, lagging alt follows", verdict: "PREDICTIVE",
  oos: {
    r: { samples: 97, meanR: 0.19, stable: true },
    sides: { LONG: { events: 23, r: { meanR: -1 } }, SHORT: { events: 74, r: { meanR: 0.55 } } },
    random: { pooled: { verdict: "BELOW_RANDOM", pctBeaten: 0, randomMedianR: 0.5 }, bySide: { LONG: { pctBeaten: 4.7, randomMedianR: -0.78 }, SHORT: { pctBeaten: 0.3, randomMedianR: 0.85 } } },
  },
};
const REG_LEAD = {
  axis: "btc_lead_lag", stage: "LEAD", numbers: { events: 97, meanR: 0.19, beatsRandomPct: 0 },
  next: "beat 95% of random entries (now 0%) · longs beat ≥ 50% of random longs (now 4.7%)",
  gates: [{ key: "random", label: "beats random entries", now: 0, bar: 95, unit: "%", met: false }, { key: "random_long", label: "longs vs random longs", now: 4.7, bar: 50, unit: "%", met: false }],
};

test("statusCounts: from the board's own groups; a group the board left out counts 0", () => {
  const axes = [BTC_LEAD_LAG, { name: "t1", label: "t1", oos: null }, { name: "t2", label: "t2" }];
  const reads = [REG_LEAD, { axis: "t1", stage: "REGISTERED", numbers: { events: 4 } }, { axis: "t2", stage: "REGISTERED", numbers: { events: 9 } }];
  const groups = boardGroups(axes, reads, []);
  assert.deepEqual(statusCounts(groups), { cleared: 0, lead: 1, testing: 2 });
  assert.deepEqual(statusCounts(null), { cleared: 0, lead: 0, testing: 0 });
});

test("statusCounts: a recorded FAIL is counted as failed and out of its group, so the four sum to the board", () => {
  const axes = [BTC_LEAD_LAG, { name: "t1", label: "t1", oos: null }, { name: "t2", label: "t2" }];
  const reads = [REG_LEAD, { axis: "t1", stage: "REGISTERED", numbers: { events: 4 } }, { axis: "t2", stage: "REGISTERED", numbers: { events: 9 } }];
  const groups = boardGroups(axes, reads, []);
  const total = (c) => c.cleared + c.lead + c.testing + (c.failed ?? 0);
  const failT1 = { t1: { recorded: true, verdict: "FAIL" } };
  assert.deepEqual(statusCounts(groups, failT1), { cleared: 0, lead: 1, testing: 1, failed: 1 });
  assert.equal(total(statusCounts(groups, failT1)), total(statusCounts(groups)), "counted once, never twice, never dropped");
  // A FAIL on a read in the Leads group comes out of Leads.
  assert.deepEqual(statusCounts(groups, { [REG_LEAD.axis]: { recorded: true, verdict: "FAIL" } }), { cleared: 0, lead: 0, testing: 2, failed: 1 });
  // Only a RECORDED FAIL counts: a PASS, a RESET, an unrecorded one or no verdicts at all move nothing.
  for (const j of [{ t1: { recorded: true, verdict: "PASS" } }, { t1: { recorded: true, verdict: "RESET" } }, { t1: { recorded: false, verdict: "FAIL" } }, {}, null, undefined]) {
    assert.deepEqual(statusCounts(groups, j), { cleared: 0, lead: 1, testing: 2 }, JSON.stringify(j));
  }
});

test("vs random in words: the backtest's own cutoffs; too few under 5 trades", () => {
  const ladder = { BEATS: "BEATS_RANDOM", LEANS: "LEANS_ABOVE", SAME: "NOT_DISTINGUISHABLE", WORSE: "BELOW_RANDOM" };
  for (const p of [0, 5, 5.1, 50, 79.9, 80, 94.9, 95, 100]) assert.equal(ladder[randomWord(p, 30).key], baselineVerdict(p), `at ${p}%`);
  assert.equal(randomWord(99, 4).key, "FEW");
  assert.equal(randomWord(null, 40).text, RANDOM_WORDS.FEW);
});

test("vsRandomCards: each side as a word, best side first, a read with no side at 5+ trades last", () => {
  const rows = [
    { axis: "a", label: "A", sides: { LONG: { n: 91, pct: 99.5, meanR: -0.15, randomR: -0.45 }, SHORT: { n: 27, pct: 11.8, meanR: 0.2, randomR: 0.48 } } },
    { axis: "b", label: "B", sides: { LONG: { n: 2, pct: 100, meanR: -1, randomR: null }, SHORT: null } },
    { axis: "c", label: "C", sides: { LONG: { n: 40, pct: 60, meanR: 0.1, randomR: 0 }, SHORT: { n: 30, pct: 2, meanR: -0.4, randomR: 0.3 } } },
  ];
  const cards = vsRandomCards(rows);
  assert.deepEqual(cards.map((c) => c.axis), ["a", "c", "b"]);
  assert.deepEqual([cards[0].sides.LONG.word.key, cards[0].sides.SHORT.word.key, cards[1].sides.SHORT.word.key], ["BEATS", "SAME", "WORSE"]);
  assert.deepEqual([cards[2].sides.LONG.word.key, cards[2].sides.SHORT.n], ["FEW", 0], "2 trades at 100% is too few, not a win");
});

test("the page (open observatory step 3): story → styles → the open board → first 30 → research folded; no stage leads a row", () => {
  const idx = page("index.tsx"), chart = page("EngineOverview.tsx");
  const order = ["<FeaturedLead", "<FamilyRadar", "<OpenBoard", "<First30", 'title="Research notes"', "<SideChart", "<ShadowLane", "<PaperWallets", "<MarketStats", "<WeeklyScorecard", "<PlainWords"].map((t) => idx.indexOf(t));
  assert.ok(order.every((i, k) => i > 0 && (k === 0 || i > order[k - 1])), order.join());
  assert.doesNotMatch(chart, /rPos\(|chartPct\(|VsRuler|GateTrack|SidePanel/, "no ruler");
  assert.match(chart, /vsRandomCards\(rows\)/);
  assert.match(page("FeaturedLead.tsx"), /\{PROOF_BAR_LINE\}/);
});
