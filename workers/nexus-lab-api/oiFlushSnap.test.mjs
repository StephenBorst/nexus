// oi_flush_snap (batch 15), REGISTERED 2026-12-23, paper only (docs/research/batch15-oi-flush-snap-prereg.md), graded and
// traded on its own exit (R_CONTRACT_SNAP). Synthetic tapes only. Run: node --test workers/nexus-lab-api/oiFlushSnap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { OI_FLUSH_SNAP, oiFlushSnapEvents } from "./oiFlushSnap.mjs";
import { AXES, OVERLAP_PAIRS, runScorecard, eventsWithR, gradeEventR, buildRandomPools, priceByHour } from "./axisbt.mjs";
import { OKX_OI_READS, OKX_OI_LATE_MS } from "./explorerReads.mjs";
import { OKX_OI_RUN_MINUTE, okxOiKey } from "./okxOi.mjs";
import { registeredReadLive, registeredReadRefusal, seriesFor, BRAIN_READS } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { randomEntryCheck } from "./badgeReplays.mjs";
import { h4Atr14FracAt } from "../../app/lib/atr.mjs";
import { R_CONTRACT, R_CONTRACT_SNAP } from "../../app/lib/rContract.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { HOUSE_PAPER_IDS, readPaperConfig } from "../../app/lib/housePaper.mjs";
import { HOUSE_RUNS_OPEN, PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";

const AXIS = "oi_flush_snap", H = 3600_000, T0 = Date.UTC(2026, 6, 1), N = 1400;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const PAGE = readFileSync(new URL("../../docs/research/batch15-oi-flush-snap-prereg.md", import.meta.url), "utf8");
// A quiet walk with a forced move every ~30 hours: three hours one way with OKX's open interest dropping, then a partial return.
function tape(seed, n = N) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = 100, okx = 50000, dir = 1;
  const oiHist = [], candleHist = [], okxOiHist = [];
  for (let i = 0; i < n; i++) {
    const o = p, k = i % 31;
    if (k === 0) dir = rnd() < 0.5 ? 1 : -1;
    const forced = k < 3 && i > 100, back = k >= 4 && k < 8 && i > 100;
    p *= 1 + (rnd() - 0.5) * 0.012 + (forced ? dir * 0.011 : back ? -dir * 0.005 : 0);
    okx *= 1 + (rnd() - 0.48) * 0.012 - (forced ? 0.012 : 0);
    candleHist.push({ t: T0 + i * H, o, h: Math.max(o, p) * (1 + rnd() * 0.002), l: Math.min(o, p) * (1 - rnd() * 0.002), c: p, v: 1 });
    oiHist.push({ t: T0 + i * H + 120000, price: o, oi: 1000, funding: (rnd() - 0.5) * 0.0004 });
    okxOiHist.push({ t: T0 + i * H, coin: okx, usd: Math.round(okx * p) });
  }
  return { coin: "ETH", oiHist, candleHist, okxOiHist, cvdHist: [], smHist: [], basisHist: [], liqHist: [], spotCvdHist: [] };
}
const run = (cs) => oiFlushSnapEvents(cs);
const key = (e) => `${e.t}|${e.side}`;
const SEEDS = [1, 7, 11];

test("registered as the page says: scoreboard, brain (paper), house run, first 30, fingerprint", () => {
  assert.equal(AXES.find((a) => a.name === AXIS)?.gen, oiFlushSnapEvents);
  assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === AXIS) }, { axis: AXIS, side: "BOTH", registeredAt: "2026-12-24T00:00:00Z",
    doc: "docs/research/batch15-oi-flush-snap-prereg.md", holdout: true, gradedExit: true, paperWallet: null });
  assert.ok(BRAIN_READS.includes(AXIS) && OKX_OI_READS.includes(AXIS) && seriesFor(AXIS).includes("okxOiHist"));
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40));
  assert.ok(HOUSE_RUNS_OPEN.includes(AXIS));
  assert.equal(PAPER_JUDGMENTS[AXIS].wallet, HOUSE_PAPER_IDS[AXIS]);
  assert.equal(registeredReadRefusal(readPaperConfig(AXIS)), null);
  for (const mode of ["ASSISTED", "AUTONOMOUS"]) assert.ok(registeredReadRefusal({ ...readPaperConfig(AXIS), mode }), mode);
  assert.equal(familyOf(AXIS), "washout");
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(AXIS)).map((p) => p.find((x) => x !== AXIS)).sort(), ["level_reclaim", "liquidation_flush_absorb", "session_momentum"]);
  const fp = READ_FINGERPRINTS[AXIS], at = PAGE.indexOf("## Results"), results = PAGE.slice(at);
  assert.ok(results.includes(fp.sha256) && results.includes(`${fp.events} events`));
  assert.equal(sha(PAGE.slice(0, at)), "d9d7f3e1f9a75ca7b1812cb8540a2fafd3c0d53976f77ca9d57024f7d8be283d");
});

