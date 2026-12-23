import test from "node:test";
import assert from "node:assert/strict";
import { fadeFamilyGrade, fadeFamilyLine, FADE_FAMILY_AXIS } from "./fadeGrade.mjs";

// Shape of the funding_fade row as /intel/axis-backtest served it on 2026-10-04.
const live = {
  axes: [
    { name: "basis_x_cvd", verdict: "PREDICTIVE", r: { samples: 53 }, random: { pooled: { verdict: "LEANS_ABOVE" } } },
    { name: "funding_fade", verdict: "NOISE", r: { samples: 3444 }, random: { pooled: { verdict: "BELOW_RANDOM" } } },
  ],
};

test("reads the plain funding fade's live grade, not another axis", () => {
  assert.equal(FADE_FAMILY_AXIS, "funding_fade");
  assert.deepEqual(fadeFamilyGrade(live), { tier: "NOISE", vsRandom: "worse than random entries", samples: 3444 });
  assert.equal(fadeFamilyLine(fadeFamilyGrade(live)), "The plain funding fade measures NOISE, worse than random entries (3,444 samples).");
});

test("the words follow the grade when it moves", () => {
  const sc = (verdict, rv, n) => ({ axes: [{ name: "funding_fade", verdict, r: { samples: n }, random: { pooled: { verdict: rv } } }] });
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("PREDICTIVE", "BEATS_RANDOM", 900))), "The plain funding fade measures PREDICTIVE, beats random entries (900 samples).");
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("PROMISING", "LEANS_ABOVE", 120))), "The plain funding fade measures PROMISING, leans above random entries (120 samples).");
  assert.equal(fadeFamilyLine(fadeFamilyGrade(sc("NOISE", "NOT_DISTINGUISHABLE", 50))), "The plain funding fade measures NOISE, no better than random entries (50 samples).");
  // The scoreboard's INSUFFICIENT tier reads ACCRUING everywhere it's shown.
  assert.equal(fadeFamilyGrade(sc("INSUFFICIENT", "TOO_FEW", 4)).tier, "ACCRUING");
});

test("missing pieces are left out, never invented", () => {
  const noRandom = { axes: [{ name: "funding_fade", verdict: "NOISE", r: { samples: 3444 } }] };
  assert.equal(fadeFamilyLine(fadeFamilyGrade(noRandom)), "The plain funding fade measures NOISE (3,444 samples).");
  const noSamples = { axes: [{ name: "funding_fade", verdict: "NOISE", random: { pooled: { verdict: "BELOW_RANDOM" } } }] };
  assert.equal(fadeFamilyLine(fadeFamilyGrade(noSamples)), "The plain funding fade measures NOISE, worse than random entries.");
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
    { name: "funding_fade", verdict: "NOISE", r: { samples: 3918 }, random: { pooled: { verdict: "BELOW_RANDOM" } } },
    { name: "smart_follow", verdict: "PROMISING", r: { samples: 12032 }, random: { pooled: { verdict: "BEATS_RANDOM" } } },
  ] };
  assert.deepEqual(axisGrade(board, "smart_follow"), { tier: "PROMISING", vsRandom: "beats random entries", samples: 12032 });
  assert.equal(lensGradeLine("funding", board), "Nearest measured rule: the plain funding fade measures NOISE, worse than random entries (3,918 samples). The stretch rule shown here isn’t measured on its own.");
  assert.equal(lensGradeLine("smart", board), "Nearest measured rule: following the recorded smart-money lean (any margin) measures PROMISING, beats random entries (12,032 samples). The 2× agreement shown here isn’t measured on its own.");
  assert.equal(lensGradeLine("forecast", board), "Not measured: no read on this lens is registered yet.");
  assert.equal(lensGradeLine("smart", null), null, "unread board: say nothing rather than guess");
  // once the exact 2× rule is served as a registered read, the line names its own out-of-sample count instead
  const withExact = { ...board, axes: [...board.axes, { name: "smart_consensus_2x", verdict: "PREDICTIVE", r: { samples: 477 }, oos: { since: "2026-11-15T00:00:00.000Z", r: { samples: 4 } } }] };
  assert.equal(lensGradeLine("smart", withExact), "Nearest measured rule: following the recorded smart-money lean (any margin) measures PROMISING, beats random entries (12,032 samples). The 2× rule itself is registered from Nov 15: 4 out-of-sample events, too few to say much.");
  assert.doesNotMatch(lensGradeLine("smart", withExact), /PREDICTIVE/, "the in-sample row of the exact rule is never quoted");
  assert.equal(lensGradeLine("tape", board), null);
});
