// Wave 1 registration (signed by borst 2026-12-08 in session, about 14:42 MST): disbelief_squeeze_long,
// counting from 2026-12-09T00:00Z. The page is pinned above Results; the rule is the two-condition version ONLY:
// a 24h-high breakout while funding sits at or below the coin's own 30-day median. LONG only, 24h cooldown.
// The four-condition version (breakout + OI +3% + low funding + rising spot CVD) was power-checked and rejected
// as too sparse (~9 events in 60 days on main), so the OI and spot-CVD conditions are NOT part of this rule.
// Run: node --test workers/nexus-lab-api/wave1Reads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { disbeliefSqueezeLongEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, OVERLAP_PAIRS, GRADED_EXIT_AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";

const AXIS = "disbelief_squeeze_long";
const DOC = "docs/research/wave1-disbelief-squeeze-long-prereg.md";
const PAGE = Object.freeze({ sha256: "339eed2f4485360859bacb1ff347e999a59a4281d7a620dca282ed43f76d54e9", events: 69, fp: "1c686557798b974ac1e098a3e0783aa419f7c1d8e9215293672038ed20a9b18d" });

test("wave 1: registered from 2026-12-09, LONG only, graded, house run pending, a fingerprint, partial overlap, page pinned", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === AXIS);
  assert.ok(reg, `${AXIS} is registered`);
  assert.equal(reg.registeredAt, "2026-12-09T00:00:00Z");
  assert.equal(reg.doc, DOC);
  assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "LONG");
  assert.ok(AXES.some((a) => a.name === AXIS) && AXIS in EXPLORER_GENS && GRADED_EXIT_AXES.includes(AXIS), `${AXIS} is on the scoreboard`);
  assert.equal(HOUSE_PAPER_IDS[AXIS], undefined, `${AXIS} has no house run yet`);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], "house run pending: its own PR after its own signed judgment page (borst 2026-12-08)", `${AXIS} is skipped until its own judgment-page PR`);
  assert.equal(READ_FINGERPRINTS[AXIS]?.at, "2026-12-08");
  assert.deepEqual({ events: READ_FINGERPRINTS[AXIS]?.events, sha256: READ_FINGERPRINTS[AXIS]?.sha256 }, { events: PAGE.events, sha256: PAGE.fp });
  assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "oi_trend_confirm" && p[1] === AXIS), `oi_trend_confirm × ${AXIS} is one bet`);
  assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "oi_coil_break" && p[1] === AXIS), `oi_coil_break × ${AXIS} is one bet`);
  assert.ok(!OVERLAP_PAIRS.some((p) => p.includes(AXIS) && p.includes("session_momentum")), `${AXIS} is never one bet with session_momentum (its 56% overlap is that read's base rate)`);
  const page = readFileSync(new URL(`../../${DOC}`, import.meta.url), "utf8");
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), PAGE.sha256, `${DOC} changed above Results`);
  assert.match(above, /Signed by borst in session on 2026-12-08/);
  assert.match(above, /Out-of-sample events start at 2026-12-09T00:00:00Z/);
});

// A seeded tape with every series the reads use: 60 days of hourly rows, trending then turning, with funding, OI,
// basis, spot CVD and smart-money counts that move.
function tape(coin, seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const H = 3600000, t0 = Date.UTC(2026, 8, 1), n = 60 * 24;
  const candleHist = [], oiHist = [], basisHist = [], spotCvdHist = [], smHist = [];
  let px = 100, oi = 1000, basis = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * H, drift = i < n / 2 ? 0.0006 : -0.0006;
    const o = px; px = px * (1 + drift + (rnd() - 0.5) * 0.02);
    candleHist.push({ t, o, h: Math.max(o, px) * (1 + rnd() * 0.004), l: Math.min(o, px) * (1 - rnd() * 0.004), c: px, v: 100 + rnd() * 200 });
    oi = oi * (1 + (rnd() - 0.48) * 0.02);
    oiHist.push({ t: t + 60000, price: px, oi, funding: (rnd() - 0.5) * 0.0004 });
    basis = Math.max(-1, Math.min(1, basis + (rnd() - 0.5) * 0.06));
    basisHist.push({ t: t + 120000, basisPct: Math.round(basis * 1000) / 1000 });
    spotCvdHist.push({ t: t + 180000, buy: rnd() * 100, sell: rnd() * 100 });
    if (i % 2 === 0) smHist.push({ t: t + 240000, long: Math.floor(rnd() * 6), short: Math.floor(rnd() * 6) });
  }
  return { coin, candleHist, oiHist, basisHist, spotCvdHist, smHist, cvdHist: [], liqHist: [] };
}
const eth = tape("ETH", 11);

