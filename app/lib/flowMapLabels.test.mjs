// Flow Map label pass (nudgeFlowLabels): the paper-read diamond case and the desktop second ring.
// Run: node --test app/lib/flowMapLabels.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { nudgeFlowLabels } from "./flowMapStory.mjs";

const BOX = { x0: 2, x1: 358, y0: 20, y1: 240 };
const rectOf = (coin, l) => { const w = coin.length * 5.8; const x0 = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2; return [x0, l.y - 9, x0 + w, l.y + 2]; };
const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const mark = (p) => { const r = p.r ?? 7; return [p.x - r, p.y - r, p.x + r, p.y + r]; };

test("two nearby paper-read diamonds (ETH, BNB): tickers stay off each other and off both marks", () => {
  const pts = [{ coin: "ETH", x: 200, y: 100, r: 8 }, { coin: "BNB", x: 210, y: 104, r: 8 }];
  const labels = nudgeFlowLabels(pts, BOX);
  assert.equal(labels.size, 2);
  const rs = pts.map((p) => rectOf(p.coin, labels.get(p.coin)));
  assert.ok(!overlap(rs[0], rs[1]), "ETH and BNB tickers do not overlap");
  for (const r of rs) for (const p of pts) assert.ok(!overlap(r, mark(p)), "no ticker sits on either diamond");
});

test("a diamond's label sits one pixel further out than a plain dot's (its mark is bigger)", () => {
  const dot = nudgeFlowLabels([{ coin: "A", x: 100, y: 100 }], BOX).get("A");
  const diamond = nudgeFlowLabels([{ coin: "A", x: 100, y: 100, r: 8 }], BOX).get("A");
  assert.equal(dot.x - 100, 9, "unchanged for a plain dot");
  assert.equal(diamond.x - 100, 10);
});

test("desktop: a tight crowd gets the second ring, so every coin is labelled and no two labels stack", () => {
  const coins = ["XRP", "BTC", "NEAR", "ETH", "SOL"];
  const pts = coins.map((coin, i) => ({ coin, x: 180 + i * 2, y: 130 + (i % 2) * 2 }));
  const labels = nudgeFlowLabels(pts, BOX);
  assert.equal(labels.size, coins.length);
  const rs = coins.map((c) => rectOf(c, labels.get(c)));
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) assert.ok(!overlap(rs[i], rs[j]), coins[i] + " and " + coins[j] + " labels do not overlap");
});

test("when nothing is free the label takes the spot that covers least, and stays inside the box", () => {
  const tight = { x0: 90, x1: 140, y0: 90, y1: 130 };
  const coins = ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF"];
  const pts = coins.map((coin, i) => ({ coin, x: 110 + (i % 2), y: 110 + (i % 3) }));
  const labels = nudgeFlowLabels(pts, tight);
  assert.equal(labels.size, coins.length, "desktop never drops a label");
  for (const c of coins) { const r = rectOf(c, labels.get(c)); assert.ok(r[0] >= tight.x0 && r[2] <= tight.x1 && r[1] >= tight.y0 && r[3] <= tight.y1, c + " stays in the box"); }
});

test("strict (phone) is unchanged: no second ring, a crowd still loses its labels", () => {
  const coins = ["XRP", "BTC", "NEAR", "ETH", "SOL", "SUI", "ZEC"];
  const pts = coins.map((coin, i) => ({ coin, x: 180 + (i % 3), y: 130 + (i % 2) }));
  assert.ok(nudgeFlowLabels(pts, BOX, { strict: true }).size < 7);
});

test("deterministic: the same points give the same labels", () => {
  const pts = [{ coin: "ETH", x: 200, y: 100, r: 8 }, { coin: "BNB", x: 210, y: 104, r: 8 }, { coin: "SOL", x: 205, y: 110 }];
  assert.deepEqual([...nudgeFlowLabels(pts, BOX)], [...nudgeFlowLabels(pts, BOX)]);
});

