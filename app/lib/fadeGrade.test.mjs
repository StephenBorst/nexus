import test from "node:test";
import assert from "node:assert/strict";
import { fadeFamilyGrade, fadeFamilyLine, FADE_FAMILY_AXIS } from "./fadeGrade.mjs";

// Shape of the funding_fade row as /intel/axis-backtest served it on 2026-10-04.
const live = {
  axes: [
    { name: "basis_x_cvd", verdict: "PREDICTIVE", r: { samples: 53 }, random: { pooled: { verdict: "LEANS_ABOVE" } } },
    { name: "funding_fade", verdict: "NOISE", r: { samples: 3444 }, random: { pooled: { verdict: "BELOW_RANDOM" } }, bets: { days: 90, pct: 11.6 } },
  ],
};

test("reads the plain funding fade's live grade, not another axis", () => {
  assert.equal(FADE_FAMILY_AXIS, "funding_fade");
  assert.deepEqual(fadeFamilyGrade(live), { tier: "NOISE", vsRandom: "beat 12% of random tries over 90 separate bets", samples: 3444 });
  assert.equal(fadeFamilyLine(fadeFamilyGrade(live)), "The plain funding fade didn’t average above zero; beat 12% of random tries over 90 separate bets (3,444 signals).");
});

test("the words follow the grade when it moves", () => {
  const sc = (verdict, bets, n) => ({ axes: [{ name: "funding_fade", verdict, r: { samples: n }, random: { pooled: { verdict: "BEATS_RANDOM", pctBeaten: 100 } }, bets }] });
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("PREDICTIVE", { days: 90, pct: 82.8 }, 5043))), "The plain funding fade averaged above zero before fees in both halves of our data; beat 83% of random tries over 90 separate bets (5,043 signals).");
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("PROMISING", { days: 29, pct: null }, 120))), "The plain funding fade averaged above zero before fees, but not in both halves of our data; 29 separate bets, too few to compare with random (120 signals).");
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("NOISE", undefined, 50))), "The plain funding fade didn’t average above zero (50 signals).");
  // The scoreboard's INSUFFICIENT tier reads ACCRUING everywhere it's shown.
  assert.equal(fadeFamilyGrade(sc("INSUFFICIENT", { days: 2, pct: null }, 4)).tier, "ACCRUING");
  assert.match(fadeFamilyLine(fadeFamilyGrade(sc("INSUFFICIENT", undefined, 4))), /has too few signals to say/);
});

test("missing pieces are left out, never invented", () => {
  const noRandom = { axes: [{ name: "funding_fade", verdict: "NOISE", r: { samples: 3444 } }] };
  assert.equal(fadeFamilyLine(fadeFamilyGrade(noRandom)), "The plain funding fade didn’t average above zero (3,444 signals).");
  const noSamples = { axes: [{ name: "funding_fade", verdict: "NOISE", bets: { days: 90, pct: 11.6 } }] };
  assert.equal(fadeFamilyLine(fadeFamilyGrade(noSamples)), "The plain funding fade didn’t average above zero; beat 12% of random tries over 90 separate bets.");
});

test("no scorecard, no axis or an unknown verdict → null, and the line says nothing", () => {
  for (const sc of [null, undefined, {}, { axes: null }, { axes: [] }, { axes: [{ name: "basis_x_cvd", verdict: "NOISE" }] },
    { axes: [{ name: "funding_fade", verdict: "SOMETHING_NEW" }] }, { failed: true, axes: [] }]) {
    assert.equal(fadeFamilyGrade(sc), null);
  }
  assert.equal(fadeFamilyLine(null), null);
  assert.equal(fadeFamilyLine(undefined), null);
});

test("every drawer lens gets its nearest graded relative, named exactly, or 'not graded'", async () => {
  const { lensGradeLine, axisGrade } = await import("./fadeGrade.mjs");
  const board = { axes: [
    { name: "funding_fade", verdict: "NOISE", r: { samples: 3918 }, bets: { days: 90, pct: 11.6 } },
    { name: "smart_follow", verdict: "PROMISING", r: { samples: 12032 }, bets: { days: 90, pct: 17.8 } },
  ] };
  assert.deepEqual(axisGrade(board, "smart_follow"), { tier: "PROMISING", vsRandom: "beat 18% of random tries over 90 separate bets", samples: 12032 });
  assert.equal(lensGradeLine("funding", board), "Nearest measured rule: the plain funding fade didn’t average above zero; beat 12% of random tries over 90 separate bets (3,918 signals). The stretch rule shown here isn’t measured on its own.");
  assert.equal(lensGradeLine("smart", board), "Nearest measured rule: following the recorded smart-money lean (any margin) averaged above zero before fees, but not in both halves of our data; beat 18% of random tries over 90 separate bets (12,032 signals). The 2× agreement shown here isn’t measured on its own.");
  assert.equal(lensGradeLine("forecast", board), "Not measured: no read on this lens is registered yet.");
  assert.equal(lensGradeLine("smart", null), null, "unread board: say nothing rather than guess");
  // once the exact 2× rule is served as a registered read, the line names its own out-of-sample count instead
  const withExact = { ...board, axes: [...board.axes, { name: "smart_consensus_2x", verdict: "PREDICTIVE", r: { samples: 477 }, oos: { since: "2026-11-15T00:00:00.000Z", r: { samples: 4 } } }] };
  assert.equal(lensGradeLine("smart", withExact), "Nearest measured rule: following the recorded smart-money lean (any margin) averaged above zero before fees, but not in both halves of our data; beat 18% of random tries over 90 separate bets (12,032 signals). The 2× strategy counts from Nov 15, market makers included: 4 signals since, too few to say much.");
  assert.doesNotMatch(lensGradeLine("smart", withExact), /477|both halves of our data; 4/, "the in-sample row of the exact rule is never quoted");
  assert.equal(lensGradeLine("tape", board), null);
});
