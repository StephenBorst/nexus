// relative_reversal (batch 10), REGISTERED 2026-12-18 (docs/research/batch10-relative-reversal-prereg.md, signed by borst in
// session: "Signed as written"). The rule's own tests (moved from the draft's), then the wiring: the scoreboard's main card
// and holdout line, the brain walked hour by hour against the scoreboard on the same 11-coin median (late rows included),
// parity, and the signed page. Synthetic tapes only; no network. Run: node --test workers/nexus-lab-api/relativeReversal.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { BASKET_COINS, BASKET_READS, RELATIVE_REVERSAL, OI_ROW_FINAL_MS, basketContext, relativeReversalEvents } from "./relativeReversal.mjs";
import { AXES, OVERLAP_PAIRS, buildReadEvents, runHoldoutScorecard, _setBuildCaches } from "./axisbt.mjs";
import { EXPLORER_GENS } from "./explorerReads.mjs";
import { registeredReadLive, coinsFor, READ_LIVE, BRAIN_READS } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOLDOUT_COINS, isHoldoutCoin } from "../../app/lib/recordedUniverse.mjs";
import { HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { oiSnapshotDue } from "../nexus-agent-brain/logic.mjs";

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

// ── Registration ────────────────────────────────────────────────────────────────────────────────────────────────────
test("registered: on the scoreboard with this very body, counted from 2026-12-19, holdout line included, house run pending", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === "relative_reversal");
  assert.deepEqual({ ...reg }, { axis: "relative_reversal", side: "BOTH", registeredAt: "2026-12-19T00:00:00Z", doc: "docs/research/batch10-relative-reversal-prereg.md", holdout: true, gradedExit: true, paperWallet: null, status: "running", live: false });
  assert.equal(AXES.find((a) => a.name === "relative_reversal")?.gen, relativeReversalEvents);
  assert.equal(EXPLORER_GENS.relative_reversal, relativeReversalEvents);
  assert.ok(BRAIN_READS.includes("relative_reversal"), "the brain can run it on paper (REGISTERED_READ)");
  assert.deepEqual([...BASKET_READS], ["relative_reversal"]);
  assert.equal(HOUSE_PAPER_SKIP.relative_reversal, undefined, "its house run is wired since its judgment page was signed (borst 2026-12-18)");
});

test("overlap: exactly the two pairs the page signed (oi_div_reversal, oi_div_reversal_4h); btc_lead_lag and session_momentum left unpaired", () => {
  const mine = OVERLAP_PAIRS.filter((p) => p.includes("relative_reversal")).map((p) => p.find((x) => x !== "relative_reversal")).sort();
  assert.deepEqual(mine, ["oi_div_reversal", "oi_div_reversal_4h"]);
});

// ── The scoreboard: one basket, main card + holdout line ─────────────────────────────────────────────────────────────
const MAIN = [...basketSets(1000, 300), tape("SUI", 1000, 330)]; // index.js's main card: the 11 + SUI (holdout, oos-excluded)
const HOLD = ["ZEC", "INJ"].map((c, i) => tape(c, 1000, 400 + i));
const byCoin = (evs) => { const m = {}; for (const e of evs) (m[e.coin] ||= []).push({ t: e.t, side: e.side }); return m; };
const direct = (sets, basketFrom) => {
  const ctx = basketContext(basketFrom);
  const m = {};
  for (const cs of sets) { const ev = relativeReversalEvents(cs, null, ctx); if (ev.length) m[cs.coin] = ev; }
  return m;
};

test("main card: the scoreboard's events = the rule on each coin against the main card's 11-coin median (SUI measured, never in it)", () => {
  for (const on of [true, false]) {
    _setBuildCaches(on);
    try {
      const got = byCoin(buildReadEvents(MAIN, relativeReversalEvents));
      assert.deepEqual(got, direct(MAIN, MAIN.filter((c) => BASKET_COINS.includes(c.coin))), `caches ${on}`);
      assert.ok(Object.keys(got).length >= 8 && got.SUI?.length > 0);
    } finally { _setBuildCaches(true); }
  }
});