test("the page states the settings the code runs", () => {
  const flat = PAGE.replace(/\s+/g, " "), p = OI_FLUSH_SNAP;
  assert.deepEqual({ ...p }, { flushH: 4, moveAtr: 0.75, oiPct: 0.1, lookbackH: 720, minHistory: 360, turnFromH: 2, turnToH: 8, retrace: 0.382, fundPct: 0.5, cooldownH: 24 });
  for (const words of ["Over **4 hours**", "at least **0.75** of the coin's 4h ATR-14", "**10th percentile**", "prior **720 hours**", "at least **360** readings",
    "From **2 to 8 hours**", "at least **38.2%**", "**50th percentile**", "**Cooldown 24h**", "| Target | 1.5R | **0.75R** |", "| Time stop | 168h | **24h** |"]) assert.ok(flat.includes(words), words);
  assert.ok(p.turnFromH * H >= OKX_OI_LATE_MS, "no turn before the latest an in-time OKX reading can land");
});

// The page's words, straight: one question asked of every hour on its own, "is this the first turn of some flush?"
function byDefinition(cs) {
  const bar = new Map(cs.candleHist.map((c) => [c.t / H, c])), f = new Map(cs.oiHist.map((r) => [Math.floor(r.t / H), r.funding]));
  const oi = new Map(cs.okxOiHist.filter((r) => !r.late).map((r) => [r.t / H + 1, r.coin])); // known at its bar's end
  const close = (m) => bar.get(m - 1)?.c;                                                    // price at the top of hour m
  const chg = (m) => (oi.has(m) && oi.has(m - 4) ? oi.get(m) / oi.get(m - 4) - 1 : null);
  const rank = (get, m) => { const xs = []; for (let k = m - 720; k < m; k++) { const v = get(k); if (v != null) xs.push(v); } const x = get(m); return xs.length < 360 || x == null ? null : (xs.filter((v) => v < x).length + xs.filter((v) => v === x).length / 2) / xs.length; };
  const turnOf = (m, sign) => { // sign +1: a selling flush ending at m → when it turns, or null
    const from = close(m - 4), to = close(m), atr = h4Atr14FracAt(bar, m - 1);
    if (from == null || to == null || !(atr > 0) || !(-sign * (to / from - 1) >= 0.75 * atr) || !(chg(m) < 0)) return null;
    const r = rank(chg, m); if (r == null || r > 0.1) return null;
    const four = [4, 3, 2, 1].map((k) => bar.get(m - k)); if (four.some((c) => !c)) return null;
    const ext = sign > 0 ? Math.min(...four.map((c) => c.l)) : Math.max(...four.map((c) => c.h));
    for (let h = m + 2; h <= m + 8; h++) {
      const c = bar.get(h - 1); if (!c || (sign > 0 ? c.l < ext : c.h > ext)) return null;
      if (sign * (c.c - (ext + 0.382 * (from - ext))) >= 0) return h;
    }
    return null;
  };
  const ev = []; let last = -Infinity;
  for (let h = T0 / H; h <= T0 / H + N + 1; h++) {
    if (h - last < 24) continue;
    for (const [sign, side] of [[1, "LONG"], [-1, "SHORT"]]) {
      let hit = false; for (let m = h - 8; m <= h - 2 && !hit; m++) hit = turnOf(m, sign) === h;
      const r = hit ? rank((k) => f.get(k), h - 1) : null;
      if (r != null && (sign > 0 ? r <= 0.5 : r >= 0.5)) { ev.push({ t: h * H, side }); last = h; break; }
    }
  }
  return ev;
}

