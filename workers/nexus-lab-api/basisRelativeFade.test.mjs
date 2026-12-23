// basis_relative_fade (batch 11), REGISTERED, counted from 2026-12-19 (docs/research/batch11-basis-relative-fade-prereg.md,
// signed by borst, PR #764: no overlap pair). The rule's own tests (moved from the draft's, plus a kept copy of the draft
// body), the nine-coin group, the brain's closed-hour wait, the scoreboard's main card + holdout line, the brain walked
// hour by hour against the scoreboard (late and re-written basis rows included), parity, the registration and the signed
// page. Synthetic tapes only; no network. Run: node --test workers/nexus-lab-api/basisRelativeFade.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  BASIS_GROUP_COINS, BASIS_GROUP_READS, BASIS_RELATIVE_FADE, BASIS_ROW_FINAL_MS,
  basisGroupContext, basisRelativeFadeEvents, finalBasisRows,
} from "./basisRelativeFade.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { AXES, OVERLAP_PAIRS, buildReadEvents, runHoldoutScorecard, _setBuildCaches } from "./axisbt.mjs";
import { EXPLORER_GENS } from "./explorerReads.mjs";
import { registeredReadLive, coinsFor, READ_LIVE, READ_SERIES, BRAIN_READS } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { BASIS_RUN_MINUTES, WRITE_UNTIL_MS } from "./basisRecorder.mjs";
import { RECORDED_COINS, HOLDOUT_COINS, FLOW_COINS } from "../../app/lib/recordedUniverse.mjs";
import { HOUSE_PAPER_SKIP, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";

const H = 3600000;
const T0 = Date.UTC(2026, 8, 1);
const MIN = 60000;

// mulberry32: the same tapes every run
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ── The kept reference: the draft's body exactly as signed (explorerDrafts11.mjs at PR #764, C1 + the `basis` part of
// batch11Context). The registered body must fire the same events on any tape where ARB and WLD carry no basis (as on
// every recorded series: FLOW_COINS never records them).
const KEPT = (() => {
  const lastByHour = (points, key) => {
    const m = new Map();
    const rows = [...(points || [])].filter((p) => p && Number.isFinite(Number(p[key])) && Number.isFinite(Number(p.t))).sort((a, b) => Number(a.t) - Number(b.t));
    for (const p of rows) m.set(hourBucket(p.t), { v: Number(p[key]), t: Number(p.t) });
    return m;
  };
  const median = (xs) => { const s = [...xs].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const groupMedian = (byCoin, at, min) => {
    const hours = new Set();
    for (const m of byCoin.values()) for (const h of m.keys()) hours.add(h);
    const out = new Map();
    for (const h of [...hours].sort((a, b) => a - b)) {
      const xs = [];
      for (const m of byCoin.values()) { const x = at(m, h); if (x) xs.push(x); }
      if (xs.length >= min) out.set(h, { med: median(xs.map((x) => x.r)), t: Math.max(...xs.map((x) => x.t)), n: xs.length });
    }
    return out;
  };
  const P = { lookbackH: 720, minHistory: 360, cooldownH: 24, basisMinGroup: 7, basisLo: 0.03, basisHi: 0.97 };
  const context = (sets) => {
    const sp = new Set(), bs = new Map();
    for (const cs of sets || []) {
      const c = String(cs?.coin || "").toUpperCase();
      if (!BASKET_COINS.includes(c) || sp.has(c)) continue;
      sp.add(c);
      const b = lastByHour(cs.basisHist, "basisPct");
      if (b.size) bs.set(c, b);
    }
    return { b11: { basis: groupMedian(bs, (m, h) => { const x = m.get(h); return x ? { r: x.v, t: x.t } : null; }, P.basisMinGroup) } };
  };
  const rankOf = (xs, lo, i) => { let below = 0, equal = 0; for (let k = lo; k < i; k++) { if (xs[k] < xs[i]) below++; else if (xs[k] === xs[i]) equal++; } return (below + equal / 2) / (i - lo); };
  const walk = (rows, p, decide) => {
    const ev = []; let lo = 0, last = -Infinity;
    for (let i = 0; i < rows.length; i++) {
      while (lo < i && rows[lo].h < rows[i].h - p.lookbackH) lo++;
      if (i - lo < p.minHistory || rows[i].h - last < p.cooldownH) continue;
      const side = decide(i, lo);
      if (!side) continue;
      ev.push({ t: rows[i].t, side }); last = rows[i].h;
    }
    return ev;
  };
  const events = (cs, _pmap, ctx, p = P) => {
    const g = ctx?.b11?.basis;
    if (!(g instanceof Map) || !g.size) return [];
    const b = lastByHour(cs?.basisHist, "basisPct");
    const rows = [];
    for (const h of [...b.keys()].sort((x, y) => x - y)) { const m = g.get(h); if (m) rows.push({ h, t: Math.max(b.get(h).t, m.t), a: b.get(h).v - m.med }); }
    const a = rows.map((r) => r.a);
    return walk(rows, p, (i, lo) => { const q = rankOf(a, lo, i); return q <= p.basisLo ? "LONG" : q >= p.basisHi ? "SHORT" : null; });
  };
  return { P, context, events };
})();

// A coin set: an oi:hist spine (a row a few minutes past each hour, as the brain writes it) + a basis:hist row each hour
// at `basisMin` past the hour (a function of the hour index; null = no row that hour). ARB / WLD get no basis (recorded
// truth) unless `basisFor` says otherwise.
function coinSet(coin, hours, seed, { basisMin = () => 17, shock = null, noBasis = coin === "ARB" || coin === "WLD", extra = null } = {}) {
  const r = rng(seed);
  let p = 100, b = -0.05 + (r() - 0.5) * 0.02;
  const oiHist = [], basisHist = [];
  for (let i = 0; i < hours; i++) {
    p *= 1 + (r() - 0.5) * 0.01;
    oiHist.push({ t: T0 + i * H + (2 + Math.floor(r() * 5)) * MIN, price: p, oi: 1, funding: 0.0001 });
    b = b * 0.9 + (-0.05) * 0.1 + (r() - 0.5) * 0.02 + (shock && shock.at === i ? shock.move : 0);
    const m = basisMin(i, r);
    if (!noBasis && m != null) basisHist.push({ t: T0 + i * H + m * MIN + 7000, basisPct: b });
    if (!noBasis && extra) { const x = extra(i, r, b); if (x) basisHist.push(x); }
  }
  basisHist.sort((x, y) => x.t - y.t);
  return { coin, oiHist, basisHist };
}
const mainSets = (hours, seed, opts = {}) => BASKET_COINS.map((c, i) => coinSet(c, hours, seed + i, opts[c] || {}));

// ── The group ───────────────────────────────────────────────────────────────────────────────────────────────────────
test("the group is the nine basis coins: the main-card basket less ARB and WLD, = RECORDED_COINS; ARB / WLD are never recorded", () => {
  assert.deepEqual([...BASIS_GROUP_COINS], BASKET_COINS.filter((c) => c !== "ARB" && c !== "WLD"));
  assert.deepEqual([...BASIS_GROUP_COINS].sort(), [...RECORDED_COINS].sort());
  assert.equal(BASIS_GROUP_COINS.length, 9);
  for (const c of ["ARB", "WLD"]) assert.ok(!FLOW_COINS.includes(c), `${c} would carry basis:hist: a new registration decides whether it joins`);
  for (const c of BASIS_GROUP_COINS) assert.ok(!HOLDOUT_COINS.includes(c));
});

test("9-coin median: odd count = the middle value, 8 = the mean of the middle two, 7 is the floor, 6 = no median", () => {
  const at = T0 + 100 * H + 17 * MIN;
  const vals = [-0.09, -0.07, -0.06, -0.05, -0.04, -0.03, -0.02, -0.01, 0.02]; // one per group coin, median −0.04
  const sets = BASIS_GROUP_COINS.map((c, i) => ({ coin: c, basisHist: [{ t: at + i * 1000, basisPct: vals[i] }] }));
  const h = hourBucket(at);
  const nine = basisGroupContext(sets, { ...BASIS_RELATIVE_FADE }).basisGroup.get(h);
  assert.equal(nine.n, 9); assert.equal(nine.med, -0.04); assert.equal(nine.t, at + 8000, "stamped at the latest row it used");
  const eight = basisGroupContext(sets.slice(0, 8), { ...BASIS_RELATIVE_FADE }).basisGroup.get(h);
  assert.equal(eight.n, 8); assert.ok(Math.abs(eight.med - (-0.05 + -0.04) / 2) < 1e-15);
  assert.equal(basisGroupContext(sets.slice(0, 7), { ...BASIS_RELATIVE_FADE }).basisGroup.get(h).n, 7);
  assert.equal(basisGroupContext(sets.slice(0, 6), { ...BASIS_RELATIVE_FADE }).basisGroup.get(h), undefined, "at least 7 of the 9");
  // the LAST row in an hour wins (the flow-series rule)
  const again = sets.map((s, i) => (i === 8 ? { ...s, basisHist: [...s.basisHist, { t: at + 10 * MIN, basisPct: -0.08 }] } : s));
  const g = basisGroupContext(again, { ...BASIS_RELATIVE_FADE }).basisGroup.get(h);
  assert.equal(g.med, -0.05); assert.equal(g.t, at + 10 * MIN);
});

test("ARB, WLD and every holdout coin are kept out of the group, even carrying basis; the holdout is measured against it", () => {
  const main = mainSets(900, 11);
  const withArbWld = main.map((s) => (s.coin === "ARB" || s.coin === "WLD" ? coinSet(s.coin, 900, s.coin === "ARB" ? 91 : 92, { noBasis: false, shock: { at: 700, move: 5 } }) : s));
  const hold = HOLDOUT_COINS.map((c, i) => coinSet(c, 900, 500 + i, { noBasis: false }));
  const a = basisGroupContext(main, { ...BASIS_RELATIVE_FADE }).basisGroup;
  for (const other of [withArbWld, [...main, ...hold], [...hold, ...main]]) {
    const b = basisGroupContext(other, { ...BASIS_RELATIVE_FADE }).basisGroup;
    assert.equal(b.size, a.size);
    for (const [h, v] of a) assert.deepEqual(b.get(h), v);
  }
  const ctx = basisGroupContext(main);
  assert.ok(basisRelativeFadeEvents(hold[0], null, ctx).length > 0, "a holdout coin fires on its own gap");
  // ARB / WLD fire nothing on the main card: no basis of their own
  for (const c of ["ARB", "WLD"]) assert.deepEqual(basisRelativeFadeEvents(main.find((s) => s.coin === c), null, ctx), []);
});

test("moved unchanged: the registered body fires the draft's events on every coin (ARB / WLD with no basis, as recorded)", () => {
  for (const seed of [3, 17, 41]) {
    const sets = mainSets(1300, seed, { SOL: { shock: { at: 900, move: -0.4 } }, LINK: { shock: { at: 1000, move: 0.4 } } });
    const hold = ["ZEC", "SUI"].map((c, i) => coinSet(c, 1300, seed + 50 + i, { noBasis: false }));
    const mine = basisGroupContext(sets), kept = KEPT.context(sets);
    let n = 0;
    for (const cs of [...sets, ...hold]) {
      const a = basisRelativeFadeEvents(cs, null, mine), b = KEPT.events(cs, null, kept);
      assert.deepEqual(a, b, `${cs.coin} seed ${seed}`); n += a.length;
    }
    assert.ok(n > 30, "the tapes must make it fire");
  }
  assert.deepEqual({ ...BASIS_RELATIVE_FADE }, KEPT.P, "the signed numbers, unchanged");
});

// ── The rule (its tests from the drafts file, moved with it) ────────────────────────────────────────────────────────
// 9 group coins with a basis that wiggles; SOL's basis gaps far under / over the group at set hours.
const COINS9 = [...BASIS_GROUP_COINS];
function wiggle(bump = () => 0) {
  return COINS9.map((coin, k) => ({
    coin,
    basisHist: Array.from({ length: 1200 }, (_, i) => ({ t: T0 + i * H + 60000, basisPct: -0.05 + 0.01 * Math.sin(i / 7 + k) + (coin === "SOL" ? bump(i) : 0) })),
  }));
}

test("fires both sides on its own tails, stamped at the row time, 24h apart, nothing before 360 hours", () => {
  const sets = wiggle((i) => (i === 700 ? -0.5 : i === 900 ? 0.5 : 0));
  const ev = basisRelativeFadeEvents(sets.find((s) => s.coin === "SOL"), null, basisGroupContext(sets));
  const at = (i) => ev.find((e) => e.t === T0 + i * H + 60000);
  assert.equal(at(700)?.side, "LONG");
  assert.equal(at(900)?.side, "SHORT");
  for (let k = 1; k < ev.length; k++) assert.ok(ev[k].t - ev[k - 1].t >= 24 * H - 60000);
  assert.ok(ev.every((e) => e.t >= T0 + 360 * H));
});

test("a market-wide basis move alone fires nothing new: the group median takes it out", () => {
  const flat = wiggle(), shifted = wiggle().map((s) => ({ ...s, basisHist: s.basisHist.map((p, i) => ({ ...p, basisPct: p.basisPct - i * 0.001 })) }));
  assert.deepEqual(basisRelativeFadeEvents(flat[2], null, basisGroupContext(flat)), basisRelativeFadeEvents(shifted[2], null, basisGroupContext(shifted)));
});

test("no group in the context or too few coins = no events, never a fallback", () => {
  const sets = wiggle();
  assert.deepEqual(basisRelativeFadeEvents(sets[0], null, {}), []);
  assert.deepEqual(basisRelativeFadeEvents(sets[0], null, null), []);
  assert.deepEqual(basisRelativeFadeEvents(sets[0], null, { basisGroup: new Map() }), []);
  const few = sets.slice(0, BASIS_RELATIVE_FADE.basisMinGroup - 1);
  assert.deepEqual(basisRelativeFadeEvents(few[0], null, basisGroupContext(few)), []);
});

test("no lookahead: the events on tapes cut at hour T are the full tapes' events before T", () => {
  for (const seed of [1, 7, 23]) {
    const full = mainSets(1500, seed);
    const fullCtx = basisGroupContext(full);
    for (const cut of [900, 1200]) {
      const end = T0 + cut * H;
      const part = full.map((s) => ({ coin: s.coin, oiHist: s.oiHist.filter((p) => p.t < end), basisHist: s.basisHist.filter((p) => p.t < end) }));
      const partCtx = basisGroupContext(part);
      for (let i = 0; i < full.length; i++) {
        assert.deepEqual(basisRelativeFadeEvents(part[i], null, partCtx), basisRelativeFadeEvents(full[i], null, fullCtx).filter((e) => e.t < end), `${full[i].coin} seed ${seed} cut ${cut}`);
      }
    }
  }
});

// ── The closed-hour wait (the brain) ────────────────────────────────────────────────────────────────────────────────
test("an hour's basis bucket closes at h + 30 min: the last moment a row can still join it (hourBucket rounds)", () => {
  assert.equal(BASIS_ROW_FINAL_MS, 30 * MIN);
  for (const h of [hourBucket(T0) + 5, hourBucket(T0) + 900]) {
    assert.equal(hourBucket(h * H + BASIS_ROW_FINAL_MS - 1), h, "a row written one ms before the close still lands in h");
    assert.equal(hourBucket(h * H + BASIS_ROW_FINAL_MS), h + 1, "from the close on, rows land in h + 1");
    assert.equal(hourBucket(h * H - BASIS_ROW_FINAL_MS), h, "the bucket opens at h − 30 min");
  }
  const rows = [{ t: T0 + 10 * H - 20 * MIN, basisPct: 1 }, { t: T0 + 10 * H + 17 * MIN, basisPct: 2 }, { t: T0 + 11 * H + 5 * MIN, basisPct: 3 }];
  assert.deepEqual(finalBasisRows(rows, T0 + 10 * H + 29 * MIN), [], "hour 10 is still open at :29");
  assert.deepEqual(finalBasisRows(rows, T0 + 10 * H + 30 * MIN).map((r) => r.basisPct), [1, 2], "closed at :30, both its rows");
  assert.deepEqual(finalBasisRows(rows, T0 + 11 * H + 30 * MIN).map((r) => r.basisPct), [1, 2, 3]);
  // the writer (basisRecorder.mjs) runs at :17, :21, :25 and never writes past :28:30, so a row is readable at the close
  assert.deepEqual([...BASIS_RUN_MINUTES], [17, 21, 25]);
  assert.ok(WRITE_UNTIL_MS + 60000 < BASIS_ROW_FINAL_MS, "a minute of KV read lag still fits before the close");
});

// The live tapes: basis rows land between :12 and :24 (HYPE's always at :28, the slowest coin), and on some hours a coin
// writes a SECOND row later in the same bucket (the last row wins), or an early row in the bucket's first half hour
// (h − 20 min). Every row of an hour lands inside its bucket, so the scoreboard's value for an hour is fixed once closed.
const liveOpts = (coin) => ({
  basisMin: (i, r) => (coin === "HYPE" ? 28 : i % 37 === 5 ? -20 : 12 + Math.floor(r() * 13)),
  extra: (i, r, b) => (i % 11 === 3 ? { t: T0 + i * H + 26 * MIN + 3000, basisPct: b + (r() - 0.5) * 0.06 } : null),
});
const LIVE_MAIN = BASKET_COINS.map((c, i) => coinSet(c, 1000, 700 + i, { ...liveOpts(c), shock: c === "AVAX" ? { at: 820, move: -0.5 } : c === "DOGE" ? { at: 880, move: 0.5 } : null }));
const LIVE_HOLD = ["ZEC", "INJ"].map((c, i) => coinSet(c, 1000, 800 + i, { ...liveOpts(c), noBasis: false }));
const LIVE_ALL = [...LIVE_MAIN, ...LIVE_HOLD];
const byCoin = (evs) => { const m = {}; for (const e of evs) (m[e.coin] ||= []).push({ t: e.t, side: e.side }); return m; };
// What the brain may say at `now`: the newest scoreboard event whose hour has closed and that is still fresh.
const expectedAt = (events, now) => {
  const fresh = (events || []).filter((e) => hourBucket(e.t) * H + BASIS_ROW_FINAL_MS <= now && now - e.t < READ_LIVE.maxAgeMs);
  if (!fresh.length) return null;
  const e = fresh.reduce((a, b) => (b.t >= a.t ? b : a));
  return { side: e.side, t: e.t };
};
const verdict = (v) => (v && v.side ? { side: v.side, t: v.t } : null);

test("parity, hour by hour: the brain fires exactly the scoreboard's events once their hour has closed (main + holdout)", () => {
  const ref = { ...byCoin(buildReadEvents(LIVE_MAIN, basisRelativeFadeEvents)), ...byCoin(buildReadEvents(LIVE_HOLD, basisRelativeFadeEvents, LIVE_MAIN)) };
  const all = Object.values(ref).flat();
  assert.ok(all.length > 20, "the tape must make it fire");
  const ticks = new Set();
  for (const e of all) { const close = hourBucket(e.t) * H + BASIS_ROW_FINAL_MS; for (const d of [-60000, -1, 0, 60000, 10 * MIN]) ticks.add(close + d); ticks.add(e.t + 60000); }
  for (let h = 700; h < 1000; h += 7) for (const m of [3, 15, 27, 29, 30, 31, 45]) ticks.add(T0 + h * H + m * MIN);
  let fired = 0;
  for (const now of [...ticks].sort((a, b) => a - b)) {
    const live = registeredReadLive("basis_relative_fade", LIVE_ALL, now);
    for (const cs of LIVE_ALL) {
      const want = expectedAt(ref[cs.coin], now);
      assert.deepEqual(verdict(live[cs.coin]), want, `${cs.coin} at +${((now - T0) / H).toFixed(3)}h`);
      if (want) { fired++; assert.ok(live[cs.coin].reason.startsWith("basis_relative_fade · ")); }
    }
  }
  assert.ok(fired > 20, "some ticks fired");
  // nothing is missed: every event has a whole 5-minute brain tick between its hour closing and its freshness running out
  for (const e of all) assert.ok(e.t + READ_LIVE.maxAgeMs - (hourBucket(e.t) * H + BASIS_ROW_FINAL_MS) >= 5 * MIN, `${e.t} leaves the brain no tick`);
});

test("the wait matters: on the basis rows in so far, the brain would fire events the scoreboard never grades", () => {
  // the same walk without the wait (no `asOf`, the coin's open hour kept): some tick disagrees with the scoreboard
  const ref = byCoin(buildReadEvents(LIVE_MAIN, basisRelativeFadeEvents));
  let apart = 0;
  for (let h = 700; h < 1000; h++) {
    for (const m of [20, 27]) {
      const now = T0 + h * H + m * MIN;
      const seen = LIVE_MAIN.map((cs) => ({ coin: cs.coin, basisHist: cs.basisHist.filter((p) => p.t <= now) }));
      const ctx = basisGroupContext(seen, BASIS_RELATIVE_FADE, {}); // asOf null: no wait
      for (const cs of seen) {
        const ev = basisRelativeFadeEvents(cs, null, { basisGroup: ctx.basisGroup }).filter((e) => now - e.t < READ_LIVE.maxAgeMs);
        const naive = ev.length ? { side: ev[ev.length - 1].side, t: ev[ev.length - 1].t } : null;
        const want = (ref[cs.coin] || []).filter((e) => e.t <= now && now - e.t < READ_LIVE.maxAgeMs).pop();
        if (JSON.stringify(naive) !== JSON.stringify(want ? { side: want.side, t: want.t } : null)) apart++;
      }
    }
  }
  assert.ok(apart > 0, "this tape must show the open-hour disagreement the wait prevents");
});

test("asOf only withholds an hour until it closes: it never changes a closed hour's median", () => {
  const full = basisGroupContext(LIVE_MAIN).basisGroup;
  for (const h of [500, 640, 777, 900]) {
    for (const m of [1, 10, 20, 28, 29, 30, 45, 59]) {
      const now = T0 + h * H + m * MIN;
      const seen = LIVE_MAIN.map((cs) => ({ coin: cs.coin, basisHist: cs.basisHist.filter((p) => p.t <= now) }));
      const b = basisGroupContext(seen, BASIS_RELATIVE_FADE, { asOf: now }).basisGroup;
      for (const [hh, v] of b) assert.deepEqual(v, full.get(hh), `hour ${hh} at +${h}h${m}m`);
      if (m >= 30) assert.deepEqual(b.get(h), full.get(h), "closed at :30");
      else assert.equal(b.get(h), undefined, "the hour waits until :30");
    }
  }
});

test("all nine or none: a group coin missing sits the read out on every coin, said; the tick loads the nine", () => {
  const now = T0 + 900 * H + 40 * MIN;
  const live = registeredReadLive("basis_relative_fade", LIVE_ALL.filter((c) => c.coin !== "LINK"), now);
  for (const v of Object.values(live)) assert.deepEqual(v, { side: null, t: null, reason: "9-coin basis group not loaded (LINK missing)" });
  // ARB and WLD are not in the group: missing them changes nothing
  const noArbWld = registeredReadLive("basis_relative_fade", LIVE_ALL.filter((c) => c.coin !== "ARB" && c.coin !== "WLD"), now);
  const full = registeredReadLive("basis_relative_fade", LIVE_ALL, now);
  for (const [c, v] of Object.entries(noArbWld)) assert.deepEqual(v, full[c]);
  assert.deepEqual(coinsFor(["basis_relative_fade"], ["ZEC"]).sort(), [...BASIS_GROUP_COINS, "ZEC"].sort());
  assert.deepEqual(coinsFor(["session_fade"], ["ETH", "ZEC"]), ["ETH", "ZEC", "BTC"], "no other read loads the group");
  const brain = readFileSync(new URL("../nexus-agent-brain/index.js", import.meta.url), "utf8");
  assert.match(brain, /const basisUnread = BASIS_GROUP_COINS\.filter\(\(c\) => unreadCoins\.has\(c\)\);/);
  assert.match(brain, /BASIS_GROUP_READS\.includes\(read\) && basisUnread\.length\s+\? \{ side: null, t: null, reason: `9-coin basis history read failed/);
});

// ── The scoreboard: one group, main card + holdout line ──────────────────────────────────────────────────────────────
const MAIN = [...mainSets(1000, 300, { ETH: { shock: { at: 800, move: -0.4 } } }), coinSet("SUI", 1000, 330, { noBasis: false })];
const HOLD = ["ZEC", "INJ"].map((c, i) => coinSet(c, 1000, 400 + i, { noBasis: false }));
const direct = (sets, groupFrom) => {
  const ctx = basisGroupContext(groupFrom);
  const m = {};
  for (const cs of sets) { const ev = basisRelativeFadeEvents(cs, null, ctx); if (ev.length) m[cs.coin] = ev; }
  return m;
};

test("main card: the scoreboard's events = the rule on each coin against the nine's median (SUI measured, never in it)", () => {
  for (const on of [true, false]) {
    _setBuildCaches(on);
    try {
      const got = byCoin(buildReadEvents(MAIN, basisRelativeFadeEvents));
      assert.deepEqual(got, direct(MAIN, MAIN.filter((c) => BASIS_GROUP_COINS.includes(c.coin))), `caches ${on}`);
      assert.ok(Object.keys(got).length >= 7 && got.SUI?.length > 0 && !got.ARB && !got.WLD);
    } finally { _setBuildCaches(true); }
  }
});

test("holdout line: each holdout coin against the MAIN card's median (context only); without it, nothing fires", () => {
  const ctxSets = MAIN.filter((c) => BASKET_COINS.includes(c.coin)); // index.js passes the main card's 11
  const got = byCoin(buildReadEvents(HOLD, basisRelativeFadeEvents, ctxSets));
  assert.deepEqual(got, direct(HOLD, MAIN));
  assert.ok(got.ZEC?.length > 0 && got.INJ?.length > 0);
  assert.deepEqual(buildReadEvents(HOLD, basisRelativeFadeEvents, MAIN.filter((c) => c.coin === "BTC")), [], "BTC alone is no group: never a fallback");
  const sc = runHoldoutScorecard(HOLD, { horizons: [4], minSamples: 1, axes: ["basis_relative_fade"], ctxSets });
  assert.deepEqual(sc.coins, ["ZEC", "INJ"], "the context coins are not graded");
  assert.ok(sc.axes.find((a) => a.name === "basis_relative_fade").horizons[0].samples > 0);
});

test("only a basis-group read gets the group: every other read's context is as before", () => {
  let seen = null;
  const spy = (cs, _pmap, ctx) => { seen = ctx; return []; };
  buildReadEvents(MAIN, spy);
  assert.ok(seen && !("basisGroup" in seen) && !("basket24" in seen));
  for (const f of ["./explorerReads.mjs", "./relativeReversal.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /basisGroup/, `${f}: no other registered body reads the basis group`);
  }
});

// ── Parity events (GET /agent/:a/parity and the 30-trade judge) ──────────────────────────────────────────────────────
const kvOf = (sets, fail = null) => {
  const m = new Map();
  for (const cs of sets) for (const k of ["oiHist", "basisHist"]) m.set(READ_SERIES[k](cs.coin), JSON.stringify(cs[k]));
  return { get: async (k) => { if (fail && k.includes(fail)) throw new Error("kv down"); return m.get(k) ?? null; } };
};

test("parity reads the same nine-coin median as the scoreboard, for the config's coins only; an unread group coin = unread", async () => {
  const cfg = { mode: "PAPER", signalMode: "REGISTERED_READ", read: "basis_relative_fade", symbols: ["PERP_ETH_USDC", "PERP_ZEC_USDC"] };
  const ev = await parityEvents(kvOf([...MAIN, ...HOLD]), cfg, "basis_relative_fade");
  const want = [
    ...direct(MAIN.filter((c) => c.coin === "ETH"), MAIN).ETH.map((e) => ({ coin: "ETH", ...e })),
    ...direct(HOLD.filter((c) => c.coin === "ZEC"), MAIN).ZEC.map((e) => ({ coin: "ZEC", ...e })),
  ];
  assert.ok(want.length > 0);
  assert.deepEqual(ev, want);
  await assert.rejects(parityEvents(kvOf([...MAIN, ...HOLD], "basis:hist:LINK"), cfg, "basis_relative_fade"), "a group coin unread = parity unread, never a DRIFT");
});

// ── Registration ────────────────────────────────────────────────────────────────────────────────────────────────────
test("registered: on the scoreboard with this very body, counted from 2026-12-19, holdout line, house run on, no overlap pair", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === "basis_relative_fade");
  assert.deepEqual({ ...reg }, { axis: "basis_relative_fade", side: "BOTH", registeredAt: "2026-12-19T00:00:00Z", doc: "docs/research/batch11-basis-relative-fade-prereg.md", holdout: true, gradedExit: true, paperWallet: null, status: "running", live: false });
  assert.equal(AXES.find((a) => a.name === "basis_relative_fade")?.gen, basisRelativeFadeEvents);
  assert.equal(EXPLORER_GENS.basis_relative_fade, basisRelativeFadeEvents);
  assert.ok(BRAIN_READS.includes("basis_relative_fade"), "the brain can run it on paper (REGISTERED_READ)");
  assert.deepEqual([...BASIS_GROUP_READS], ["basis_relative_fade"]);
  assert.equal(HOUSE_PAPER_SKIP.basis_relative_fade, undefined, "borst 2026-12-22 (open-observatory.md): a run needs no signed page");
  assert.ok(HOUSE_PAPER_IDS.basis_relative_fade);
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes("basis_relative_fade")), [], "borst: no overlap pair (not with funding_basis_split)");
  assert.equal(READ_FINGERPRINTS.basis_relative_fade?.events, 81);
  const stages = JSON.parse(readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8"));
  // The snapshot moves with every watcher write (events accrue), so pin what is true of the registration, not a count.
  assert.equal(stages.reads.basis_relative_fade.stage, "REGISTERED");
  assert.equal(typeof stages.reads.basis_relative_fade.events, "number");
});

// ── The signed page ─────────────────────────────────────────────────────────────────────────────────────────────────
// Signed by borst 2026-12-18 (PR #764, merged): the page is pinned above Results from here on.
const SIGNED_PREREG = "93ea6df90a1a305932533a8d1e61b2688d7cd17c11f877d2b3d54f6f8d3feec1";

test("signed: the page is pinned above Results, states the rule's numbers, and records the signature + counted start", () => {
  const page = readFileSync(new URL("../../docs/research/batch11-basis-relative-fade-prereg.md", import.meta.url), "utf8");
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), SIGNED_PREREG, "batch11-basis-relative-fade-prereg.md changed above Results");
  assert.ok(page.includes("## Results\n\n(Append below. Never edit above this line.)"));
  assert.match(above, /\*\*SIGNED\.\*\* Signed by borst on 2026-12-18/);
  assert.match(above, /Out-of-sample events start at 2026-12-19T00:00:00Z/);
  assert.doesNotMatch(above, /unsigned|Awaiting borst/i);
  const p = BASIS_RELATIVE_FADE;
  assert.match(above, new RegExp(`\\*\\*${Math.round(p.basisLo * 100)}rd percentile\\*\\*`));
  assert.match(above, new RegExp(`\\*\\*${Math.round(p.basisHi * 100)}th percentile\\*\\*`));
  assert.match(above, /\*\*30 days\*\* \(720 hours, with \*\*at least 360\*\*/);
  assert.equal(p.lookbackH, 720); assert.equal(p.minHistory, 360); assert.equal(p.cooldownH, 24);
  assert.match(above, new RegExp(`\\*\\*at least ${p.basisMinGroup} of the\\s+9\\*\\*`));
  assert.match(above, /\*\*Cooldown 24h\*\*\s+per coin/);
  assert.match(above, /ARB and\s+WLD have no recorded basis, so nine carry it/);
  const results = page.slice(page.indexOf("## Results"));
  assert.match(results, /Fingerprint: 81 events, sha256\s+`042b1eaebb0f2f6999b700362c7bf24e0ae045357f3a7fbddc225c7c953c10a5`/);
});
