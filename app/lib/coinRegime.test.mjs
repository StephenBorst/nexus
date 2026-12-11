// The coin's own 48h, named apart from the market regime (coinRegime.mjs). Run: node --test app/lib/coinRegime.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coinRegimeLine, coinRecordLine, coinTrendWord, COIN_WINDOW } from "./coinRegime.mjs";

test("names the coin and its 48h window, every time", () => {
  assert.equal(coinRegimeLine("eth", { trend: "TREND_DOWN", vol: "VOLATILE", movePct: -3.2 }), "ETH’s own last 48h: trending down, volatile (−3.2%).");
  assert.equal(coinRegimeLine("SOL", { trend: "CHOP", vol: "CALM" }), "SOL’s own last 48h: choppy, calm.");
  assert.equal(coinRegimeLine("ARB", { trend: "TREND_UP", vol: "??" , movePct: 0 }), "ARB’s own last 48h: trending up (0%).");
  assert.equal(coinRegimeLine("ARB", { trend: "X", vol: "Y" }), null, "an unknown label is never printed raw");
  assert.equal(coinRegimeLine("ARB", null), null);
  assert.equal(COIN_WINDOW, "last 48h");
  const lookback = readFileSync(new URL("../../workers/nexus-lab-api/logic.mjs", import.meta.url), "utf8").match(/LOOKBACK: (\d+),/)[1];
  assert.equal(`last ${lookback}h`, COIN_WINDOW, "the words match the grader's own window");
});

test("your record line names the coin's own window, not a regime", () => {
  assert.equal(coinRecordLine("ETH", { trend: "TREND_UP" }, { avgR: 0.4, calls: 6 }), "Your record when ETH’s own last 48h was trending up: +0.4R over 6.");
  assert.equal(coinRecordLine("ETH", { trend: "TREND_UP" }, { avgR: -1, calls: 2 }), "Your record when ETH’s own last 48h was trending up: −1R over 2.");
  assert.equal(coinRecordLine("ETH", { trend: "TREND_UP" }, null), null);
  assert.equal(coinTrendWord("CHOP"), "choppy");
});

test("the Thesis Read and the Advisor say the coin's own 48h, never 'regime' or 'is in a …'", () => {
  for (const f of ["../pages/lab/LiveRead.tsx", "../pages/lab/ThesisAdvisor.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /coinRegimeLine/, f);
    assert.doesNotMatch(src, /const TREND_WORD|const VOL_WORD/, f);
  }
});
