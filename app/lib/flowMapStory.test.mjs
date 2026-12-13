// app/lib/flowMapStory.test.mjs
// Run: node --test app/lib/flowMapStory.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { flowStorySummary, nudgeFlowLabels } from "./flowMapStory.mjs";

test("flowStorySummary: handles empty and flat maps gracefully", () => {
  const empty = flowStorySummary([]);
  assert.equal(empty.text, "All markets flat over the last 4h");
  assert.equal(empty.total, 0);
  assert.equal(empty.moved, 0);
  assert.equal(empty.segments.length, 4);
  assert.deepEqual(empty.segments.map((s) => s.count), [0, 0, 0, 0]);

  const flat = flowStorySummary([
    { coin: "BTC", quadrant: null },
    { coin: "ETH", quadrant: null },
  ]);
  assert.equal(flat.text, "All markets flat over the last 4h");
  assert.equal(flat.total, 2);
  assert.equal(flat.moved, 0);
});

test("flowStorySummary: formats crisp factual 1-line summary and calculates segment percentages", () => {
  const points = [
    { coin: "BTC", quadrant: "NEW_LONGS" },
    { coin: "ETH", quadrant: "NEW_LONGS" },
    { coin: "SOL", quadrant: "SHORT_COVERING" },
    { coin: "DOGE", quadrant: "NEW_SHORTS" },
    { coin: "AVAX", quadrant: "NEW_SHORTS" },
  ];
  const summary = flowStorySummary(points);
  assert.equal(summary.text, "2 adding longs · 1 short-covering · 2 new shorts · 0 long liquidation");
  assert.equal(summary.total, 5);
  assert.equal(summary.moved, 5);
  assert.equal(summary.segments.find((s) => s.id === "NEW_LONGS").pct, 40);
  assert.equal(summary.segments.find((s) => s.id === "SHORT_COVERING").pct, 20);
  assert.equal(summary.segments.find((s) => s.id === "NEW_SHORTS").pct, 40);
  assert.equal(summary.segments.find((s) => s.id === "LONG_LIQUIDATION").pct, 0);
});

test("nudgeFlowLabels: lightweight collision-avoidance gently offsets clustered points", () => {
  const box = { x0: 2, x1: 358, y0: 20, y1: 240 };
  // Three points clustered tightly along the horizontal axis
  const pts = [
    { coin: "BTC", x: 180, y: 130 },
    { coin: "SOL", x: 182, y: 131 },
    { coin: "DOGE", x: 179, y: 132 },
  ];
  const labels = nudgeFlowLabels(pts, box);
  assert.equal(labels.size, 3);
  const btc = labels.get("BTC");
  const sol = labels.get("SOL");
  const doge = labels.get("DOGE");

  assert.ok(btc && sol && doge);
  // Ensure they did not get placed at the exact same coordinates
  assert.notDeepEqual([btc.x, btc.y], [sol.x, sol.y]);
  assert.notDeepEqual([sol.x, sol.y], [doge.x, doge.y]);
  assert.notDeepEqual([btc.x, btc.y], [doge.x, doge.y]);

  for (const pos of [btc, sol, doge]) {
    assert.ok(pos.x >= box.x0 && pos.x <= box.x1);
    assert.ok(pos.y >= box.y0 && pos.y <= box.y1);
  }
});
