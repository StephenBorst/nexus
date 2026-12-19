// Run: node --test app/lib/basisFade.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { trailingPct, basisExtremeSide, basisFadeFromHistory, BASIS_FADE_DEFAULTS } from "./basisFade.mjs";

const HR = 3600000;
const T0 = Date.parse("2026-09-01T00:00:00Z");
// 60 calm hours (|basis| ~0.10) — enough to clear the 48h warmup.
const calm = (n = 60, v = 0.1) => Array.from({ length: n }, (_, i) => ({ t: T0 + i * HR, basisPct: v }));

test("trailingPct: nearest-rank quantile", () => {
  assert.equal(trailingPct([1, 2, 3, 4, 5], 0.9), 5);
  assert.equal(trailingPct([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
  assert.equal(trailingPct([], 0.9), null);
  assert.equal(trailingPct([NaN, 2], 0.5), 2, "non-finite filtered");
});

test("basisExtremeSide: premium fades SHORT, discount fades LONG", () => {
  const trail = new Array(60).fill(0.1);
  assert.equal(basisExtremeSide(trail, 0.5), "SHORT", "perp at a premium = froth → fade short");
  assert.equal(basisExtremeSide(trail, -0.5), "LONG", "perp at a discount → fade long");
});

test("basisExtremeSide: must be STRICTLY above the trailing threshold", () => {
  const trail = new Array(60).fill(0.2);
  assert.equal(basisExtremeSide(trail, 0.2), null, "equal to p90 is not extreme");
  assert.equal(basisExtremeSide(trail, 0.19), null);
  assert.ok(basisExtremeSide(trail, 0.21));
});

test("basisExtremeSide: refuses on a thin sample or a flat regime", () => {
  assert.equal(basisExtremeSide(new Array(47).fill(0.1), 5), null, "under the 48h warmup");
  assert.equal(basisExtremeSide(new Array(60).fill(0), 0.5), null, "flat regime has no extreme (thr=0)");
  assert.equal(basisExtremeSide(new Array(60).fill(0.1), NaN), null);
  assert.equal(basisExtremeSide(null, 1), null);
});

test("basisFadeFromHistory: newest row is the observation, earlier rows the trail", () => {
  const rows = [...calm(60, 0.1), { t: T0 + 60 * HR, basisPct: 0.9 }];
  const r = basisFadeFromHistory(rows, { now: T0 + 60 * HR });
  assert.equal(r.side, "SHORT");
  assert.equal(r.basisPct, 0.9);
  assert.equal(r.thr, 0.1);
  assert.match(r.reason, /premium/);
});

test("basisFadeFromHistory: an extreme in the PAST does not fire now", () => {
  const rows = [...calm(60, 0.1), { t: T0 + 60 * HR, basisPct: 0.9 }, { t: T0 + 61 * HR, basisPct: 0.1 }];
  const r = basisFadeFromHistory(rows, { now: T0 + 61 * HR });
  assert.equal(r.side, null, "only the latest observation can trigger");
});

test("basisFadeFromHistory: refuses stale data rather than trading an old premium", () => {
  const rows = [...calm(60, 0.1), { t: T0 + 60 * HR, basisPct: 0.9 }];
  const r = basisFadeFromHistory(rows, { now: T0 + 60 * HR + 8 * HR });
  assert.equal(r.side, null);
  assert.match(r.reason, /stale/);
});

test("basisFadeFromHistory: says it is still accruing instead of guessing", () => {
  const rows = [...calm(10, 0.1), { t: T0 + 10 * HR, basisPct: 5 }];
  const r = basisFadeFromHistory(rows, { now: T0 + 10 * HR });
  assert.equal(r.side, null);
  assert.match(r.reason, /accruing \(10\/48h\)/);
});

test("basisFadeFromHistory: empty / garbage in, honest null out", () => {
  assert.equal(basisFadeFromHistory([]).side, null);
  assert.equal(basisFadeFromHistory(null).reason, "no basis history");
  assert.equal(basisFadeFromHistory([{ t: T0, basisPct: "x" }]).side, null);
});

test("defaults match the scoreboard's graded parameters", () => {
  assert.deepEqual({ ...BASIS_FADE_DEFAULTS }, { window: 168, minWarmup: 48, pct: 0.9 });
});

// ── two-sided variant (vs the trailing mean) ──────────────────────────────────
import { basisDeviationSide, basisExtremeSide as extremeSide } from "./basisFade.mjs";
test("persistent discount: the zero-anchored rule is LONG-only, the two-sided rule fires both ways", () => {
  // a market that always trades ~−0.05% with small wiggle (the real OKX shape)
  const trail = Array.from({ length: 100 }, (_, i) => -0.05 + 0.005 * Math.sin(i));
  const wider = -0.08, narrower = -0.02;
  assert.equal(extremeSide(trail.map(Math.abs), wider), "LONG");
  assert.equal(extremeSide(trail.map(Math.abs), narrower), null, "old rule: a narrower discount is never extreme");
  assert.equal(basisDeviationSide(trail, wider), "LONG", "discount wider than usual → LONG");
  assert.equal(basisDeviationSide(trail, narrower), "SHORT", "discount narrower than usual (relative premium) → SHORT");
  assert.equal(basisDeviationSide(trail, -0.05), null, "usual level → no signal");
});
test("two-sided: thin warmup and flat regimes never fire", () => {
  assert.equal(basisDeviationSide(Array(10).fill(-0.05), -0.2), null, "under warmup");
  assert.equal(basisDeviationSide(Array(100).fill(-0.05), -0.2), null, "flat trail → thr 0 → no extreme claimed");
  assert.equal(basisDeviationSide(Array(100).fill(-0.05), NaN), null);
});

test("basisExtremeSeries = basisExtremeSide row by row on the strictly-prior window (kept reference, 2026-11-21)", async () => {
  const { basisExtremeSeries, basisExtremeSide: side } = await import("./basisFade.mjs");
  // the per-row path the scoreboard used before, kept here as the reference
  const perRow = (rows, { window = 168, minWarmup = 48, pct = 0.9 } = {}) =>
    rows.map((r, i) => side(rows.slice(Math.max(0, i - window), i).map((x) => Math.abs(x.basisPct)), r.basisPct, { minWarmup, pct }));
  let s = 99;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const series = (n, fn) => Array.from({ length: n }, (_, i) => ({ t: i * 3600_000, basisPct: fn(i) }));
  let walk = 0;
  const cases = [
    series(900, () => { walk += (rnd() - 0.5) * 0.02; return walk; }),            // a random walk around zero
    series(600, (i) => (i % 7 === 0 ? 0 : (rnd() - 0.6) * 0.1)),                    // zeros (+0 and −0) and a discount bias
    series(500, (_i) => Math.round((rnd() - 0.5) * 20) / 100),                       // heavy ties
    series(400, () => -0.05),                                                       // flat: never fires
    series(30, () => rnd()),                                                        // under warmup: never fires
  ];
  cases[1][14].basisPct = -0;
  for (const rows of cases) {
    for (const cfg of [{}, { window: 24, minWarmup: 12, pct: 0.8 }, { window: 1, minWarmup: 1, pct: 0.5 }]) {
      assert.deepEqual(basisExtremeSeries(rows, cfg), perRow(rows, cfg));
    }
  }
  assert.ok(basisExtremeSeries(cases[0]).some(Boolean), "the walk fires");
  assert.ok(!basisExtremeSeries(cases[3]).some(Boolean), "flat never fires");
});

test("basisDeviationSeries = basisDeviationSide row by row on the strictly-prior window (kept reference, 2026-12-18)", async () => {
  const { basisDeviationSeries, basisDeviationSide: side } = await import("./basisFade.mjs");
  // the per-row path the scoreboard's basis_dev used before (axisbt basisDevEventsRun), kept here as the reference
  const perRow = (rows, { window = 168, minWarmup = 48, pct = 0.9 } = {}) =>
    rows.map((r, i) => side(rows.slice(Math.max(0, i - window), i).map((x) => x.basisPct), r.basisPct, { minWarmup, pct }));
  let s = 20261218;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const series = (n, fn) => Array.from({ length: n }, (_, i) => ({ t: i * 3600_000, basisPct: fn(i) }));
  let walk = 0;
  const cases = [
    series(900, () => { walk += (rnd() - 0.5) * 0.02; return walk; }),            // a random walk around zero
    series(700, (i) => (i % 7 === 0 ? 0 : (rnd() - 0.6) * 0.1)),                    // zeros (+0 and −0) and a discount bias
    series(600, (_i) => -0.05 + Math.round((rnd() - 0.5) * 20) / 1000),              // heavy ties around the OKX discount
    series(400, () => -0.05),                                                       // flat: never fires (the float floor)
    series(500, (i) => (i % 2 ? 0.1 : -0.1) + (i % 97 === 0 ? 0.5 : 0)),            // alternating with spikes
    series(30, () => rnd()),                                                        // under warmup: never fires
  ];
  cases[1][14].basisPct = -0;
  for (const rows of cases) {
    for (const cfg of [{}, { window: 24, minWarmup: 12, pct: 0.8 }, { window: 1, minWarmup: 1, pct: 0.5 }, { window: 168, minWarmup: 0, pct: 1 }]) {
      assert.deepEqual(basisDeviationSeries(rows, cfg), perRow(rows, cfg));
    }
  }
  assert.ok(basisDeviationSeries(cases[0]).some(Boolean), "the walk fires");
  assert.ok(basisDeviationSeries(cases[0]).includes("LONG") && basisDeviationSeries(cases[0]).includes("SHORT"), "both sides fire");
  assert.ok(!basisDeviationSeries(cases[3]).some(Boolean), "flat never fires");
});
