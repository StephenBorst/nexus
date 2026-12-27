// The exit study walks trades the way the deployed engine does, chooses nothing with the future, and is wired to nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { evaluateExit, breakevenArmed } from "../../workers/nexus-agent-exec/logic.mjs";
import { R_CONTRACT, R_CONTRACT_SNAP } from "../../app/lib/rContract.mjs";
import { FORK_BE_BUFFER_PCT } from "../../app/lib/forkExit.mjs";
import * as R from "./exitStudyRules.mjs";

const SL = 2;
/** Prices from moves in R, for a trade with a 2% stop entered at 100. */
const bars = (rows, long = true) => {
  const px = (r) => 100 * (1 + (long ? 1 : -1) * r * SL / 100), out = { o: [], h: [], l: [], c: [] };
  for (const [o, up, down, c] of rows) { out.o.push(px(o)); out.h.push(px(long ? up : down)); out.l.push(px(long ? down : up)); out.c.push(px(c)); }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Float64Array.from(v)]));
};
const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
const walkOf = (rows, x = {}, long = true, opt) => R.walk(bars(rows, long), long, R.planOf(x, R_CONTRACT, SL), opt);

/** The deployed engine's own exit, asked once a minute at the close. */
function engine(b, long, config, levels) {
  const pos = { slPercent: SL, ...levels, tp_hits: [] }, parts = [];
  let left = 1;
  for (let m = 0; m < b.c.length; m++) {
    const pnl = (long ? 1 : -1) * (b.c[m] - b.o[0]) / b.o[0] * 100;
    pos.be_armed = breakevenArmed(pos, pnl, config.breakevenTriggerPct);
    for (let i = 0; i < 4; i++) {
      const a = evaluateExit(pos, pnl, (m + 1) * 60_000, config);
      if (!a) break;
      if (a.type === "TRAIL_UPDATE") { pos.peak_pnl_pct = a.peak; continue; }
      if (a.type === "PARTIAL_TP") { parts.push({ size: 0.5, r: pnl / SL, min: m + 1 }); left = 0.5; pos.tp_hits.push(a.level); continue; }
      parts.push({ size: left, r: pnl / SL, min: m + 1 });
      return { reason: a.reason, parts };
    }
  }
  return null;
}

test("the engine-run exits are the deployed engine's own, minute for minute (600 seeded trades, long and short)", () => {
  const rnd = R.mulberry32(7), seen = {};
  const cases = [
    [{}, { maxHoldHours: 168 }, { tpPercent: 3 }],
    [{ be: 1 }, { maxHoldHours: 168, breakevenTriggerPct: 2, breakevenBufferPct: FORK_BE_BUFFER_PCT }, { tpPercent: 3 }],
    [{ half: 1, be: 1, target: 2.5 }, { maxHoldHours: 168, breakevenTriggerPct: 2, breakevenBufferPct: FORK_BE_BUFFER_PCT }, { takeProfits: [{ pct: 2, sizePct: 50 }, { pct: 5, sizePct: 50 }] }],
    [{ half: 0.75 }, { maxHoldHours: 168 }, { takeProfits: [{ pct: 1.5, sizePct: 50 }, { pct: 3, sizePct: 50 }] }],
  ];
  for (let k = 0; k < 600; k++) {
    const long = rnd() < 0.5, rows = []; let at = 0;
    const step = 0.02 + rnd() * 0.12, n = k % 10 === 0 ? 168 * 60 : 4000, mult = n > 4000 ? 0.05 : 1;
    for (let i = 0; i < n; i++) { const o = at; at += (rnd() - 0.5) * step * 2 * mult; const hi = Math.max(o, at) + rnd() * 0.05, lo = Math.min(o, at) - rnd() * 0.05; rows.push([o, hi, lo, at]); }
    const b = bars(rows, long), [x, config, levels] = cases[k % cases.length];
    const mine = R.walk(b, long, R.planOf(x, R_CONTRACT, SL)), theirs = engine(b, long, config, levels);
    assert.equal(mine?.reason, theirs?.reason);
    if (!mine) continue;
    seen[mine.reason] = (seen[mine.reason] || 0) + 1;
    assert.equal(mine.parts.length, theirs.parts.length);
    mine.parts.forEach((p, i) => { near(p.r, theirs.parts[i].r, 1e-6); assert.equal(p.min, theirs.parts[i].min); assert.equal(p.size, theirs.parts[i].size); });
  }
  for (const r of ["TP", "SL", "BE", "TIMEOUT"]) assert.ok(seen[r] > 3, `${r} seen ${seen[r]}`);
});

