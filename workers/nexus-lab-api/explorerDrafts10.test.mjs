// Batch-10 explorer DRAFT (docs/research/batch10-relative-reversal-prereg.md, UNSIGNED): relative_reversal.
// Off the scoreboard until borst signs it. Run: node --test workers/nexus-lab-api/explorerDrafts10.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFT_GENS_10, DRAFT_READS_10, BASKET_COINS, RELATIVE_REVERSAL, basketContext, relativeReversalEvents } from "./explorerDrafts10.mjs";
import { AXES, OVERLAP_PAIRS } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { isHoldoutCoin } from "../../app/lib/recordedUniverse.mjs";

const H = 3600000;
const T0 = Date.UTC(2026, 8, 1);

// mulberry32: the same tapes every run
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// A random-walk oi:hist tape: one row an hour a few minutes past the hour (as the brain writes them).
function tape(coin, hours, seed, { shock = null } = {}) {
  const r = rng(seed);
  let p = 100;
  const pts = [];
  for (let i = 0; i < hours; i++) {
    p *= 1 + (r() - 0.5) * 0.01 + (shock && shock.at === i ? shock.move : 0);
    pts.push({ t: T0 + i * H + (2 + Math.floor(r() * 5)) * 60000, price: p, oi: 1, funding: 0.0001 });
  }
  return { coin, oiHist: pts };
}
const basketSets = (hours, seed, opts = {}) => BASKET_COINS.map((c, i) => tape(c, hours, seed + i, opts[c] || {}));

test("the draft is not graded: off the scoreboard, unregistered, not in OVERLAP_PAIRS, and nothing else imports it", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_10)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
    assert.ok(!OVERLAP_PAIRS.flat().includes(n), `${n} is in OVERLAP_PAIRS: its pairs go in with the registration`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /explorerDrafts10/, `${f} must not import the draft`);
  }
  assert.deepEqual(DRAFT_READS_10.map((r) => r.name), ["relative_reversal"]);
});

test("the basket is the 11 main-card coins: index.js's coin list without the holdout", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const m = src.match(/const COINS = (\[[^\]]+\])\.filter\(\(c\) => !isHoldoutCoin\(c\)\)/);
  assert.ok(m, "index.js's main-card coin list moved: re-point this test");
  assert.deepEqual(JSON.parse(m[1]).filter((c) => !isHoldoutCoin(c)), [...BASKET_COINS]);
  assert.equal(BASKET_COINS.length, 11);
  for (const c of BASKET_COINS) assert.ok(!HOLDOUT_COINS.includes(c));
});

test("basket median: 24h moves of the coins that have both rows, at least 8 of 11", () => {
  const sets = BASKET_COINS.map((c, i) => ({ coin: c, oiHist: [
    { t: T0, price: 100 }, { t: T0 + 24 * H, price: 100 * (1 + (i - 5) / 100) }, // moves −5% … +5%: median 0
  ] }));
  const b = basketContext(sets, { ...RELATIVE_REVERSAL });
  const row = b.basket24.get(Math.round((T0 + 24 * H) / H));
  assert.equal(row.n, 11);
  assert.ok(Math.abs(row.med) < 1e-12);
  // drop 4 coins' second row: 7 left < 8 → no median that hour
  const thin = sets.map((s, i) => (i < 4 ? { ...s, oiHist: s.oiHist.slice(0, 1) } : s));
  assert.equal(basketContext(thin, { ...RELATIVE_REVERSAL }).basket24.get(Math.round((T0 + 24 * H) / H)), undefined);
});

test("holdout coins never join the basket: passing them in changes nothing", () => {
  const main = basketSets(900, 11);
  const hold = HOLDOUT_COINS.map((c, i) => tape(c, 900, 500 + i));
  const a = basketContext(main, { ...RELATIVE_REVERSAL }), b = basketContext([...main, ...hold], { ...RELATIVE_REVERSAL });
  assert.equal(a.basket24.size, b.basket24.size);
  for (const [h, v] of a.basket24) assert.deepEqual(b.basket24.get(h), v);
  // and a holdout coin is measured against that same median (it fires on its own gap; it never moves the group)
  const evs = relativeReversalEvents(hold[0], null, a);
  assert.deepEqual(evs, relativeReversalEvents(hold[0], null, b));
});

test("no basket in the context = no events (never a fallback)", () => {
  const s = basketSets(900, 3);
  assert.deepEqual(relativeReversalEvents(s[1], null, {}), []);
  assert.deepEqual(relativeReversalEvents(s[1], null, null), []);
  assert.deepEqual(relativeReversalEvents(s[1], null, { basket24: new Map() }), []);
});

