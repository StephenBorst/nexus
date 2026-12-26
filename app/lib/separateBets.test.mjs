// /proof's Vs random: signals that fired together stay together, and too few separate bets print no percentage.
// Run: node --test app/lib/separateBets.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { separateBets, separateBetsBySide, vsRandom, MIN_SEPARATE_BETS, MIN_SHIFT_H } from "./separateBets.mjs";

const H0 = 24 * 20000; // an hour that starts a UTC day
const DAYS = 60, HOURS = DAYS * 24;
const seeded = (s) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const COINS = Array.from({ length: 11 }, (_, i) => `C${i}`);
/** Every coin's result at every hour. `r(h, coin)` = the result of an entry there. */
const poolsOf = (r, coins = COINS) => new Map(coins.map((c) => {
  const hs = [], rs = [];
  for (let i = 0; i < HOURS; i++) { const v = r(i, c); if (v != null) { hs.push(H0 + i); rs.push(v); } }
  return [c, { LONG: { hs, rs }, SHORT: { hs, rs: rs.map((x) => -x) } }];
}));
const eventsAt = (pools, hours, coins = COINS, side = "LONG") => hours.flatMap((i) => coins.map((c) => {
  const p = pools.get(c)[side], k = p.hs.indexOf(H0 + i); return { h: H0 + i, mkt: c, side, r: p.rs[k] };
}));
const daily = (n, at = 15) => Array.from({ length: n }, (_, d) => d * 24 + at);

test("eleven coins in one hour are one bet: a day counts once", () => {
  const pools = poolsOf(() => 1);
  assert.equal(separateBets(eventsAt(pools, daily(40)), pools).days, 40, "440 signals, 40 separate bets");
  assert.equal(separateBets(eventsAt(pools, daily(40).flatMap((h) => [h, h + 1, h + 5])), pools).days, 40, "three hours of one day are still one");
});

test("under the minimum there is no percentage at all, however good the record", () => {
  const pools = poolsOf((i) => (i % 24 === 15 ? 1.5 : -1));
  const few = separateBets(eventsAt(pools, daily(MIN_SEPARATE_BETS - 1)), pools);
  assert.deepEqual(few, { days: MIN_SEPARATE_BETS - 1, pct: null });
  const six = separateBets(eventsAt(pools, daily(6)), pools);
  assert.deepEqual([six, vsRandom({ bets: six }).value, vsRandom({ bets: six }).pct], [{ days: 6, pct: null }, "Too few", null]);
  assert.equal(typeof separateBets(eventsAt(pools, daily(MIN_SEPARATE_BETS)), pools).pct, "number");
});

test("200 strategies with no edge, on coins that move as one: the old way calls 3 in 10 of them great, this one about 1 in 20", () => {
  let apart = 0, together = 0;
  for (let k = 1; k <= 200; k++) {
    const rnd = seeded(k * 7919); for (let i = 0; i < 20; i++) rnd();
    const tape = Array.from({ length: HOURS }, () => (rnd() < 0.4 ? 1.5 : -1)); // one coin toss an hour, the same for every coin
    const pools = poolsOf((i) => tape[i]), ev = eventsAt(pools, daily(40));
    if (separateBets(ev, pools).pct >= 95) together++;
    // The old way draws each of the 440 signals on its own, so its spread shrinks with √440: past 1.645 of it = "beat 95%".
    const seen = tape.slice(15, 39 * 24 + 16), m = seen.reduce((a, b) => a + b, 0) / seen.length, sd = Math.sqrt(seen.reduce((a, b) => a + (b - m) ** 2, 0) / seen.length);
    if ((ev.reduce((a, e) => a + e.r, 0) / ev.length - m) / (sd / Math.sqrt(ev.length)) > 1.645) apart++;
  }
  assert.ok(apart >= 50, `old way: ${apart} of 200`);
  assert.ok(together >= 2 && together <= 20, `together: ${together} of 200`);
});

test("a real edge still shows, and a real loser reads low", () => {
  const rnd = seeded(5), noise = Array.from({ length: HOURS }, () => (rnd() < 0.4 ? 1.5 : -1));
  const good = poolsOf((i) => (i % 24 === 15 ? 1.5 : noise[i])), bad = poolsOf((i) => (i % 24 === 15 ? -1 : noise[i]));
  assert.ok(separateBets(eventsAt(good, daily(40)), good).pct > 90);
  assert.ok(separateBets(eventsAt(bad, daily(40)), bad).pct < 10);
});

