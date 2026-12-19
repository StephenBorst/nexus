// The forward-move horizons block of scoreEvents (axisbt.mjs) changes speed only (2026-12-19): each event's forward
// return is read once per horizon (it was read twice: the hit-rate pass and the drift pass), and a coin's drift over h
// hours is computed once per price spine per build (it was re-walked for every read on that coin). Run:
//   node --test workers/nexus-lab-api/axisbt.horizons.test.mjs
// REFERENCE below = the block as it stood before, word for word (with its own copies of agg / sideSplit). Every read on
// the fingerprint tapes, cold and warm, with the build caches on and off, must give the same bytes.
import test from "node:test";
import assert from "node:assert/strict";
import { scoreEvents, buildReadEvents, forwardReturn, callPnl, coinDrift, AXES, _setBuildCaches } from "./axisbt.mjs";
import { fingerprintTapes } from "./readFingerprint.mjs";

function agg(arr) {
  if (!arr.length) return { samples: 0, hitRate: 0, meanBps: 0 };
  const wins = arr.reduce((n, x) => n + (x > 0 ? 1 : 0), 0);
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  return { samples: arr.length, hitRate: Math.round((wins / arr.length) * 100), meanBps: Math.round(mean * 100000) / 10 };
}
function sideSplit(bySide) {
  const out = {};
  for (const s of ["LONG", "SHORT"]) { const a = agg(bySide[s] || []); out[s] = { samples: a.samples, hitRate: a.hitRate, meanBps: a.meanBps }; }
  return out;
}
function REFERENCE(all, horizons, minSamples) {
  const times = all.map((e) => e.t).sort((a, b) => a - b);
  const medT = times[Math.floor(times.length / 2)];
  return horizons.map((h) => {
    const pnls = [], fst = [], snd = [];
    for (const e of all) {
      const fr = forwardReturn(e.pmap, e.t, h);
      if (fr == null) continue;
      const pnl = callPnl(fr, e.side);
      pnls.push(pnl); (e.t <= medT ? fst : snd).push(pnl);
    }
    const a = agg(pnls), f = agg(fst), s = agg(snd);
    const stable = f.samples >= 5 && s.samples >= 5 && (f.meanBps > 0) === (s.meanBps > 0);
    let verdict = "INSUFFICIENT";
    if (a.samples >= minSamples) verdict = a.meanBps > 0 && stable ? "PREDICTIVE" : a.meanBps > 0 ? "PROMISING" : "NOISE";
    const bySide = { LONG: [], SHORT: [] };
    const base = [], ex = [], exF = [], exS = [], exBySide = { LONG: [], SHORT: [] }, baseBySide = { LONG: [], SHORT: [] };
    const driftOf = new Map(); // per coin, once per horizon
    for (const e of all) {
      const fr = forwardReturn(e.pmap, e.t, h);
      if (fr == null) continue;
      const pnl = callPnl(fr, e.side);
      bySide[e.side].push(pnl);
      if (!driftOf.has(e.pmap)) driftOf.set(e.pmap, coinDrift(e.pmap, h));
      const d = driftOf.get(e.pmap);
      if (d == null) continue;
      const b = callPnl(d, e.side), x = pnl - b;
      base.push(b); ex.push(x); (e.t <= medT ? exF : exS).push(x);
      baseBySide[e.side].push(b); exBySide[e.side].push(x);
    }
    const eA = agg(ex), eF = agg(exF), eS = agg(exS), bA = agg(base);
    const drift = {
      baseBps: bA.meanBps,
      excessBps: eA.meanBps,
      excessHitRate: eA.hitRate,
      excessStable: eF.samples >= 5 && eS.samples >= 5 && (eF.meanBps > 0) === (eS.meanBps > 0),
      bySide: Object.fromEntries(["LONG", "SHORT"].map((s) => [s, { baseBps: agg(baseBySide[s]).meanBps, excessBps: agg(exBySide[s]).meanBps, samples: exBySide[s].length }])),
    };
    return { h, ...a, stable, verdict, bySide: sideSplit(bySide), drift };
  });
}

const sets = () => {
  const [a, b, c] = fingerprintTapes();
  return [{ ...structuredClone(a.cs), coin: "BTC" }, structuredClone(a.cs), structuredClone(b.cs), structuredClone(c.cs)];
};
const HORIZONS = [4, 12, 24, 48];

test("every read's horizons block equals the kept reference, caches on (cold + warm) and off", () => {
  const cs = sets();
  let fired = 0;
  for (const axis of AXES) {
    if (!buildReadEvents(cs, axis.gen).length) continue; // no events = scoreEvents' early return, not this block
    const want = JSON.stringify(REFERENCE(buildReadEvents(cs, axis.gen), HORIZONS, 20));
    fired += buildReadEvents(cs, axis.gen).length;
    const cold = JSON.stringify(scoreEvents(cs, axis.gen, { horizons: HORIZONS, minSamples: 20 }).horizons);
    const warm = JSON.stringify(scoreEvents(cs, axis.gen, { horizons: HORIZONS, minSamples: 20 }).horizons);
    _setBuildCaches(false);
    let off;
    try { off = JSON.stringify(scoreEvents(sets(), axis.gen, { horizons: HORIZONS, minSamples: 20 }).horizons); } finally { _setBuildCaches(true); }
    assert.equal(cold, want, `${axis.name} cold`);
    assert.equal(warm, want, `${axis.name} warm`);
    assert.equal(off, want, `${axis.name} caches off`);
  }
  assert.ok(fired > 1000, "the tapes fire real events");
});

test("the cached drift is coinDrift exactly, whichever read asks first", () => {
  const cs = sets();
  const firing = AXES.filter((a) => buildReadEvents(cs, a.gen).length > 0);
  assert.ok(firing.length >= 2);
  const [x, y] = [firing[0], firing[firing.length - 1]];
  // two reads on the same coin sets share one spine per coin; the second read's drift comes from the cache
  const a = scoreEvents(cs, x.gen, { horizons: HORIZONS, minSamples: 20 }).horizons;
  const b = scoreEvents(cs, y.gen, { horizons: HORIZONS, minSamples: 20 }).horizons;
  assert.equal(JSON.stringify(a), JSON.stringify(REFERENCE(buildReadEvents(cs, x.gen), HORIZONS, 20)));
  assert.equal(JSON.stringify(b), JSON.stringify(REFERENCE(buildReadEvents(cs, y.gen), HORIZONS, 20)));
});