test("the code is the page: a from-scratch re-reading finds the same events, both sides, holes and late rows included", () => {
  let n = 0; const sides = new Set();
  for (const seed of SEEDS) {
    const cs = tape(seed);
    const holed = { ...cs, candleHist: cs.candleHist.filter((_, i) => i % 211 !== 60), okxOiHist: cs.okxOiHist.map((r, i) => (i % 13 === 5 ? { ...r, late: true } : r)) };
    for (const x of [cs, holed]) { const got = run(x); assert.deepEqual(got, byDefinition(x), `seed ${seed}`); n += got.length; got.forEach((e) => sides.add(e.side)); }
  }
  assert.ok(n >= 30, `${n}`);
  assert.deepEqual([...sides].sort(), ["LONG", "SHORT"]);
});

test("only OKX's coins decide: dollars and Orderly's open interest are never read, and no OKX means no events", () => {
  const cs = tape(7), base = run(cs);
  assert.deepEqual(run({ ...cs, okxOiHist: cs.okxOiHist.map((r) => ({ ...r, usd: 1 })) }), base);
  assert.deepEqual(run({ ...cs, oiHist: cs.oiHist.map((r) => ({ ...r, oi: 5 })) }), base);
  for (const okxOiHist of [[], undefined]) assert.deepEqual(run({ ...cs, okxOiHist }), []);
  assert.deepEqual(run({ ...cs, oiHist: cs.oiHist.map(({ funding: _f, ...r }) => r) }), [], "funding unread = no trade");
});

// What the brain holds at :10: closed candles, prices so far, and the OKX rows fetched by then (some refused and refilled).
test("live = graded, hour by hour, through the brain's own entry point and an OKX outage", () => {
  let fired = 0;
  for (const seed of [7, 11]) {
    const cs = tape(seed), rec = OKX_OI_RUN_MINUTE * 60000;
    const got = new Map(cs.okxOiHist.map((r, i) => [r.t, r.t + H + rec + (i >= 700 && i < 720 ? (721 - i) * H : i % 7 === 3 ? H : i % 11 === 9 ? 5 * H : 0)]));
    const rows = cs.okxOiHist.map((r) => (got.get(r.t) > r.t + H + OKX_OI_LATE_MS ? { ...r, late: true } : r));
    const live = [], said = new Set();
    for (let now = T0 + 400 * H + 10 * 60000; now <= T0 + 1399 * H + 10 * 60000; now += H) {
      const v = registeredReadLive(AXIS, [{ ...cs, oiHist: cs.oiHist.filter((r) => r.t <= now), candleHist: cs.candleHist.filter((c) => c.t + H <= now), okxOiHist: rows.filter((r) => got.get(r.t) <= now) }], now).ETH;
      if (v.side) live.push(`${v.t}|${v.side}`);
      if (/stopped/.test(v.reason)) said.add(now);
    }
    const graded = run({ ...cs, okxOiHist: rows }).filter((e) => e.t > T0 + 400 * H && e.t <= T0 + 1399 * H).map(key);
    assert.deepEqual(live, graded, `seed ${seed}`);
    assert.ok(said.size >= 3, "a stopped OKX series is said");
    fired += graded.length;
  }
  assert.ok(fired >= 12, `${fired}`);
});

test("parity reads the same events from the stored series", async () => {
  const cs = tape(7), store = { "oi:hist:PERP_ETH_USDC": cs.oiHist, "candle:hist:PERP_ETH_USDC": cs.candleHist, [okxOiKey("ETH")]: cs.okxOiHist };
  const kv = (bad) => ({ get: async (k) => { if (k === bad) throw new Error("kv down"); return store[k] ? JSON.stringify(store[k]) : null; } });
  const cfg = { ...readPaperConfig(AXIS), symbols: ["PERP_ETH_USDC"] };
  assert.deepEqual((await parityEvents(kv(), cfg, AXIS)).map(key), run(cs).map(key));
  await assert.rejects(parityEvents(kv(okxOiKey("ETH")), cfg, AXIS), "unread is never an empty list");
});

