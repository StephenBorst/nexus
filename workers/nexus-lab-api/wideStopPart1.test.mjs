// The wide stop, Part 1 (wideStopPart1.mjs, docs/research/exit-wide-stop-prereg.md). Synthetic tapes only, no network.
// Run: node --test workers/nexus-lab-api/wideStopPart1.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { wideStopPart1, gradeBoth, gradeOnContract, RANDOM_METRIC } from "./wideStopPart1.mjs";
import { candlesByHour } from "./axisbt.mjs";
import { R_CONTRACT, R_CONTRACT_WIDE } from "../../app/lib/rContract.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import {
  WIDE_STOP_FROM, WIDE_STOP_FROM_MS, WIDE_STOP_FEE_BPS, WIDE_STOP_READS, WIDE_PART1_LINE, WIDE_STOP_DOC,
} from "../../app/lib/wideStop.mjs";

const H = 3600000;
const S = WIDE_STOP_FROM_MS / H; // the Part 1 start, as an hour
const page = readFileSync(new URL(`../../${WIDE_STOP_DOC}`, import.meta.url), "utf8");
const above = page.slice(0, page.indexOf("\n## Results"));

// A flat tape around 100 (every bar 99–101, so the 4h ATR is 2% and the stops sit at 2.4% / 4.0%), from S−200h to
// S+600h, with a hole from S+300 to S+480, and one path after S+10: bar 11 dips to 97.5 (under the house stop 97.6,
// above the wide 96), bar 12 runs to 106.5 (the wide target 106). No price row at S+50.
function tape() {
  const candleHist = [], oiHist = [];
  for (let h = S - 200; h <= S + 600; h++) {
    if (h >= S + 300 && h <= S + 480) continue;
    let bar = { o: 100, h: 101, l: 99, c: 100 };
    if (h === S + 11) bar = { o: 100, h: 100.5, l: 97.5, c: 98 };
    if (h === S + 12) bar = { o: 98, h: 106.5, l: 98, c: 105 };
    candleHist.push({ t: h * H, ...bar });
    if (h !== S + 50) oiHist.push({ t: h * H, price: bar.o, oi: 1, funding: 0 });
  }
  return { coin: "ETH", oiHist, candleHist };
}
const at = (h, side = "LONG") => ({ t: h * H, side });
// A made-up read: A before the start, B the path, C flat (time stop), D inside the hole, E too new, F no price.
const madeUp = () => [at(S - 1), at(S + 10), at(S + 100, "SHORT"), at(S + 290), at(S + 590), at(S + 50)];
const resolveTo = (gen, registeredAt = "2026-10-17T00:00:00Z") => (axis) => (axis === "made_up" ? { gen, registeredAt } : null);

test("the page's facts: the start, the fee, the 27 reads in its order, both contracts", () => {
  assert.equal(WIDE_STOP_FROM, "2026-12-13T00:00:00Z");
  assert.ok(above.includes(`## Part 1 · The same events, both contracts (counted from ${WIDE_STOP_FROM})`));
  assert.ok(above.includes(`Fees ${WIDE_STOP_FEE_BPS} bps taker each side on both`));
  const named = above.replace(/\s+/g, " ").match(/none added later \(a read registered after the signature needs its own page\):\s*([a-z0-9_,\s]+)\./)[1]
    .split(",").map((x) => x.trim()).filter(Boolean);
  assert.deepEqual([...WIDE_STOP_READS], named);
  for (const r of WIDE_STOP_READS) assert.ok(REGISTERED_READS.some((x) => x.axis === r), r);
  const b = wideStopPart1({ mainSets: [] });
  assert.deepEqual(b.contracts, { house: { ...R_CONTRACT }, wide: { ...R_CONTRACT_WIDE } });
  assert.equal(b.since, WIDE_STOP_FROM);
  assert.equal(b.randomRuns, 300);
  assert.equal(b.randomMetric, RANDOM_METRIC);
});

