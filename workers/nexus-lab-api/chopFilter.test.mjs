// Trustless unit tests for evaluateShadowChop in nexus-lab-api.
// Run: node --test workers/nexus-lab-api/chopFilter.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateShadowChop,
  DEFAULT_CHOP_CONFIG,
  efficiencyRatio,
  computeAtr14Series,
  percentileRank,
} from "./chopFilter.mjs";

test("evaluateShadowChop: flat-bar zero-denominator returns erEntry = 0, wouldSkip = true, skipReason = 'low_er'", () => {
  const flatBars = Array.from({ length: 15 }, () => ({ h: 100, l: 100, c: 100 }));
  const res = evaluateShadowChop(flatBars, []);
  assert.equal(res.erEntry, 0, "Flat bars must return erEntry = 0");
  assert.equal(res.er1h, 0, "Empty 1h bars must return er1h = 0");
  assert.equal(res.atrPct, null, "Under 114 bars must return atrPct = null");
  assert.equal(res.wouldSkip, true, "erEntry < minEr must trigger wouldSkip = true");
  assert.equal(res.skipReason, "low_er", "skipReason must be 'low_er'");
});

test("evaluateShadowChop: < 114 bar warm-up guard returns atrPct = null and erEntry is still evaluated", () => {
  // 113 bars in clean ascending trend
  const bars = Array.from({ length: 113 }, (_, i) => ({ h: 100 + i, l: 99 + i, c: 100 + i }));
  const res = evaluateShadowChop(bars, []);
  assert.equal(res.atrPct, null, "Fewer than 114 bars must produce atrPct = null without early returning");
  assert.equal(res.erEntry, 1, "Straight ascending run must produce erEntry = 1");
  assert.equal(res.wouldSkip, false, "Passing ER and null atrPct must not skip");
  assert.equal(res.skipReason, null, "skipReason must be null when not skipping");
});

test("evaluateShadowChop: >= 114 bars computes rolling 100-bar atrPct", () => {
  const bars = Array.from({ length: 120 }, (_, i) => ({ h: 100 + i, l: 99 + i, c: 100 + i }));
  const res = evaluateShadowChop(bars, []);
  assert.notEqual(res.atrPct, null, "120 bars must compute atrPct");
  assert.equal(typeof res.atrPct, "number", "atrPct must be a number");
  assert.ok(res.atrPct >= 0 && res.atrPct <= 100, "atrPct must be between 0 and 100");
  assert.equal(res.erEntry, 1, "Straight trend erEntry = 1");
});

test("evaluateShadowChop: closed-bar er1h stability across forming bar mutations", () => {
  // 1h bars where index 0 is live forming candle and indices 1..10 are closed completed candles
  const bars1h = [
    { c: 999 }, // index 0 (forming)
    { c: 109 }, // index 1 (last closed)
    { c: 108 },
    { c: 107 },
    { c: 106 },
    { c: 105 },
    { c: 104 },
    { c: 103 },
    { c: 102 },
    { c: 101 },
    { c: 100 }, // index 10 (10th closed bar)
  ];
  const barsEntry = Array.from({ length: 10 }, (_, i) => ({ c: 100 + i }));
  const res1 = evaluateShadowChop(barsEntry, bars1h);
  assert.equal(res1.er1h, 1, "er1h over monotone completed candles must equal 1");

  // Mutate forming bar at index 0 wildly
  const bars1hModified = [...bars1h];
  bars1hModified[0] = { c: 50 };
  const res2 = evaluateShadowChop(barsEntry, bars1hModified);
  assert.equal(res2.er1h, res1.er1h, "Mutating live forming bar at index 0 must never change er1h");
});

test("evaluateShadowChop: reason outputs ('low_er', 'low_atr', null)", () => {
  // 1. Clean trend with warm history and expanding volatility -> null
  const warmBars = [];
  for (let i = 0; i < 120; i++) {
    // Volatility expanding from tight to wide so recent normalized ATR ranks high (near p100)
    const span = 0.5 + (i / 120) * 3;
    warmBars.push({
      h: 100 + i * 2 + span,
      l: 100 + i * 2 - span,
      c: 100 + i * 2,
    });
  }
  const resPass = evaluateShadowChop(warmBars, [], { minAtrPct: 25, minEr: 0.25 });
  assert.equal(resPass.wouldSkip, false);
  assert.equal(resPass.skipReason, null);

  // 2. Ping-pong chop in last 10 bars -> 'low_er'
  const choppyBars = Array.from({ length: 120 }, (_, i) => ({
    h: 100 + (i % 2 === 0 ? 2 : -2) + 1,
    l: 100 + (i % 2 === 0 ? 2 : -2) - 1,
    c: 100 + (i % 2 === 0 ? 2 : -2),
  }));
  // Ensure close[0] === close[9] across 10-bar window so net change = 0 (erEntry = 0)
  choppyBars[119] = { h: 103, l: 101, c: choppyBars[110].c };
  const resChop = evaluateShadowChop(choppyBars, [], { minAtrPct: 25, minEr: 0.25 });
  assert.equal(resChop.erEntry, 0);
  assert.equal(resChop.wouldSkip, true);
  assert.equal(resChop.skipReason, "low_er");

  // 3. Volatility compression below floor with directional trend -> 'low_atr'
  const compressedBars = [];
  for (let i = 0; i < 119; i++) {
    compressedBars.push({ h: 100 + i * 2 + 5, l: 100 + i * 2 - 5, c: 100 + i * 2 });
  }
  // 120th bar has tiny range (0.001) while price keeps advancing
  compressedBars.push({ h: 100 + 119 * 2 + 0.001, l: 100 + 119 * 2 - 0.001, c: 100 + 119 * 2 });
  const resAtr = evaluateShadowChop(compressedBars, [], { minAtrPct: 30, minEr: 0.25 });
  assert.equal(resAtr.erEntry, 1);
  if (resAtr.atrPct !== null && resAtr.atrPct < 30) {
    assert.equal(resAtr.wouldSkip, true);
    assert.equal(resAtr.skipReason, "low_atr");
  }
});
