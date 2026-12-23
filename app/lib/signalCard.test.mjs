import test from "node:test";
import assert from "node:assert/strict";
import { splitLabel, AXIS_BLURB } from "./signalCard.mjs";

test("splitLabel keeps the trailing parenthetical apart, nothing else", () => {
  assert.deepEqual(splitLabel("RSI reset <45 (uptrend)"), { main: "RSI reset <45", aside: "(uptrend)" });
  assert.deepEqual(splitLabel("Basis vs usual (two-sided) × CVD divergence"), { main: "Basis vs usual (two-sided) × CVD divergence", aside: "" });
  assert.deepEqual(splitLabel("Follow smart money"), { main: "Follow smart money", aside: "" });
  assert.deepEqual(splitLabel(undefined), { main: "", aside: "" });
});

test("every blurb is a plain description, never a grade", () => {
  for (const [k, v] of Object.entries(AXIS_BLURB)) {
    assert.ok(v.length < 110, k);
    assert.doesNotMatch(v, /strongest|best|proven|edge|winning|reliable/i, k);
  }
});