test("every one of the 27 reads is on the scoreboard; an empty card counts nothing and says so with nulls, never 0", () => {
  const b = wideStopPart1({ mainSets: [] });
  assert.deepEqual(b.reads.map((r) => r.axis), [...WIDE_STOP_READS]);
  for (const r of b.reads) {
    assert.equal(r.error, undefined, r.axis);
    assert.equal(r.fired, 0);
    assert.equal(r.house.meanR, null);
    assert.equal(r.wide.meanNetBps, null);
    assert.equal(r.paired.meanDiffBps, null);
    assert.equal(r.house.random.beatPct, null);
  }
});

test("one event, graded twice by the as-traded walker: the house stop is hit, the wide one rides to its target", () => {
  const cs = tape(), cbh = candlesByHour(cs.candleHist), lastH = S + 600;
  const g = gradeBoth(cbh, S + 10, "LONG", 100, lastH);
  assert.equal(g.state, "pair");
  assert.equal(g.house.reason, "SL");
  assert.equal(g.wide.reason, "TP");
  // fees 2 × 2.5 bps on the entry notional, taken off both the bps and the R
  assert.ok(Math.abs(g.house.bps - (-240 - 5)) < 1e-6, String(g.house.bps));
  assert.ok(Math.abs(g.house.r - (-2.45 / 2.4)) < 1e-9);
  assert.ok(Math.abs(g.wide.bps - (600 - 5)) < 1e-6, String(g.wide.bps));
  assert.ok(Math.abs(g.wide.r - (5.95 / 4)) < 1e-9);
});

test("pending on both, never 0: a window not recorded yet; a hole past the window is left out; no price = no levels", () => {
  const cs = tape(), cbh = candlesByHour(cs.candleHist), lastH = S + 600;
  assert.deepEqual(gradeBoth(cbh, S + 590, "LONG", 100, lastH), { state: "pending" });
  assert.deepEqual(gradeBoth(cbh, S + 290, "LONG", 100, lastH), { state: "gap" });
  assert.deepEqual(gradeBoth(cbh, S + 50, "LONG", undefined, lastH), { state: "no_levels" });
  // a 13% 4h ATR: 1.2× sits under the 20% bound, 2.0× past it. A stop past the bound on ONE contract leaves the event out of BOTH (the columns stay the same events)
  const wild = new Map([...cbh].map(([h, c]) => [h, h <= S + 10 ? { ...c, h: c.o * 1.065, l: c.o * 0.935 } : c]));
  assert.equal(gradeOnContract(wild, S + 10, "LONG", 100, "house", lastH).state, "closed");
  assert.equal(gradeOnContract(wild, S + 10, "LONG", 100, "wide", lastH).state, "no_levels");
  assert.deepEqual(gradeBoth(wild, S + 10, "LONG", 100, lastH), { state: "no_levels" });
});

test("rules 1–3 on a made-up read: from the start only, each column the same events, the paired line per event", () => {
  const b = wideStopPart1({ mainSets: [tape()], reads: ["made_up"], resolve: resolveTo(() => madeUp()) });
  const r = b.reads[0];
  assert.equal(r.since, new Date(WIDE_STOP_FROM_MS).toISOString());
  assert.equal(r.fired, 5, "the event an hour before the start never counts");
  assert.equal(r.scored, 2);
  assert.equal(r.pending, 1);
  assert.deepEqual(r.leftOut, { noLevels: 1, gap: 1 });
  assert.equal(r.house.n, 2);
  assert.equal(r.wide.n, 2);
  assert.deepEqual(r.house.exits, { TP: 0, SL: 1, TIMEOUT: 1 });
  assert.deepEqual(r.wide.exits, { TP: 1, SL: 0, TIMEOUT: 1 });
  // B: −245 / +595 bps; C: a short timed out flat, −5 bps on both
  assert.equal(r.house.meanNetBps, -125);
  assert.equal(r.wide.meanNetBps, 295);
  assert.equal(r.paired.n, 2);
  assert.equal(r.paired.meanDiffBps, 420);
  const dR = ((5.95 / 4 - -2.45 / 2.4) + (-0.05 / 4 - -0.05 / 2.4)) / 2;
  assert.equal(r.paired.meanDiffR, Math.round(dR * 100) / 100);
  // under 5 events: no random share yet, said as null
  assert.equal(r.house.random.beatPct, null);
  assert.equal(r.wide.random.beatPct, null);
});

