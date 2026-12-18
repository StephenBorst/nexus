import test from "node:test";
import assert from "node:assert/strict";
import { kthSmallest, quantileFloor } from "./orderStat.mjs";

// mulberry32: seeded, so a failure reproduces
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sortedK = (xs, k) => [...xs].sort((a, b) => a - b)[k];
const same = (a, b) => a === b; // -0 === 0: the only difference allowed, and every caller only compares

test("kthSmallest = the full sort's k-th value on 3000 seeded lists (ties, runs, sorted, reversed, tiny, flat)", () => {
  const r = rng(20261218);
  const shapes = [
    (n) => Array.from({ length: n }, () => r() * 2 - 1),
    (n) => Array.from({ length: n }, () => Math.round(r() * 5) / 100), // heavy ties
    (n) => Array.from({ length: n }, (_, i) => i / 7), // sorted
    (n) => Array.from({ length: n }, (_, i) => -i), // reversed
    (n) => Array.from({ length: n }, () => 0.04), // flat
    (n) => Array.from({ length: n }, (_, i) => (i % 2 ? 1e-12 : -1e-12) * i), // organ pipe around zero
  ];
  for (let t = 0; t < 3000; t++) {
    const n = 1 + Math.floor(r() * 800);
    const xs = shapes[t % shapes.length](n);
    for (const k of [0, n - 1, Math.floor(r() * n), Math.min(n - 1, Math.ceil(0.9 * n) - 1)]) {
      assert.ok(same(kthSmallest(Float64Array.from(xs), n, k), sortedK(xs, k)), `shape ${t % shapes.length} n ${n} k ${k}`);
    }
  }
});

test("past 64 rounds it falls back to a sort and still answers right", () => {
  // a list built so the median-of-three keeps picking near an end is slow, never wrong: check a big adversarial-ish case
  const xs = Array.from({ length: 5000 }, (_, i) => (i % 2 ? i : 5000 - i));
  for (const k of [0, 1, 2499, 4998, 4999]) assert.equal(kthSmallest(Float64Array.from(xs), xs.length, k), sortedK(xs, k));
});

test("quantileFloor = explorerReads' old sort-based quantile", () => {
  const old = (arr, q) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]; };
  const r = rng(7);
  assert.equal(quantileFloor([], 0.5), null);
  for (let t = 0; t < 2000; t++) {
    const n = 1 + Math.floor(r() * 900);
    const xs = Array.from({ length: n }, () => (r() < 0.3 ? 0 : r() - 0.5));
    for (const q of [0, 0.2, 0.5, 0.8, 1]) assert.ok(same(quantileFloor(xs, q), old(xs, q)));
  }
  const xs = [3, 1, 2];
  quantileFloor(xs, 0.5);
  assert.deepEqual(xs, [3, 1, 2], "the caller's array is never reordered");
});
