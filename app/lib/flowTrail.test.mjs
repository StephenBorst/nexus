// The Flow Map's ambient trail clip (app/lib/flowTrail.mjs): short, direction-true, anchored at the coin, fading.
// Run: node --test app/lib/flowTrail.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipTrail, CLIPPED_FADE, TRAIL_MAX_STEPS } from "./flowTrail.mjs";

const len = (s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const NOW = { x: 100, y: 100 };

test("a short trail is reproduced exactly: same points, nothing clipped", () => {
  const trail = [{ x: 70, y: 100 }, { x: 80, y: 95 }, { x: 90, y: 98 }];
  const segs = clipTrail(trail, NOW, 50);
  assert.equal(segs.length, 3);
  assert.deepEqual(segs.map((s) => s.clipped), [false, false, false]);
  assert.deepEqual([segs[0].x1, segs[0].y1], [70, 100]);
  assert.deepEqual([segs[0].x2, segs[0].y2], [80, 95]);
  assert.deepEqual([segs[2].x2, segs[2].y2], [NOW.x, NOW.y], "the newest segment ends on the coin");
  for (let i = 1; i < segs.length; i++) assert.deepEqual([segs[i].x1, segs[i].y1], [segs[i - 1].x2, segs[i - 1].y2], "a connected chain");
});

test("a cross-canvas step is cut to the cap, keeps its direction, and starts at the coin", () => {
  const segs = clipTrail([{ x: 700, y: 100 }], NOW, 20);
  assert.equal(segs.length, 1);
  const s = segs[0];
  assert.equal(s.clipped, true);
  near(len(s), 20);
  assert.deepEqual([s.x2, s.y2], [NOW.x, NOW.y], "anchored at the coin");
  near(s.y1, 100);
  assert.ok(s.x1 > NOW.x, "it points toward where the coin came from");
});

test("direction survives the clip on a diagonal", () => {
  const s = clipTrail([{ x: 400, y: 500 }], NOW, 10)[0];
  near(Math.atan2(s.y1 - s.y2, s.x1 - s.x2), Math.atan2(500 - 100, 400 - 100));
  near(len(s), 10);
});

test("no segment is ever longer than the cap, and the whole vector stays within steps x cap of the coin", () => {
  const trail = [{ x: -900, y: 900 }, { x: 800, y: -700 }, { x: -600, y: -600 }];
  const segs = clipTrail(trail, NOW, 22);
  assert.equal(segs.length, 3);
  for (const s of segs) assert.ok(len(s) <= 22 + 1e-9, "capped");
  const far = Math.max(...segs.flatMap((s) => [Math.hypot(s.x1 - NOW.x, s.y1 - NOW.y), Math.hypot(s.x2 - NOW.x, s.y2 - NOW.y)]));
  assert.ok(far <= 3 * 22 + 1e-9, "never reaches across the plot");
});

test("fade rises toward the coin; a cut segment is fainter than a whole one", () => {
  const segs = clipTrail([{ x: 60, y: 100 }, { x: 80, y: 100 }, { x: 95, y: 100 }], NOW, 50);
  for (let i = 1; i < segs.length; i++) assert.ok(segs[i].fade > segs[i - 1].fade, "older = fainter");
  near(segs.at(-1).fade, 1);
  const cut = clipTrail([{ x: 60, y: 100 }, { x: 80, y: 100 }, { x: 600, y: 100 }], NOW, 10);
  assert.ok(cut.every((s) => s.clipped));
  near(cut.at(-1).fade, CLIPPED_FADE);
  assert.ok(cut.every((s) => s.fade > 0 && s.fade <= 1));
  assert.ok(CLIPPED_FADE > 0 && CLIPPED_FADE < 1);
});

test("only the newest steps are used, at most the payload's three", () => {
  const trail = Array.from({ length: 6 }, (_, i) => ({ x: 10 * i, y: 0 }));
  assert.equal(TRAIL_MAX_STEPS, 3);
  assert.equal(clipTrail(trail, NOW, 500).length, 3);
  assert.equal(clipTrail(trail, NOW, 500, 2).length, 2);
});

test("empty, bad or zero-length input draws nothing and never throws", () => {
  assert.deepEqual(clipTrail([], NOW, 20), []);
  assert.deepEqual(clipTrail(null, NOW, 20), []);
  assert.deepEqual(clipTrail([{ x: 1, y: 1 }], null, 20), []);
  assert.deepEqual(clipTrail([{ x: 1, y: 1 }], { x: NaN, y: 0 }, 20), []);
  assert.deepEqual(clipTrail([{ x: 1, y: 1 }], NOW, 0), []);
  assert.deepEqual(clipTrail([{ x: 1, y: 1 }], NOW, NaN), []);
  assert.deepEqual(clipTrail([{ x: NaN, y: 1 }, null, { x: 5, y: Infinity }], NOW, 20), [], "non-finite points are dropped");
  assert.deepEqual(clipTrail([NOW], NOW, 20), [], "a coin that did not move has no vector");
});

test("the input is not mutated", () => {
  const trail = [{ x: 400, y: 400 }, { x: 300, y: 10 }];
  const copy = JSON.parse(JSON.stringify(trail));
  const now = { ...NOW };
  clipTrail(trail, now, 12);
  assert.deepEqual(trail, copy);
  assert.deepEqual(now, NOW);
});

test("pure: no I/O, no clock, no randomness, no DOM", () => {
  const code = readFileSync(new URL("./flowTrail.mjs", import.meta.url), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.doesNotMatch(code, /fetch\(|Date\.now|Math\.random|window|document|import /);
});