test("holdout line: each holdout coin against the MAIN card's median (context only); without it, nothing fires", () => {
  const got = byCoin(buildReadEvents(HOLD, relativeReversalEvents, MAIN.filter((c) => BASKET_COINS.includes(c.coin))));
  assert.deepEqual(got, direct(HOLD, MAIN));
  assert.ok(got.ZEC?.length > 0 && got.INJ?.length > 0);
  assert.deepEqual(buildReadEvents(HOLD, relativeReversalEvents, MAIN.filter((c) => c.coin === "BTC")), [], "BTC alone is no basket: never a fallback");
  const sc = runHoldoutScorecard(HOLD, { horizons: [4], minSamples: 1, axes: ["relative_reversal"], ctxSets: MAIN.filter((c) => BASKET_COINS.includes(c.coin)) });
  assert.deepEqual(sc.coins, ["ZEC", "INJ"], "the context coins are not graded");
  assert.ok(sc.axes.find((a) => a.name === "relative_reversal").horizons[0].samples > 0);
});

test("only a basket read gets the basket: every other read's context is BTC's, as before", () => {
  let seen = null;
  const spy = (cs, _pmap, ctx) => { seen = ctx; return []; };
  buildReadEvents(MAIN, spy);
  assert.ok(seen && !("basket24" in seen));
  const src = readFileSync(new URL("./explorerReads.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /basket24/, "no other registered body reads the basket");
});

// ── The brain: hour by hour on what it has stored, the same median ──────────────────────────────────────────────────
// Rows land late on purpose: every coin's row anywhere in the hour's first 29 minutes, and HYPE's always at :28, so for
// most of each hour the brain holds 10 of the 11 rows for the newest hour.
function lateTape(coin, hours, seed, fixedMin = null) {
  const r = rng(seed);
  let p = 100;
  const pts = [];
  for (let i = 0; i < hours; i++) {
    p *= 1 + (r() - 0.5) * 0.012;
    const m = fixedMin ?? Math.floor(r() * 29);
    pts.push({ t: T0 + i * H + m * 60000 + 7000, price: p, oi: 1, funding: 0.0001 });
  }
  return { coin, oiHist: pts };
}
const LIVE_MAIN = BASKET_COINS.map((c, i) => lateTape(c, 1000, 700 + i, c === "HYPE" ? 28 : null));
const LIVE_HOLD = ["ZEC", "INJ"].map((c, i) => lateTape(c, 1000, 800 + i));
const LIVE_ALL = [...LIVE_MAIN, ...LIVE_HOLD];
const expectedAt = (events, now) => {
  const fresh = (events || []).filter((e) => e.t <= now && now - e.t < READ_LIVE.maxAgeMs);
  if (!fresh.length) return null;
  const e = fresh.reduce((a, b) => (b.t >= a.t ? b : a));
  return { side: e.side, t: e.t };
};
const verdict = (v) => (v && v.side ? { side: v.side, t: v.t } : null);

test("parity, hour by hour: the brain fires exactly the scoreboard's events (main + holdout), late rows and all", () => {
  const ref = { ...byCoin(buildReadEvents(LIVE_MAIN, relativeReversalEvents)), ...byCoin(buildReadEvents(LIVE_HOLD, relativeReversalEvents, LIVE_MAIN)) };
  const all = Object.values(ref).flat();
  assert.ok(all.length > 20, "the tape must make it fire");
  const ticks = new Set();
  for (const e of all) { ticks.add(e.t + 60000); ticks.add(e.t - 60000); }
  for (let h = 700; h < 1000; h += 7) for (const m of [3, 15, 27, 29, 31, 45]) ticks.add(T0 + h * H + m * 60000);
  let fired = 0;
  for (const now of [...ticks].sort((a, b) => a - b)) {
    const live = registeredReadLive("relative_reversal", LIVE_ALL, now);
    for (const cs of LIVE_ALL) {
      const want = expectedAt(ref[cs.coin], now);
      assert.deepEqual(verdict(live[cs.coin]), want, `${cs.coin} at +${((now - T0) / H).toFixed(2)}h`);
      if (want) { fired++; assert.ok(live[cs.coin].reason.startsWith("relative_reversal · ")); }
    }
  }
  assert.ok(fired > 20, "some ticks fired");
});

test("the wait matters: on a median of the rows in so far, the brain would fire events the scoreboard never grades", () => {
  // the same walk, without `asOf`: some tick disagrees with the scoreboard (why the brain waits for a final hour)
  const ref = byCoin(buildReadEvents(LIVE_MAIN, relativeReversalEvents));
  let apart = 0;
  for (let h = 400; h < 1000; h++) {
    const now = T0 + h * H + 15 * 60000;
    const seen = LIVE_MAIN.map((cs) => ({ coin: cs.coin, oiHist: cs.oiHist.filter((p) => p.t <= now) }));
    const ctx = basketContext(seen, RELATIVE_REVERSAL);
    for (const cs of seen) {
      const ev = relativeReversalEvents(cs, null, ctx).filter((e) => e.t <= now && now - e.t < READ_LIVE.maxAgeMs);
      const naive = ev.length ? { side: ev[ev.length - 1].side, t: ev[ev.length - 1].t } : null;
      if (JSON.stringify(naive) !== JSON.stringify(expectedAt(ref[cs.coin], now))) apart++;
    }
  }
  assert.ok(apart > 0, "this tape must show the late-row disagreement the guard prevents");
});

test("asOf only withholds an hour until it is final: it never changes a median", () => {
  const full = basketContext(LIVE_MAIN);
  for (const h of [500, 640, 777, 900]) {
    for (const m of [1, 10, 20, 28, 30, 59]) {
      const now = T0 + h * H + m * 60000;
      const seen = LIVE_MAIN.map((cs) => ({ coin: cs.coin, oiHist: cs.oiHist.filter((p) => p.t <= now) }));
      const b = basketContext(seen, RELATIVE_REVERSAL, { asOf: now }).basket24;
      for (const [hh, v] of b) assert.deepEqual(v, full.basket24.get(hh), `hour ${hh} at +${h}h${m}m`);
      if (m >= 30) assert.deepEqual(b.get(h), full.basket24.get(h), "final at :30");
      if (m < 28) assert.equal(b.get(h), undefined, "HYPE's row isn't in yet: the hour waits");
    }
  }
  // the hour is final when its rows can no longer be written: the brain records one oi:hist row per hour, minute < 30
  assert.equal(OI_ROW_FINAL_MS, 30 * 60000);
  const prev = [{ t: T0 + 9 * H + 5 * 60000 }];
  assert.equal(oiSnapshotDue(prev, T0 + 10 * H + 29 * 60000 + 59000), true);
  assert.equal(oiSnapshotDue(prev, T0 + 10 * H + 30 * 60000), false);
});

test("all 11 or none: a basket coin missing sits the read out on every coin, said", () => {
  const now = T0 + 900 * H + 40 * 60000;
  const live = registeredReadLive("relative_reversal", LIVE_ALL.filter((c) => c.coin !== "WLD"), now);
  for (const v of Object.values(live)) assert.deepEqual(v, { side: null, t: null, reason: "11-coin basket not loaded (WLD missing)" });
  assert.deepEqual(coinsFor(["session_fade"], ["ETH", "ZEC"]), ["ETH", "ZEC", "BTC"]);
  assert.deepEqual(coinsFor(["session_fade", "relative_reversal"], ["ZEC"]).sort(), [...BASKET_COINS, "ZEC"].sort());
  const brain = readFileSync(new URL("../nexus-agent-brain/index.js", import.meta.url), "utf8");
  assert.match(brain, /const coins = coinsFor\(readsInUse, \[\.\.\.symbolSet\]\.map\(bareOf\)\);/);
  assert.match(brain, /const basketUnread = BASKET_COINS\.filter\(\(c\) => unreadCoins\.has\(c\)\);/);
  assert.match(brain, /GROUP_READS\.includes\(read\) && basketUnread\.length\s+\? \{ side: null, t: null, reason: `11-coin basket history read failed/);
});

// ── Parity events (GET /agent/:a/parity and the 30-trade judge) ──────────────────────────────────────────────────────
const kvOf = (sets, fail = null) => {
  const m = new Map();
  for (const cs of sets) m.set(`oi:hist:PERP_${cs.coin}_USDC`, JSON.stringify(cs.oiHist));
  return { get: async (k) => { if (fail && k.includes(fail)) throw new Error("kv down"); return m.get(k) ?? null; } };
};

test("parity reads the same 11-coin median as the scoreboard, for the config's coins only; an unread basket coin = unread", async () => {
  const cfg = { mode: "PAPER", signalMode: "REGISTERED_READ", read: "relative_reversal", symbols: ["PERP_ETH_USDC", "PERP_ZEC_USDC"] };
  const ev = await parityEvents(kvOf([...MAIN, ...HOLD]), cfg, "relative_reversal");
  const want = [
    ...direct(MAIN.filter((c) => c.coin === "ETH"), MAIN).ETH.map((e) => ({ coin: "ETH", ...e })),
    ...direct(HOLD.filter((c) => c.coin === "ZEC"), MAIN).ZEC.map((e) => ({ coin: "ZEC", ...e })),
  ];
  assert.deepEqual(ev, want);
  await assert.rejects(parityEvents(kvOf([...MAIN, ...HOLD], "PERP_LINK_"), cfg, "relative_reversal"), "a basket coin unread = parity unread, never a DRIFT");
});

// ── The signed page ─────────────────────────────────────────────────────────────────────────────────────────────────
// Signed by borst in session 2026-12-18 ("Signed as written"): the page is pinned above Results from here on.
const SIGNED_PREREG = "14427dc4433c033decebe23f572d4c3e1cdb93ebf4288abe5dbf4d295d32aeb6";

test("signed: the page is pinned above Results, states the rule's numbers, and records the signature + counted start", () => {
  const page = readFileSync(new URL("../../docs/research/batch10-relative-reversal-prereg.md", import.meta.url), "utf8");
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), SIGNED_PREREG, "batch10-relative-reversal-prereg.md changed above Results");
  assert.ok(page.includes("## Results\n\n(Append below. Never edit above this line.)"));
  assert.match(above, /\*\*SIGNED\.\*\* Signed by borst in session on 2026-12-18/);
  assert.match(above, /Out-of-sample events start at 2026-12-19T00:00:00Z/);
  assert.doesNotMatch(above, /UNSIGNED/);
  const p = RELATIVE_REVERSAL;
  assert.match(above, new RegExp(`\\*\\*${p.lo * 100}rd percentile\\*\\*`));
  assert.match(above, new RegExp(`\\*\\*${p.hi * 100}th percentile\\*\\*`));
  assert.match(above, /\*\*30 days\*\* \(720 hours, \*\*at least 360\*\*\)/);
  assert.equal(p.lookbackH, 720); assert.equal(p.minHistory, 360); assert.equal(p.retH, 24); assert.equal(p.cooldownH, 24);
  assert.match(above, new RegExp(`\\*\\*at least ${p.minBasket} of\\s+the 11\\*\\*`));
  assert.match(above, /\*\*Cooldown 24h\*\* per coin/);
  assert.match(above, new RegExp(BASKET_COINS.join(" ")));
  assert.match(above, /## The outright contract \(the beta caveat\)/);
  const results = page.slice(page.indexOf("## Results"));
  assert.match(results, /Fingerprint: 90 events, sha256\s+`5c976ff2089e7ea487ce19f279a0992c1400ff0a04489bea9c886255fa2959fb`/);
  assert.equal(REGISTERED_READS.find((r) => r.axis === "relative_reversal")?.registeredAt, "2026-12-19T00:00:00Z");
});
