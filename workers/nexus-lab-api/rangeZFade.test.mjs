// range_z_fade (batch 12), REGISTERED, counted from 2026-12-23 (docs/research/batch12-range-z-fade-prereg.md, signed by borst
// 2026-12-22). Paper only. Synthetic tapes only.
// Run: node --test workers/nexus-lab-api/rangeZFade.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DRAFT_READS_12 } from "./explorerDrafts12.mjs";
import { RANGE_Z_FADE, KILL_OVERLAP, rangeZFadeEvents } from "./rangeZFade.mjs";
import { overlapShare, killed } from "../../tools/explorers/powerCheck.mjs";
import { AXES, OVERLAP_PAIRS } from "./axisbt.mjs";
import { registeredReadLive, BRAIN_READS } from "./registeredReadLive.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { consensusOf } from "../../app/lib/marketStory.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { HOUSE_RUNS_OPEN, PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";

const AXIS = "range_z_fade", sha = (s) => createHash("sha256").update(s).digest("hex");
const H = 3600_000, T0 = Date.UTC(2026, 9, 1);
const PAGE = readFileSync(new URL("../../docs/research/batch12-range-z-fade-prereg.md", import.meta.url), "utf8");
function rng(seed) { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647; }
// A pulled-back walk (chop) with trending stretches, so both sides fire and efficiency has something to rank.
function tape(seed, n = 1500) {
  const r = rng(seed), out = []; let c = 100, drift = 0;
  for (let i = 0; i < n; i++) {
    if (i % 100 === 0) drift = r() < 0.4 ? (r() - 0.5) * 0.6 : 0;
    c = Math.max(20, c + (100 - c) * 0.03 + (r() - 0.5) * 1.6 + drift);
    out.push({ t: T0 + i * H, o: c, h: c + 0.3, l: c - 0.3, c, v: 1 });
  }
  return out;
}
const run = (candleHist, p) => rangeZFadeEvents({ coin: "X", candleHist }, null, {}, p);

// The page's words, straight: every window recomputed from scratch.
function byDefinition(candles, p = RANGE_Z_FADE) {
  const m = new Map(candles.map((c) => [c.t / H, c.c])), hs = [...m.keys()].sort((a, b) => a - b), memo = new Map();
  const eff = (h) => {
    if (memo.has(h)) return memo.get(h);
    let sum = 0, ok = m.has(h - 72);
    for (let k = h - 71; ok && k <= h; k++) { if (!m.has(k)) ok = false; else sum += Math.abs(m.get(k) - m.get(k - 1)); }
    const v = ok && sum > 0 ? Math.abs(m.get(h) - m.get(h - 72)) / sum : null;
    memo.set(h, v); return v;
  };
  const ev = []; let last = -Infinity;
  for (const h of hs) {
    if (h - last < p.cooldownH || eff(h) == null) continue;
    const xs = Array.from({ length: 72 }, (_, i) => m.get(h - i)), mean = xs.reduce((a, b) => a + b) / 72;
    const z = (m.get(h) - mean) / Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / 72);
    const prior = []; for (let k = h - 720; k < h; k++) { const e = eff(k); if (e != null) prior.push(e); }
    const rank = prior.reduce((a, e) => a + (e < eff(h) ? 1 : e === eff(h) ? 0.5 : 0), 0) / prior.length;
    if (Math.abs(z) >= p.z && prior.length >= p.minHistory && rank <= p.maxEffRank) { ev.push({ t: (h + 1) * H, side: z > 0 ? "SHORT" : "LONG" }); last = h; }
  }
  return ev;
}

test("registered as signed: scoreboard, brain (paper) and house run", () => {
  assert.deepEqual([...DRAFT_READS_12], []);
  assert.equal(AXES.find((a) => a.name === AXIS)?.gen, rangeZFadeEvents);
  assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === AXIS) }, { axis: AXIS, side: "BOTH", registeredAt: "2026-12-23T00:00:00Z",
    doc: "docs/research/batch12-range-z-fade-prereg.md", holdout: true, gradedExit: true, paperWallet: null, status: "running", live: false });
  assert.ok(BRAIN_READS.includes(AXIS) && HOUSE_RUNS_OPEN.includes(AXIS));
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40));
  assert.equal(PAPER_JUDGMENTS[AXIS].wallet, HOUSE_PAPER_IDS[AXIS]);
  assert.match(PAGE, /^\*\*SIGNED\.\*\* Signed by borst in session on 2026-12-22/m);
});

test("the page is pinned above Results, and Results carries the fingerprint and the signing-day overlap", () => {
  const at = PAGE.indexOf("## Results"), results = PAGE.slice(at), fp = READ_FINGERPRINTS[AXIS];
  assert.equal(sha(PAGE.slice(0, at)), "d4c6e927cb802a29b3128f9c843b2226daa8e0d01a69e374aa12851ba2f73852");
  for (const s of [fp.sha256, `${fp.events} events`, "42.3%", "57.6%", "33.9%", "20.5%", "The cap is 50%, and always was", "falling market"]) assert.ok(results.includes(s), s);
});