test("a read registered after the start counts from its own registration", () => {
  const reg = new Date((S + 200) * H).toISOString();
  const r = wideStopPart1({ mainSets: [tape()], reads: ["made_up"], resolve: resolveTo(() => madeUp(), reg) }).reads[0];
  assert.equal(r.since, reg);
  assert.equal(r.fired, 2); // D and E only
  const off = wideStopPart1({ mainSets: [tape()], reads: ["gone"], resolve: resolveTo(() => madeUp()) }).reads[0];
  assert.deepEqual(off, { axis: "gone", error: "not_on_scoreboard" });
});

test("rule 3's random check: each contract against 300 random entries graded on that SAME contract, from 5 events", () => {
  // S+1 rides the path (−245 house, +595 wide); S+15..S+19 time out flat (−5 on both)
  const flat = () => [S + 1, S + 15, S + 16, S + 17, S + 18, S + 19].map((h) => at(h));
  const r = wideStopPart1({ mainSets: [tape()], reads: ["made_up"], resolve: resolveTo(flat) }).reads[0];
  assert.equal(r.scored, 6);
  for (const k of ["house", "wide"]) {
    assert.equal(r[k].random.runs, 300);
    assert.ok(Number.isFinite(r[k].random.beatPct) && r[k].random.beatPct >= 0 && r[k].random.beatPct <= 100, k);
  }
  // the random entries in this window (S+1 → S+19) are mostly longs that hit the path: −245 on the house stop, +595 on
  // the wide one. The same six events sit above most house replays and under most wide ones, which holds only if each
  // contract's random entries are graded on that contract.
  assert.ok(r.house.random.beatPct > r.wide.random.beatPct, JSON.stringify([r.house.random, r.wide.random]));
});

test("no verdict words, no edge: the block states numbers and rule 4's line", () => {
  assert.match(above, /\*\*This part decides nothing\.\*\*/);
  const b = wideStopPart1({ mainSets: [tape()], reads: ["made_up"], resolve: resolveTo(() => madeUp()) });
  const words = JSON.stringify(b) + WIDE_PART1_LINE;
  assert.doesNotMatch(words, /BEATS_RANDOM|LEANS_ABOVE|BELOW_RANDOM|NOT_DISTINGUISHABLE|PREDICTIVE|PROMISING|NOISE|proven|better|worse|wins?\b/i);
  assert.match(WIDE_PART1_LINE, /decides nothing/);
  assert.match(WIDE_PART1_LINE, /not an edge/);
});

test("the scoreboard serves it on the main coins under a new cache key; brain and exec never import it", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  // v36 added `wideStop`; a later bump (a new registration) keeps it
  const v = Number(src.match(/axisbtCacheKey = \(min\) => `axisbt:v(\d+):min\$\{min\}`/)?.[1]);
  assert.ok(v >= 36, `cache key v${v}`);
  assert.match(src, /wideStop = wideStopPart1\(\{ mainSets: studyMain \}\)/);
  assert.match(src, /shadow,\n\s+wideStop,\n\s+pipeline: \{/);
  for (const w of ["nexus-agent-brain", "nexus-agent-exec"]) {
    const dir = new URL(`../${w}/`, import.meta.url);
    for (const f of readdirSync(dir).filter((x) => /\.m?js$/.test(x))) {
      assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /wideStopPart1/, `${w}/${f}`);
    }
  }
});