test("a coin that falls behind the group → LONG; one that runs ahead → SHORT", () => {
  const sets = BASKET_COINS.map((c, i) => {
    const s = tape(c, 900, 100 + i);
    if (c === "ETH") { for (const p of s.oiHist) if (p.t >= T0 + 700 * H) p.price *= 0.88; }
    if (c === "SOL") { for (const p of s.oiHist) if (p.t >= T0 + 800 * H) p.price *= 1.12; }
    return s;
  });
  const ctx = basketContext(sets);
  const at = (coin) => relativeReversalEvents(sets.find((s) => s.coin === coin), null, ctx);
  const eth = at("ETH").filter((e) => e.t >= T0 + 700 * H && e.t < T0 + 702 * H);
  assert.equal(eth.length, 1); assert.equal(eth[0].side, "LONG");
  const sol = at("SOL").filter((e) => e.t >= T0 + 800 * H && e.t < T0 + 802 * H);
  assert.equal(sol.length, 1); assert.equal(sol[0].side, "SHORT");
});

test("a move the whole group makes fires nothing: 11 coins on one path through a 30% crash and a 25% rally", () => {
  const path = tape("X", 1000, 9).oiHist.map((p, i) => ({ ...p, price: p.price * (i >= 600 ? 0.7 : 1) * (i >= 800 ? 1.25 : 1) }));
  const sets = BASKET_COINS.map((c) => ({ coin: c, oiHist: path.map((p) => ({ ...p })) }));
  const ctx = basketContext(sets);
  for (const cs of sets) assert.deepEqual(relativeReversalEvents(cs, null, ctx), [], cs.coin);
});

test("cooldown 24h per coin, and nothing before 360 hours of the coin's own history", () => {
  const sets = basketSets(1600, 40);
  const ctx = basketContext(sets);
  for (const cs of sets) {
    const evs = relativeReversalEvents(cs, null, ctx);
    for (let i = 1; i < evs.length; i++) assert.ok(evs[i].t - evs[i - 1].t >= 23 * H, `${cs.coin} cooldown`);
    // first rankable hour: 24h for the move + 360 gaps before it
    for (const e of evs) assert.ok(e.t >= T0 + (24 + 360) * H, `${cs.coin} fired before its history`);
  }
});

test("no lookahead: the events on a tape cut at hour T are the full tape's events before T (seeded tapes)", () => {
  for (const seed of [1, 7, 23]) {
    const full = basketSets(1500, seed);
    const fullCtx = basketContext(full);
    for (const cut of [900, 1200]) {
      const end = T0 + cut * H;
      const part = full.map((s) => ({ coin: s.coin, oiHist: s.oiHist.filter((p) => p.t < end) }));
      const partCtx = basketContext(part);
      for (let i = 0; i < full.length; i++) {
        const a = relativeReversalEvents(full[i], null, fullCtx).filter((e) => e.t < end);
        const b = relativeReversalEvents(part[i], null, partCtx);
        assert.deepEqual(b, a, `${full[i].coin} seed ${seed} cut ${cut}`);
      }
    }
  }
});

test("stamped at the later of the coin's row and the basket's latest row (nothing read before it existed)", () => {
  const sets = basketSets(1200, 5);
  const ctx = basketContext(sets);
  let n = 0;
  for (const cs of sets) {
    const rows = new Map(); for (const p of cs.oiHist) { const h = Math.round(p.t / H); if (!rows.has(h)) rows.set(h, p.t); }
    for (const e of relativeReversalEvents(cs, null, ctx)) {
      const ok = [-1, 0, 1].some((d) => { const h = Math.round(e.t / H) + d, b = ctx.basket24.get(h), a = rows.get(h), z = rows.get(h - 24);
        return b && a && z && e.t === Math.max(a, z, b.t) && e.t >= b.t && e.t >= a; });
      assert.ok(ok, `${cs.coin} @ ${e.t}`); n++;
    }
  }
  assert.ok(n > 10);
});

test("the page states the rule's numbers, the beta caveat, the two overlap pairs, and is unsigned", () => {
  const page = readFileSync(new URL("../../docs/research/batch10-relative-reversal-prereg.md", import.meta.url), "utf8");
  const p = RELATIVE_REVERSAL;
  assert.match(page, new RegExp(`\\*\\*${p.lo * 100}rd percentile\\*\\*`));
  assert.match(page, new RegExp(`\\*\\*${p.hi * 100}th percentile\\*\\*`));
  assert.match(page, /\*\*30 days\*\* \(720 hours, \*\*at least 360\*\*\)/);
  assert.equal(p.lookbackH, 720); assert.equal(p.minHistory, 360); assert.equal(p.retH, 24); assert.equal(p.cooldownH, 24);
  assert.match(page, new RegExp(`\\*\\*at least ${p.minBasket} of\\s+the 11\\*\\*`));
  assert.match(page, /\*\*Cooldown 24h\*\* per coin/);
  assert.match(page, new RegExp(BASKET_COINS.join(" ")));
  assert.match(page, /## The outright contract \(the beta caveat\)/);
  assert.match(page, /`relative_reversal × oi_div_reversal` and\s+`relative_reversal × oi_div_reversal_4h`/);
  assert.match(page, /## Sign-off\n\n\(Unsigned\.\)/);
  assert.match(page, /\*\*DRAFT · UNSIGNED · 2026-12-18\.\*\*/);
});