test("a resting target needs the price to trade through it, pays its own level and no taker fee; the trigger pays market", () => {
  const touch = [[0, 0.1, -0.1, 0], [0, 1.5, -0.1, 1.2], [1.2, 1.3, 0.2, 0.3]];
  assert.equal(walkOf(touch, { rest: "limit" }), null, "touching isn't filling");
  const through = [[0, 0.1, -0.1, 0], [0, 1.6, -0.1, 0.9]];
  for (const long of [true, false]) {
    const lim = walkOf(through, { rest: "limit" }, long), trig = walkOf(through, { rest: "trigger" }, long);
    near(lim.parts[0].r, 1.5); assert.equal(lim.parts[0].taker, false); near(trig.parts[0].r, 1.5); assert.equal(trig.parts[0].taker, true);
    assert.equal(walkOf(through, {}, long), null, "today's engine looks at the close, so it saw neither");
  }
  const cost = { slip: 1, fundingBps: () => 0 };
  near(R.netOf(walkOf(through, { rest: "limit" }), SL, cost).bps, 300 - 3.5, 1e-6);
  near(R.netOf(walkOf(through, { rest: "trigger" }), SL, cost).bps, 300 - 7, 1e-6);
});

test("Orderly's trailing stop: from the best price so far, against us first, and never better than its own level", () => {
  const plan = { trail: { from: 0, dist: 1 }, target: null };
  near(walkOf([[0, 0.8, -0.2, 0.7], [0.7, 1.9, -0.25, 1.8]], plan).parts[0].r, -0.2); // 1R under the 0.8 already made: the minute's own new high comes after its low
  const up = [[0, 0.8, 0, 0.8], [0.8, 2, 0.8, 2], [2, 2.1, 1.05, 1.5], [1.5, 1.6, 0.9, 1]];
  const w = walkOf(up, plan); assert.equal(w.reason, "TRAIL"); assert.equal(w.min, 4); near(w.parts[0].r, 1.1);
  const gap = walkOf([[0, 2, 0, 2], [0.5, 0.6, 0.4, 0.5]], plan); near(gap.parts[0].r, 0.5); // opened past it: the open, not the level
  assert.equal(walkOf([[0, 0.9, -0.3, 0.1], [0.1, 0.9, -0.5, 0]], { trail: { from: 1, dist: 0.5 }, target: null }), null, "not started before +1R");
  assert.equal(R.planOf({ trail: { from: 0, dist: 1 } }, R_CONTRACT, 8).trail.dist, 5 / 8, "Orderly's own 5% limit");
});

test("the flat clock asks once, the flip closes at the opposite signal, and a strategy with a nearer target gets nearer levels", () => {
  const hours = (r, h) => Array.from({ length: h * 60 }, () => [r, r, r, r]);
  hours(0, 1)[0][0] = 0;
  const flat = [[0, 0, 0, 0], ...hours(0.3, 5)]; assert.deepEqual([walkOf(flat, { flatH: 4 }).reason, walkOf(flat, { flatH: 4 }).min], ["FLAT", 240]);
  const later = [[0, 0, 0, 0], ...hours(0.5, 4), ...hours(0.1, 5)]; assert.equal(walkOf(later, { flatH: 4 }), null, "outside the band at 4h: left alone after");
  assert.deepEqual([walkOf(flat, { flip: true }, true, { flipMin: 90 }).reason, walkOf(flat, { flip: true }, true, { flipMin: 90 }).min], ["FLIP", 90]);
  const snap = R.planOf({ be: 1, half: 1, target: 2.5 }, R_CONTRACT_SNAP, SL); assert.deepEqual([snap.be, snap.half, snap.target, snap.holdMin], [0.5, 0.5, 1.25, 1440]);
  assert.equal(R.BE_PCT, FORK_BE_BUFFER_PCT); near(R.planOf({ be: 1 }, R_CONTRACT, SL).beLevel * SL, 0.05);
});