test("graded on its own exit: its R, its random entries and its as-traded line; every other row is byte-identical", () => {
  const sets = [tape(7), { ...tape(11), coin: "SOL" }], cfg = { horizons: [4], minSamples: 1, axes: [AXIS, "sfp_oi_trap", "level_reclaim"], registered: [{ axis: AXIS, fromMs: T0 + 600 * H }] };
  let poolsOf;
  const sc = runScorecard(sets, { ...cfg, onPools: (_p, of) => { poolsOf = of; } }), row = sc.axes.find((a) => a.name === AXIS);
  assert.deepEqual(row.contract, { key: "R_CONTRACT_SNAP", ...R_CONTRACT_SNAP });
  assert.ok(sc.axes.filter((a) => a.name !== AXIS).every((a) => !("contract" in a)));
  const evs = eventsWithR(sets, oiFlushSnapEvents, null, R_CONTRACT_SNAP), rs = evs.map((e) => e.r).filter((r) => r != null);
  assert.ok(rs.length >= 10 && rs.includes(0.75) && rs.every((r) => [0.75, -1, 0].includes(r)));
  const mean = (xs) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100;
  assert.equal(row.r.samples, evs.length);
  assert.ok(Math.abs(row.r.meanR - mean(evs.map((e) => e.r ?? 0))) < 1e-9);
  assert.equal(row.random.pooled.realMeanR, row.r.meanR);
  assert.ok(row.random.pooled.randomP95R <= 0.75 && row.oos.r.samples > 0 && row.oos.r.samples < row.r.samples);
  assert.deepEqual([row.exitGraded.atrMult, row.exitGraded.rMultiple, row.exitGraded.maxHoldHours, row.exitGraded.exitContract], [1.2, 0.75, 24, "R_CONTRACT_SNAP"]);
  assert.deepEqual([row.oos.exitGraded.rMultiple, row.oos.exitGraded.maxHoldHours], [0.75, 24]);
  // its pools hold only its own outcomes; the house pools are untouched
  assert.ok([...poolsOf("R_CONTRACT_SNAP").values()].every((p) => [...p.LONG.rs, ...p.SHORT.rs].every((r) => [0.75, -1, 0].includes(r))));
  assert.deepEqual([...poolsOf("R_CONTRACT")], [...buildRandomPools(sets)]);
  const without = runScorecard(sets, { ...cfg, axes: ["sfp_oi_trap", "level_reclaim"], registered: [] });
  for (const a of without.axes) assert.deepEqual(sc.axes.find((x) => x.name === a.name), a);
  assert.deepEqual(sc.tide, without.tide, "the tide is the house contract's");
});

test("a trade still inside its 24 hours is pending; after them it is settled", () => {
  const cs = tape(7), e = run(cs).at(-1), pm = priceByHour(cs.oiHist);
  const cut = (hours) => ({ ...cs, candleHist: cs.candleHist.filter((c) => c.t <= e.t + hours * H) });
  const rAt = (hours) => eventsWithR([cut(hours)], oiFlushSnapEvents, null, R_CONTRACT_SNAP).find((x) => x.t === e.t)?.r;
  const cbh = new Map(cs.candleHist.map((c) => [c.t / H, c])), full = gradeEventR(cbh, e.t / H, e.side, pm.get(e.t / H), R_CONTRACT_SNAP);
  assert.equal(rAt(0), null);
  assert.equal(rAt(24), full);
  assert.equal(eventsWithR([cut(0)], oiFlushSnapEvents, null, R_CONTRACT).find((x) => x.t === e.t)?.r, null);
});

test("a PASS's random check replays the read's own exit", () => {
  const cs = tape(7), cfg = readPaperConfig(AXIS);
  const evs = run(cs).slice(0, 6);
  const trades = evs.map((e, i) => ({ n: i + 1, symbol: "PERP_ETH_USDC", side: e.side, exactPriceNetBps: 10 }));
  const o = { trades, candlesByCoin: { ETH: cs.candleHist }, since: T0 + 400 * H, until: T0 + 1200 * H };
  const snap = randomEntryCheck({ ...o, config: cfg }), house = randomEntryCheck(o);
  assert.equal(snap.usable, 300);
  assert.notDeepEqual(snap.means, house.means);
  const src = readFileSync(new URL("./paperJudge.mjs", import.meta.url), "utf8");
  assert.match(src, /HOUSE_SET = [^\n]*badgeConfig: \(axis\) => \(hasOwnExit\(axis\) \? readPaperConfig\(axis\) : undefined\)/);
});