test("same record, same number; a flat market is a coin toss; an hour with no price is never a 0", () => {
  const rnd = seeded(9), pools = poolsOf(() => (rnd() < 0.4 ? 1.5 : -1)), ev = eventsAt(pools, daily(40));
  assert.deepEqual(separateBets(ev, pools), separateBets([...ev].reverse(), pools));
  const flat = poolsOf(() => 0.2);
  assert.equal(separateBets(eventsAt(flat, daily(40)), flat).pct, 50);
  // prices exist only at 15:00: only whole-day shifts can be scored, and they are all the same = 50, not "beat a pile of zeros"
  const holes = poolsOf((i) => (i % 24 === 15 ? 0.2 : null));
  assert.equal(separateBets(eventsAt(holes, daily(40)), holes).pct, 50);
  assert.deepEqual(separateBets([], pools), { days: 0, pct: null });
  assert.deepEqual(separateBets(ev, null), { days: 0, pct: null });
  assert.ok(MIN_SHIFT_H >= 24);
});

test("the words: plain, with the count beside every percentage; unread is a dash", () => {
  const ok = vsRandom({ bets: { days: 43, pct: 85.6 } });
  assert.deepEqual([ok.value, ok.under, ok.short, ok.record], ["86%", "43 separate bets", "Vs random 86% · 43 separate bets", "beat 86% of random tries over 43 separate bets"]);
  const six = vsRandom({ bets: { days: 6, pct: 97.9 } }); // even if a board served one
  assert.equal(six.pct, null);
  assert.doesNotMatch(JSON.stringify(six), /%|98/);
  assert.equal(six.line, "Too early to compare with random: its signals came on 6 separate days, and we ask for 30. A day counts as one bet, however many coins it signalled.");
  assert.match(vsRandom({ bets: { days: 1, pct: null } }).line, /1 separate day,/);
  assert.deepEqual([vsRandom({ bets: { days: 0, pct: null } }).value, vsRandom({ bets: { days: 0, pct: null } }).under], ["—", "no signals yet"]);
  for (const n of [null, undefined, {}, { bets: null }, { beatsRandomPct: 100 }]) assert.deepEqual([vsRandom(n).value, vsRandom(n).line, vsRandom(n).record], ["—", null, null]);
  for (const v of [ok, six]) assert.doesNotMatch(JSON.stringify(v), /cluster|permut|p-value|null hyp|bootstrap|sigma|\bUTC\b|baseline/i);
});

test("wired: the board works it out on the main card's new-data line, and /proof's row and its detail read this one rule", async () => {
  const src = readFileSync(new URL("../../workers/nexus-lab-api/axisbt.mjs", import.meta.url), "utf8");
  assert.match(src, /bets: !!cfg\.oosExclude/);
  const { recordLine } = await import("./readBlock.mjs"), { readStats } = await import("./readPipeline.mjs");
  const numbers = readStats({ axis: "x", side: "BOTH" }, { r: { samples: 298, meanR: 0.1 }, random: { pooled: { pctBeaten: 99.8 } }, bets: { days: 43, pct: 85.6 } }, null);
  assert.deepEqual([numbers.beatsRandomPct, numbers.bets], [99.8, { days: 43, pct: 85.6 }], "added beside the older number, which other readers still use");
  assert.equal(recordLine({ registeredAt: "2026-11-08T00:00:00Z", numbers: { ...numbers, events: 298 } }), "298 signals since Nov 8 · average +0.10R · beat 86% of random tries over 43 separate bets");
});

test("longs and shorts are counted on their own days; a side under 30 has no percentage even when the whole record does", () => {
  const pools = poolsOf((i) => (i % 5 < 2 ? 1.5 : -1)), all = eventsAt(pools, daily(40)).map((e, i, a) => (i >= a.length - 11 * 10 ? { ...e, side: "SHORT" } : e));
  for (const p of pools.values()) p.SHORT = p.LONG;
  const b = separateBetsBySide(all, pools);
  assert.deepEqual([b.days, b.bySide.LONG.days, b.bySide.SHORT.days], [40, 30, 10]);
  assert.ok(b.pct != null && b.bySide.LONG.pct != null);
  assert.equal(b.bySide.SHORT.pct, null);
});

test("one rule everywhere: no screen or assistant file reads the old every-signal share", () => {
  const files = ["signals.mjs", "copilotLab.mjs", "copilotLive.mjs", "weeklyScorecard.mjs", "shadowLane.mjs", "wideStopView.mjs", "fadeGrade.mjs", "readTable.mjs", "readBlock.mjs"];
  for (const f of files) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
    assert.match(src, /from "\.\/separateBets\.mjs"/, f);
    assert.doesNotMatch(src, /beatsRandomPct|pctBeaten|beatPct|BEATS_RANDOM|BELOW_RANDOM/, f);
  }
});