test("edge labels keep a 4px gap to the plot border (XRP at the right edge no longer rests on the frame)", () => {
  const pts = [{ coin: "XRP", x: BOX.x1 - 12, y: 130 }];
  const l = nudgeFlowLabels(pts, BOX).get("XRP");
  assert.ok(l, "still labelled");
  const r = rectOf("XRP", l);
  assert.ok(r[0] >= BOX.x0 + 4 && r[2] <= BOX.x1 - 4 && r[1] >= BOX.y0 + 4 && r[3] <= BOX.y1 - 4, "label clears every edge by at least 4px");
});

// 2026-12-21: the live 1920px lower-right LINK / SOL / DOGE cluster. Labels crowded each other and the diamond markers; the near and far rings were all blocked there.
const WIDE = { x0: 40, x1: 1200, y0: 20, y1: 560 };
const clusterOk = (pts, labels, box) => {
  assert.equal(labels.size, pts.length, "desktop labels every coin in the cluster");
  const rs = pts.map((p) => rectOf(p.coin, labels.get(p.coin)));
  rs.forEach((r, i) => {
    assert.ok(r[0] >= box.x0 && r[2] <= box.x1 && r[1] >= box.y0 && r[3] <= box.y1, pts[i].coin + " stays inside the plot box");
    pts.forEach((p, j) => {
      if (i < j) assert.ok(!overlap(r, rs[j]), pts[i].coin + " and " + pts[j].coin + " labels do not overlap");
      assert.ok(!overlap(r, mark(p)), pts[i].coin + " label clears the " + p.coin + " marker");
    });
  });
};

test("corner cluster LINK / SOL / DOGE (4-letter ticker, one diamond): no label touches another label or any marker in the cluster", () => {
  const pts = [{ coin: "LINK", x: 1192, y: 554, r: 8 }, { coin: "SOL", x: 1180, y: 542 }, { coin: "DOGE", x: 1180, y: 548 }];
  clusterOk(pts, nudgeFlowLabels(pts, WIDE), WIDE);
});

test("corner cluster, plain dots and a diamond on DOGE: still clear of every label and marker", () => {
  const pts = [{ coin: "DOGE", x: 1192, y: 554 }, { coin: "LINK", x: 1180, y: 542, r: 8 }, { coin: "SOL", x: 1186, y: 549 }];
  clusterOk(pts, nudgeFlowLabels(pts, WIDE), WIDE);
});

test("a mid-plot three-point cluster with a 4-letter ticker stays clear too", () => {
  const pts = [{ coin: "LINK", x: 600, y: 400 }, { coin: "SOL", x: 604, y: 403, r: 8 }, { coin: "DOGE", x: 598, y: 406 }];
  clusterOk(pts, nudgeFlowLabels(pts, WIDE), WIDE);
});

test("the corner cluster is deterministic", () => {
  const pts = [{ coin: "LINK", x: 1192, y: 554, r: 8 }, { coin: "SOL", x: 1180, y: 542 }, { coin: "DOGE", x: 1180, y: 548 }];
  assert.deepEqual([...nudgeFlowLabels(pts, WIDE)], [...nudgeFlowLabels(pts, WIDE)]);
});

test("strict (phone) never uses the wider ring: the corner cluster may lose labels, but every kept label is collision-free", () => {
  const pts = [{ coin: "LINK", x: 1192, y: 554, r: 8 }, { coin: "SOL", x: 1180, y: 542 }, { coin: "DOGE", x: 1180, y: 548 }];
  const labels = nudgeFlowLabels(pts, WIDE, { strict: true });
  assert.ok(labels.size <= 3);
  const kept = pts.filter((p) => labels.has(p.coin));
  const rs = kept.map((p) => rectOf(p.coin, labels.get(p.coin)));
  rs.forEach((r, i) => {
    pts.forEach((p) => assert.ok(!overlap(r, mark(p)), kept[i].coin + " label clears every marker"));
    rs.forEach((o, j) => { if (i < j) assert.ok(!overlap(r, o)); });
  });
  const far = kept.map((p) => Math.hypot(labels.get(p.coin).x - p.x, labels.get(p.coin).y - p.y));
  assert.ok(far.every((d) => d <= 30), "a phone label stays within the near/far ring of its dot");
});