// The rule, recomputed independently in the test from the raw tape (plain hour maps, no repo helpers): at an oi:hist
// row with a row exactly 24h earlier, the close above the highest high of the prior 24 candles (all present) and
// funding at or below its own prior-30-day median (mid-rank, at least 360 samples). LONG only, 24h cooldown.
function ruleAlone(cs) {
  const om = new Map(), cbh = new Map();
  for (const r of cs.oiHist) if (Number.isFinite(r.price) && r.price > 0) om.set(hourBucket(r.t), r);
  for (const c of cs.candleHist) if ([c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0) cbh.set(hourBucket(c.t), c);
  const hours = [...om.keys()].sort((a, b) => a - b);
  const fdByHour = new Map();
  for (const h of hours) { const f = Number(om.get(h).funding); if (Number.isFinite(f)) fdByHour.set(h, f); }
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < 24) continue;
    if (!om.get(h) || !om.get(h - 24)) continue;
    const c = cbh.get(h);
    if (!c) continue;
    let hi = -Infinity, ok = true;
    for (let k = h - 24; k < h; k++) { const cc = cbh.get(k); if (!cc) { ok = false; break; } if (cc.h > hi) hi = cc.h; }
    if (!ok || !(c.c > hi)) continue;
    const window = hours.filter((x) => x >= h - 720 && x < h && fdByHour.has(x)).map((x) => fdByHour.get(x));
    if (window.length < 360) continue;
    const f = Number(om.get(h).funding);
    const below = window.filter((v) => v < f).length, equal = window.filter((v) => v === f).length;
    if (!((below + equal / 2) / window.length <= 0.5)) continue;
    // Stamp at the deciding candle's close, like the generator (Option 1, borst 2026-12-08).
    ev.push({ t: Number(c.t) + 3600000, side: "LONG" });
    last = h;
  }
  return ev;
}

test("the read is exactly the rule on a seeded tape: breakout + funding at or below its own median, LONG only, cooldown binds", () => {
  const got = disbeliefSqueezeLongEvents(eth, null, null);
  assert.ok(got.length > 0, "the rule fires on the seeded tape (it is not a dead rule)");
  assert.deepEqual(got, ruleAlone(eth), "every event is a breakout at funding <= p50, and no such hour is missed");
  assert.ok(got.every((e) => e.side === "LONG" && Number.isFinite(e.t)), "LONG only, {t, side}");
  for (let i = 1; i < got.length; i++) assert.ok(hourBucket(got[i].t) - hourBucket(got[i - 1].t) >= 24, "cooldown binds between events");
  assert.deepEqual(EXPLORER_GENS[AXIS](eth, null, null), got, "the scoreboard runs the exported rule");
  assert.equal(EXPLORER_GENS[AXIS].source, disbeliefSqueezeLongEvents, "the shared body names its rule");
  // The rule needs no OI rise and no spot CVD: it fires on this tape even where OI fell over the 24h.
  const om = new Map(eth.oiHist.map((r) => [hourBucket(r.t), r]));
  assert.ok(got.some((e) => { const h = hourBucket(e.t); return Number(om.get(h).oi) < Number(om.get(h - 24).oi); }),
    "fires without an OI rise (the OI condition is not part of this rule)");
});

test("the read does not fire when funding is high, or when a candle in the breakout window is missing", () => {
  // Funding rising steadily: its rank against its own prior 30 days is ~1.0 at every hour, so the disbelief
  // condition never holds even though the candles still break out.
  const rising = { ...eth, oiHist: eth.oiHist.map((r, i) => ({ ...r, funding: i * 0.00001 })) };
  assert.ok(disbeliefSqueezeLongEvents(eth, null, null).length > 0, "the base tape fires");
  assert.deepEqual(disbeliefSqueezeLongEvents(rising, null, null), [], "rising funding: no fire");
  // One candle missing in the middle: no event in the 24h after the gap, even though the full tape fires there.
  const full = disbeliefSqueezeLongEvents(eth, null, null);
  const k = hourBucket(eth.candleHist[700].t);
  assert.ok(full.some((e) => { const h = hourBucket(e.t); return h > k && h <= k + 24; }), "the full tape fires in the 24h after the gap");
  const gapped = { ...eth, candleHist: eth.candleHist.filter((c) => hourBucket(c.t) !== k) };
  assert.deepEqual(disbeliefSqueezeLongEvents(gapped, null, null).filter((e) => { const h = hourBucket(e.t); return h > k && h <= k + 24; }), [],
    "a missing candle in the breakout window: no fire");
});

test("the read decides each event on data up to its own time (no lookahead)", () => {
  const full = disbeliefSqueezeLongEvents(eth, null, null);
  assert.ok(full.length > 0, "the tape must make it fire");
  const cut = eth.candleHist[Math.floor(eth.candleHist.length * 2 / 3)].t;
  const trim = (rows) => rows.filter((r) => r.t <= cut + 3600000);
  const part = disbeliefSqueezeLongEvents(
    { ...eth, candleHist: trim(eth.candleHist), oiHist: trim(eth.oiHist), basisHist: trim(eth.basisHist), spotCvdHist: trim(eth.spotCvdHist), smHist: trim(eth.smHist) },
    null, null);
  const before = (list) => JSON.stringify(list.filter((e) => e.t <= cut));
  assert.equal(before(part), before(full), "decides on data up to its own time");
});

test("an unread series means no fire", () => {
  assert.deepEqual(disbeliefSqueezeLongEvents({ ...eth, oiHist: [] }, null, null), [], "no oi rows");
  assert.deepEqual(disbeliefSqueezeLongEvents({ ...eth, candleHist: [] }, null, null), [], "no candles");
  assert.deepEqual(disbeliefSqueezeLongEvents({ coin: "ETH", oiHist: [], candleHist: [] }, null, null), [], "neither series");
});
