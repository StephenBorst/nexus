import { test } from "node:test";
import assert from "node:assert/strict";
import { fitAxis, fitPos, fitRange, FLOW_FIT_MIN_SIDE } from "./flowFit.mjs";

test("zero stays inside the frame, each side keeps its minimum share, points fill the rest", () => {
  for (const units of [[0.2, 0.5, 0.9], [-0.9, -0.1], [-0.04, 0.02], [1, -1]]) {
    const d = fitAxis(units);
    const zero = fitPos(0, d, 0, 1);
    assert.ok(zero >= FLOW_FIT_MIN_SIDE - 1e-9 && zero <= 1 - FLOW_FIT_MIN_SIDE + 1e-9, String(zero));
    const px = units.map((u) => fitPos(u, d, 0, 1));
    assert.ok(Math.max(...px) > 0.999 || Math.min(...px) < 0.001);
    for (const u of units) assert.equal(Math.sign(fitPos(u, d, 0, 1) - zero), Math.sign(u), "a point stays in its own quadrant");
  }
});

test("no points, or all at zero, keeps the full scale; a stray trail point stops at the frame", () => {
  assert.deepEqual(fitAxis([]), { lo: -1, hi: 1 });
  assert.deepEqual(fitAxis([0, 0]), { lo: -1, hi: 1 });
  assert.equal(fitPos(1, fitAxis([0.1, -0.1]), 10, 90), 90);
});

test("the range reads back in the axis's own percent", () => {
  assert.equal(fitRange({ lo: -1, hi: 1 }, "3%"), "−3.0% to +3.0%");
});