test("costs: both fees, slippage and funding, in bps and R; the stress doubles fees and slippage only", () => {
  const w = { parts: [{ size: 0.5, r: 1, min: 60, taker: true }, { size: 0.5, r: -1, min: 600, taker: true }], reason: "SL", min: 600 }, cost = { slip: 1.5, fundingBps: (m) => m / 60 };
  const a = R.netOf(w, SL, cost), b = R.netOf(w, SL, { ...cost, stress: 2 });
  near(a.bps, -4 - 4 - 0.5 - 5); near(a.r, a.bps / 200); near(b.bps, -16 - 5.5); near(a.hold, 5.5);
});

test("the settings for a test window are chosen only on trades that had closed before it opened", () => {
  const ids = R.allSettings().map((s) => s.id), day = 864e5, open = Date.parse(R.TESTS[0][0]);
  const row = (t, good, min) => ({ t, base: { r: 0, min }, res: Object.fromEntries(ids.map((i) => [i, { r: i === good ? 1 : 0, min }])) });
  const past = Array.from({ length: 5 }, (_, i) => row(open - (9 + i) * day, "breakeven: at +1R", 60));
  const trap = Array.from({ length: 50 }, () => row(open - day, "breakeven: at +0.75R", 3 * 1440)); // opened before, closed after
  const picks = R.chooser([...past, ...trap], "breakeven");
  assert.deepEqual([picks[0].id, picks[0].n], ["breakeven: at +1R", 5]); assert.equal(picks[1].id, "breakeven: at +0.75R");
});

test("the bar: all eight or it's dropped; a flat result never passes", () => {
  const good = { dR: 0.05, dBps: 10, range: [0.01, 0.1], stressR: 0.04, stressBps: 8, windows: [0.1, 0.1, -0.1], strategies: [20, 30], coins: [7, 11], settings: [0.1, 0.05], dd: 10, ddBase: 12, otherCoins: 0.02 };
  assert.equal(R.judge(good).pass, true); assert.equal(R.judge(good).checks.length, 8);
  for (const bad of [{ dR: 0 }, { dBps: -1 }, { range: [-0.001, 0.1] }, { range: null }, { stressR: -0.01 }, { windows: [0.1, -0.1, -0.1] }, { strategies: [15, 30] }, { coins: [5, 11] }, { settings: [0.1, 0] }, { dd: 13 }, { otherCoins: null }]) assert.equal(R.judge({ ...good, ...bad }).pass, false, JSON.stringify(bad));
  near(R.LEVEL, 1 - 0.05 / 6);
  const rows = Array.from({ length: 200 }, (_, i) => ({ t: i * 864e5 / 5, v: 1 + (i % 2) })); const [lo, hi] = R.blockRange(rows, (x) => x.v, 0.95, { draws: 500 });
  assert.ok(lo <= 1.5 && hi >= 1.5 && lo > 1.3); assert.deepEqual(R.blockRange(rows, (x) => x.v, 0.95, { draws: 500 }), [lo, hi], "same seed, same range");
});

test("a data study only: nothing the site, the server or an agent runs imports it", () => {
  const walkDir = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" ? [] : e.isDirectory() ? walkDir(join(d, e.name)) : /\.(mjs|js|ts|tsx|jsx)$/.test(e.name) && !e.name.includes(".test.") ? [join(d, e.name)] : []));
  const root = new URL("../../", import.meta.url).pathname;
  assert.deepEqual(["app", "workers", "functions"].flatMap((d) => walkDir(join(root, d))).filter((f) => /exitStudy/.test(readFileSync(f, "utf8"))), []);
});

test("the page: its rules are the ones committed before any result, and its answer is the saved numbers'", () => {
  const at = (f) => readFileSync(new URL(`../../docs/research/exit-benchmarks-2026-12-27.${f}`, import.meta.url), "utf8");
  const [rules, results] = at("md").split("\n## Results"), saved = JSON.parse(at("json"));
  assert.equal(createHash("sha256").update(rules).digest("hex"), "c1428755a3f1014d9f342cfeae7de813d7c878b84a412fca48cda6e6dd0806f1");
  assert.deepEqual(Object.keys(saved.ideas), Object.keys(R.FAMILIES));
  for (const [k, x] of Object.entries(saved.ideas)) {
    const again = R.judge(x); // the bar, asked again of the saved numbers
    assert.equal(again.pass, false); assert.deepEqual(again.failed, x.verdict.failed);
    assert.ok(results.includes(`| ${R.FAMILIES[k].name} |`) && results.includes(`Dropped (${again.failed.length} of 8 failed)`), k);
  }
});