test("one bet with level_reclaim: same family and paired, so the two agreeing counts once", () => {
  assert.deepEqual([familyOf(AXIS), familyOf("level_reclaim")], ["bounce", "bounce"]);
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(AXIS)).map((p) => [...p]), [["level_reclaim", AXIS]]);
  const at = (axis) => ({ axis, family: familyOf(axis), coin: "BTC", side: "LONG" });
  assert.deepEqual(consensusOf([at(AXIS), at("level_reclaim")], OVERLAP_PAIRS), [], "the two agreeing is one bet, not an agreement");
  assert.equal(consensusOf([at(AXIS), at("btc_lead_lag")], OVERLAP_PAIRS)[0].count, "2 families", "the check itself can count to two");
});

// The brain sees closed candles only. Walked hour by hour through its own entry point, it fires exactly what is graded.
test("live = graded, hour by hour, holes included", () => {
  for (const seed of [11, 29]) {
    const r = rng(seed + 1), candleHist = tape(seed).filter(() => r() > 0.004), live = [];
    const empty = { oiHist: [], cvdHist: [], smHist: [], basisHist: [], liqHist: [], spotCvdHist: [] };
    for (let i = 400; i < 1500; i++) {
      const now = T0 + i * H + 10 * 60000, seen = candleHist.filter((c) => c.t + H <= now);
      const v = registeredReadLive(AXIS, [{ coin: "ETH", ...empty, candleHist: seen, oiHist: seen.map((c) => ({ t: c.t, price: c.c, oi: 1 })) }], now).ETH;
      if (v.side) live.push({ t: v.t, side: v.side });
    }
    const graded = run(candleHist).filter((e) => e.t >= T0 + 400 * H && e.t < T0 + 1500 * H);
    assert.ok(graded.length >= 5, `${graded.length}`);
    assert.deepEqual(live, graded, `seed ${seed}`);
  }
});

test("the numbers on the page are the numbers in the code", () => {
  assert.deepEqual({ ...RANGE_Z_FADE }, { windowH: 72, lookbackH: 720, minHistory: 300, maxEffRank: 0.40, z: 1.75, cooldownH: 24 });
  for (const s of ["72 hourly", "40th percentile", "1.75", "720 hours", "at least 300", "Cooldown 24h"]) assert.ok(PAGE.includes(s), s);
  assert.deepEqual({ ...KILL_OVERLAP }, { with: "level_reclaim", over: 0.50 });
  assert.match(PAGE, /more than 50%[\s\S]{0,120}`level_reclaim`/);
});

test("the fast body fires exactly what the page's words say, holes included, on both sides", () => {
  let longs = 0, shorts = 0;
  for (const seed of [3, 11, 29, 47]) for (const holes of [false, true]) {
    const r = rng(seed + 1), t = tape(seed).filter(() => !holes || r() > 0.004);
    const got = run(t);
    assert.deepEqual(got, byDefinition(t), `seed ${seed}, holes ${holes}`);
    longs += got.filter((e) => e.side === "LONG").length; shorts += got.filter((e) => e.side === "SHORT").length;
  }
  assert.ok(longs >= 10 && shorts >= 10, `${longs} / ${shorts}`);
});

test("no lookahead: the events up to any hour are the same with or without the hours after it", () => {
  const t = tape(11), full = run(t);
  for (let n = 400; n <= t.length; n += 37) assert.deepEqual(run(t.slice(0, n)), full.filter((e) => e.t <= t[n - 1].t + H));
});

test("a flat or mirrored tape: nothing on a constant price; up and down are treated alike", () => {
  assert.deepEqual(run(tape(3).map((c) => ({ ...c, c: 100 }))), []);
  assert.deepEqual(run([]), []);
  const flip = { LONG: "SHORT", SHORT: "LONG" }, t = tape(29);
  assert.deepEqual(run(t.map((c) => ({ ...c, c: 500 - c.c }))), run(t).map((e) => ({ t: e.t, side: flip[e.side] })));
});

test("the overlap count and the kill rule: over 50% kills, exactly 50% doesn't, other coins and sides don't count", () => {
  const D = 24 * H, e = (coin, side, t) => ({ coin, side, t: T0 + t });
  const A = [e("BTC", "LONG", 10 * D), e("ETH", "LONG", 10 * D)];
  const B = [e("BTC", "LONG", 11 * D), e("ETH", "SHORT", 10 * D), e("SOL", "LONG", 10 * D)];
  assert.deepEqual(overlapShare(A, B), { n: 2, share: 0.5, chance: 0 });
  assert.equal(overlapShare(A, [e("BTC", "LONG", 11 * D + 1)]).share, 0);
  assert.equal(overlapShare(A, [e("BTC", "LONG", 13 * D)]).chance, 0.25);
  assert.equal(overlapShare([], B).share, null);
  assert.deepEqual([killed(0.5), killed(0.5001), killed(0.401)], [false, true, false]);
});
