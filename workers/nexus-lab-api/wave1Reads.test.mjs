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
import { disbeliefSqueezeLongEvents, liquidationFlushAbsorbEvents, sfpOiTrapEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, OVERLAP_PAIRS, GRADED_EXIT_AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { hourBucket, liqFlushEventsFromHist } from "../../app/lib/basisStack.mjs";

const AXIS = "disbelief_squeeze_long";
const DOC = "docs/research/wave1-disbelief-squeeze-long-prereg.md";
const PAGE = Object.freeze({ sha256: "339eed2f4485360859bacb1ff347e999a59a4281d7a620dca282ed43f76d54e9", events: 69, fp: "1c686557798b974ac1e098a3e0783aa419f7c1d8e9215293672038ed20a9b18d" });

test("wave 1: registered from 2026-12-09, LONG only, graded, house run wired, a fingerprint, partial overlap, page pinned", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === AXIS);
  assert.ok(reg, `${AXIS} is registered`);
  assert.equal(reg.registeredAt, "2026-12-09T00:00:00Z");
  assert.equal(reg.doc, DOC);
  assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "LONG");
  assert.ok(AXES.some((a) => a.name === AXIS) && AXIS in EXPLORER_GENS && GRADED_EXIT_AXES.includes(AXIS), `${AXIS} is on the scoreboard`);
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x0f03465533e1d0d492aa00306fb754508c86f333", `${AXIS} has its house run`);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], undefined, `${AXIS} is wired by its signed judgment page's PR`);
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

// ── liquidation_flush_absorb ──────────────────────────────────────────────────
// Wave 1 registration (signed by borst 2026-12-08 in session, about 18:00 MST, main-card-only): a liquidation flush
// that gets absorbed — spot CVD on the flush side, funding reset to its 30-day middle, a 0.5× 4h ATR move.
// Counting from 2026-12-09T00:00Z. Two-sided, 24h cooldown. No holdout line: no holdout coin has a liq:hist series.
const LFA = "liquidation_flush_absorb";
const LFA_DOC = "docs/research/wave1-liquidation-flush-absorb-prereg.md";
const LFA_PAGE = Object.freeze({ sha256: "68c9c674eb2d4b932b0f5a7778cea81b2919dde11eca42dc246176425b736dd0", events: 8, fp: "48f45eea4158c916945a998d8685fa42af4eeafa7556b0f4c9a3e4f48eeac452" });

test("wave 1: liquidation_flush_absorb registered from 2026-12-09, two-sided, graded, house run wired, a fingerprint, partial overlap, page pinned, no holdout line", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === LFA);
  assert.ok(reg, `${LFA} is registered`);
  assert.equal(reg.registeredAt, "2026-12-09T00:00:00Z");
  assert.equal(reg.doc, LFA_DOC);
  assert.ok(!reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "BOTH");
  assert.ok(AXES.some((a) => a.name === LFA) && LFA in EXPLORER_GENS && GRADED_EXIT_AXES.includes(LFA), `${LFA} is on the scoreboard`);
  assert.equal(HOUSE_PAPER_IDS[LFA], "0xd4c02135875fa7db1ee46edf0b7ce3b53ec0b9e2", `${LFA} has its house run`);
  assert.equal(READ_FINGERPRINTS[LFA]?.at, "2026-12-08");
  assert.deepEqual({ events: READ_FINGERPRINTS[LFA]?.events, sha256: READ_FINGERPRINTS[LFA]?.sha256 }, { events: LFA_PAGE.events, sha256: LFA_PAGE.fp });
  assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "basis_x_liqflush" && p[1] === LFA), `basis_x_liqflush × ${LFA} is one bet`);
  assert.ok(!OVERLAP_PAIRS.some((p) => p.includes(LFA) && p.includes("session_momentum")), `${LFA} is never one bet with session_momentum (its 50% overlap is that read's base rate)`);
  const page = readFileSync(new URL(`../../${LFA_DOC}`, import.meta.url), "utf8");
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), LFA_PAGE.sha256, `${LFA_DOC} changed above Results`);
  assert.match(above, /Signed by borst in session on 2026-12-08/);
  assert.match(above, /Out-of-sample events start at 2026-12-09T00:00:00Z/);
  assert.match(above, /Main-card-only/);
});

// A seeded tape with every series the LFA rule reads, on production row-time conventions: oi rows at :01,
// spot CVD rows at :03, candles on the hour, liq rows at :17 (the hourly cron's minute). Bursts every ~10h on
// a random side at 3–6× the quiet baseline, so the flush detector fires and the confirmations can pass.
function lfaTape(coin, seed) {
  const base = tape(coin, seed);
  const cbh = new Map();
  for (const c of base.candleHist) if ([c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0) cbh.set(hourBucket(c.t), c);
  let z = (seed * 40503) >>> 0;
  const zrnd = () => { z = (z * 1664525 + 1013904223) >>> 0; return z / 2 ** 32; };
  const liqHist = [];
  const n = base.candleHist.length;
  let burst = 0;
  for (let i = 0; i < n; i++) {
    let longMag = 0.7 + zrnd() * 0.6, shortMag = 0.7 + zrnd() * 0.6;
    const h = hourBucket(base.candleHist[i].t);
    // Bursts land where a flush would really land: the flush hour's candle already moved ≥ 0.5× ATR, so the
    // violence gate can pass and the tape exercises the rule instead of starving it (real flushes coincide
    // with big moves; random hours almost never move half an ATR). Bursts alternate sides, so the tape
    // exercises both: a LONG after a DOWN flush, a SHORT after an UP flush.
    if (i >= 400) {
      const c1 = cbh.get(h - 1), c2 = cbh.get(h - 2), atr = atrFrac(cbh, h - 1);
      if (c1 && c2 && atr > 0 && Math.abs(c1.c - c2.c) / c1.c >= 0.5 * atr) {
        if (burst++ % 2 === 0) longMag = 3 + zrnd() * 3; else shortMag = 3 + zrnd() * 3;
      }
    }
    liqHist.push({ t: base.candleHist[i].t + 17 * 60000, longMag: Math.round(longMag * 100) / 100, shortMag: Math.round(shortMag * 100) / 100 });
  }
  return { ...base, liqHist };
}
const lfa = lfaTape("ETH", 11);

// The rule, recomputed independently in the test from the raw tape (plain hour maps, no repo helpers): at a liq:hist
// row (time t) whose magnitude on a side is ≥ 2.5× the trailing median of that side over all prior rows, with funding
// at the oi row at h = hourBucket(t) in the middle 60% of its own prior 30 days (≥ 360 samples), spot CVD imbalance
// over h−3 … h on the flush side (≥ 3 of 4 hours), and the flush hour's candle (h−1) close-to-close move ≥ 0.5×
// H4 ATR-14 as a fraction of price. Two-sided, 24h cooldown. Stamped at the liq row time t.
function lfaRuleAlone(cs) {
  const liq = [...(cs.liqHist || [])].filter((p) => p && Number.isFinite(p.longMag) && Number.isFinite(p.shortMag)).sort((a, b) => a.t - b.t);
  const om = new Map(), cbh = new Map(), spot = new Map();
  for (const r of cs.oiHist) if (Number.isFinite(r.price) && r.price > 0) om.set(hourBucket(r.t), r);
  for (const c of cs.candleHist) if ([c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0) cbh.set(hourBucket(c.t), c);
  for (const r of cs.spotCvdHist) if (Number.isFinite(Number(r.buy)) && Number.isFinite(Number(r.sell))) spot.set(hourBucket(r.t), r);
  const med = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; };
  const ev = [];
  let last = -Infinity;
  for (let i = 12; i < liq.length; i++) {
    const row = liq[i], h = hourBucket(row.t);
    if (h - last < 24) continue;
    const prev = liq.slice(0, i);
    const lMed = med(prev.map((p) => p.longMag)), sMed = med(prev.map((p) => p.shortMag));
    const lR = lMed > 0 ? row.longMag / lMed : (row.longMag > 0 ? 99 : 0);
    const sR = sMed > 0 ? row.shortMag / sMed : (row.shortMag > 0 ? 99 : 0);
    if (lR < 2.5 && sR < 2.5) continue;
    const side = lR >= sR ? "LONG" : "SHORT";
    // Funding mid-rank: the funding at the oi row at h against its own prior 30 days (≥ 360 samples).
    const fHours = [...om.keys()].filter((x) => x >= h - 720 && x < h).sort((a, b) => a - b);
    if (fHours.length < 360) continue;
    const f = Number(om.get(h)?.funding);
    if (!Number.isFinite(f)) continue;
    const fv = fHours.map((x) => Number(om.get(x).funding));
    const below = fv.filter((v) => v < f).length, equal = fv.filter((v) => v === f).length;
    const fr = (below + equal / 2) / fv.length;
    if (!(fr >= 0.2 && fr <= 0.8)) continue;
    // Spot absorb: the spot imbalance over h−3 … h on the flush side (≥ 3 of 4 hours present).
    let b = 0, s2 = 0, n = 0;
    for (let k = h - 3; k <= h; k++) { const r = spot.get(k); if (!r) continue; b += Number(r.buy); s2 += Number(r.sell); n++; }
    if (n < 3 || b + s2 <= 0) continue;
    const si = (b - s2) / (b + s2);
    if (side === "LONG" && !(si > 0)) continue;
    if (side === "SHORT" && !(si < 0)) continue;
    // Violence: the flush hour's candle (h−1) close-to-close move ≥ 0.5× H4 ATR-14 as a fraction of price.
    const atr = atrFrac(cbh, h - 1);
    const c1 = cbh.get(h - 1), c2 = cbh.get(h - 2);
    if (!c1 || !c2 || !(atr > 0)) continue;
    if (!(Math.abs(c1.c - c2.c) / c1.c >= 0.5 * atr)) continue;
    ev.push({ t: row.t, side });
    last = h;
  }
  return ev;
}
// H4 ATR-14 as a fraction of price at `hour`, plainly: 4h buckets over the prior 80 hours, true range per bucket,
// mean of the last 14, over the last bucket's close (h4AtrAtHour's exact arithmetic, re-derived here).
function atrFrac(cbh, hour) {
  const hours = [...cbh.keys()].filter((x) => x >= hour - 80 && x <= hour).sort((a, b) => a - b);
  if (hours.length < 15) return null;
  const bars = [];
  let key = NaN;
  for (const h of hours) {
    const c = cbh.get(h), b = Math.floor((Number(c.t) / 1000) / (4 * 3600));
    if (b !== key) { bars.push({ h: c.h, l: c.l, c: c.c }); key = b; }
    else { const i = bars.length - 1; bars[i].h = Math.max(bars[i].h, c.h); bars[i].l = Math.min(bars[i].l, c.l); bars[i].c = c.c; }
  }
  if (bars.length < 15) return null;
  let trSum = 0;
  for (let i = bars.length - 14; i < bars.length; i++) trSum += Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - bars[i - 1].c), Math.abs(bars[i].l - bars[i - 1].c));
  const atr = trSum / 14, px = bars[bars.length - 1].c;
  return px > 0 && Number.isFinite(atr) ? atr / px : null;
}

test("the read is exactly the rule on a seeded tape: flush + funding reset + spot absorb + 0.5× ATR, two-sided, cooldown binds", () => {
  const got = liquidationFlushAbsorbEvents(lfa, null, null);
  assert.ok(got.length > 0, "the rule fires on the seeded tape (it is not a dead rule)");
  assert.deepEqual(got, lfaRuleAlone(lfa), "every event is a flush with all three confirmations, and no such row is missed");
  assert.ok(got.every((e) => (e.side === "LONG" || e.side === "SHORT") && Number.isFinite(e.t)), "two-sided, {t, side}");
  assert.ok(got.some((e) => e.side === "LONG") && got.some((e) => e.side === "SHORT"), "both sides fire on the tape");
  for (let i = 1; i < got.length; i++) assert.ok(hourBucket(got[i].t) - hourBucket(got[i - 1].t) >= 24, "cooldown binds between events");
  assert.deepEqual(EXPLORER_GENS[LFA](lfa, null, null), got, "the scoreboard runs the exported rule");
  assert.equal(EXPLORER_GENS[LFA].source, liquidationFlushAbsorbEvents, "the shared body names its rule");
});

test("the read does not fire when a confirmation is missing: funding crowded, spot balanced, a flat flush hour, or no liq series", () => {
  const base = liquidationFlushAbsorbEvents(lfa, null, null);
  assert.ok(base.length > 0, "the base tape fires");
  // Funding pinned at the top of its range: its rank against its own prior 30 days is ~1.0 at every hour.
  const crowded = { ...lfa, oiHist: lfa.oiHist.map((r, i) => ({ ...r, funding: 0.0001 + i * 0.000001 })) };
  assert.deepEqual(liquidationFlushAbsorbEvents(crowded, null, null), [], "crowded funding: no fire");
  // Spot flow balanced: the imbalance over h−3 … h is zero, on neither side.
  const balanced = { ...lfa, spotCvdHist: lfa.spotCvdHist.map((r) => ({ ...r, buy: 50, sell: 50 })) };
  assert.deepEqual(liquidationFlushAbsorbEvents(balanced, null, null), [], "balanced spot: no fire");
  // Flat candles: the flush hour never moves 0.5× ATR (the ATR is zero too).
  const flat = { ...lfa, candleHist: lfa.candleHist.map((c) => ({ ...c, o: 100, h: 100, l: 100, c: 100 })) };
  assert.deepEqual(liquidationFlushAbsorbEvents(flat, null, null), [], "no move: no fire");
  // No liq series: no flush, no fire.
  assert.deepEqual(liquidationFlushAbsorbEvents({ ...lfa, liqHist: [] }, null, null), [], "no liq series: no fire");
});

test("the read decides each event on data up to its own time (no lookahead)", () => {
  const full = liquidationFlushAbsorbEvents(lfa, null, null);
  assert.ok(full.length > 0, "the tape must make it fire");
  const cut = lfa.candleHist[Math.floor(lfa.candleHist.length * 2 / 3)].t;
  const trim = (rows) => rows.filter((r) => r.t <= cut + 3600000);
  const part = liquidationFlushAbsorbEvents(
    { ...lfa, candleHist: trim(lfa.candleHist), oiHist: trim(lfa.oiHist), spotCvdHist: trim(lfa.spotCvdHist), liqHist: trim(lfa.liqHist) },
    null, null);
  const before = (list) => JSON.stringify(list.filter((e) => e.t <= cut));
  assert.equal(before(part), before(full), "decides on data up to its own time");
});

test("an unread series means no fire", () => {
  assert.deepEqual(liquidationFlushAbsorbEvents({ ...lfa, liqHist: [] }, null, null), [], "no liq rows");
  assert.deepEqual(liquidationFlushAbsorbEvents({ ...lfa, oiHist: [] }, null, null), [], "no oi rows");
  assert.deepEqual(liquidationFlushAbsorbEvents({ ...lfa, candleHist: [] }, null, null), [], "no candles");
  assert.deepEqual(liquidationFlushAbsorbEvents({ ...lfa, spotCvdHist: [] }, null, null), [], "no spot rows");
});

// The parity test (the disbelief lesson): the stamp is the brain's decision time. The liq row lands at :17, after
// the oi row at h (:01), the spot row at h (:03) and the close of candle (h−1) — so at the stamp, the brain has
// every confirmation closed and sees the same event. If the liq rows landed on the hour, before the oi and spot
// rows at h, the brain at the stamp would not yet have the funding or the spot read, and the event would be missing.
test("parity: the stamp is the brain's decision time — the liq row lands after every confirmation is closed", () => {
  const full = liquidationFlushAbsorbEvents(lfa, null, null);
  assert.ok(full.length > 0, "the tape must make it fire");
  // Every event's stamp is exactly a liq row's time, on the flush side that row classifies.
  const flushes = liqFlushEventsFromHist(lfa.liqHist);
  for (const e of full) {
    const hit = flushes.find((f) => f.t === e.t);
    assert.ok(hit, `event at ${e.t} is a liq row's time`);
    assert.equal(hit.side, e.side, "the event takes the flush row's side");
  }
  // The brain at the stamp: with only the rows closed by each event's own time, the same event still fires.
  // (First three events: each is a full generator run, so the whole tape is not re-run per event.)
  for (const e of full.slice(0, 3)) {
    const at = (rows) => rows.filter((r) => r.t <= e.t);
    const part = liquidationFlushAbsorbEvents({ ...lfa, candleHist: at(lfa.candleHist), oiHist: at(lfa.oiHist), spotCvdHist: at(lfa.spotCvdHist), liqHist: at(lfa.liqHist) }, null, null);
    assert.ok(part.some((x) => x.t === e.t && x.side === e.side), `at ${e.t} the brain sees the same event`);
  }
  // The negative case: liq rows on the hour, before the oi row at h (:01) and the spot row at h (:03).
  const early = { ...lfa, liqHist: lfa.liqHist.map((r) => ({ ...r, t: r.t - 17 * 60000 })) };
  const earlyFull = liquidationFlushAbsorbEvents(early, null, null);
  assert.ok(earlyFull.length > 0, "the early-row tape still fires on full data");
  for (const e of earlyFull.slice(0, 3)) {
    const at = (rows) => rows.filter((r) => r.t <= e.t);
    const part = liquidationFlushAbsorbEvents({ ...early, candleHist: at(early.candleHist), oiHist: at(early.oiHist), spotCvdHist: at(early.spotCvdHist), liqHist: at(early.liqHist) }, null, null);
    assert.ok(!part.some((x) => x.t === e.t), `at ${e.t} the brain cannot yet see the event (funding/spot not closed)`);
  }
});

// ── sfp_oi_trap ─────────────────────────────────────────────────────────────────
// Wave 1 registration (signed by borst 2026-12-09 in session, about 12:16 MST): a 24h extreme gets swept, OI
// jumps 2% on the hour as positions pile into the breakout, and price closes back inside the range within two
// bars — the breakout failed, fade it. Counting from 2026-12-10T00:00Z. Two-sided, 24h cooldown. Holdout line
// included (every holdout coin has the oi + candle series).
const SFP = "sfp_oi_trap";
const SFP_DOC = "docs/research/wave1-sfp-oi-trap-prereg.md";
const SFP_PAGE = Object.freeze({ sha256: "7cc08c973ee0685e6c822732e5c0bae937e4136b95d86814eb410ebd7bd1ddb3", events: 10, fp: "b13846d2b2e04388bfa1d35eae7bd7024e41bf3880d4f0b82d0fa2206480b4a2" });

test("wave 1: sfp_oi_trap registered from 2026-12-10, two-sided, graded, house run pending, a fingerprint, partial overlap, page pinned, holdout line", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === SFP);
  assert.ok(reg, `${SFP} is registered`);
  assert.equal(reg.registeredAt, "2026-12-10T00:00:00Z");
  assert.equal(reg.doc, SFP_DOC);
  assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "BOTH");
  assert.ok(AXES.some((a) => a.name === SFP) && SFP in EXPLORER_GENS && GRADED_EXIT_AXES.includes(SFP), `${SFP} is on the scoreboard`);
  assert.equal(HOUSE_PAPER_IDS[SFP], undefined, `${SFP} has no house run yet`);
  assert.equal(HOUSE_PAPER_SKIP[SFP], "house run pending: its own PR after its own signed judgment page (borst 2026-12-09)", `${SFP} house run waits on its own judgment-page PR`);
  assert.equal(READ_FINGERPRINTS[SFP]?.at, "2026-12-09");
  assert.deepEqual({ events: READ_FINGERPRINTS[SFP]?.events, sha256: READ_FINGERPRINTS[SFP]?.sha256 }, { events: SFP_PAGE.events, sha256: SFP_PAGE.fp });
  assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "level_reclaim" && p[1] === SFP), `level_reclaim × ${SFP} is one bet`);
  assert.ok(!OVERLAP_PAIRS.some((p) => p.includes(SFP) && p.includes("session_momentum")), `${SFP} is never one bet with session_momentum (its 39% overlap is that read's base rate)`);
  const page = readFileSync(new URL(`../../${SFP_DOC}`, import.meta.url), "utf8");
  const above = page.slice(0, page.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), SFP_PAGE.sha256, `${SFP_DOC} changed above Results`);
  assert.match(above, /Signed by borst in session on 2026-12-09/);
  assert.match(above, /Out-of-sample events start at 2026-12-10T00:00:00Z/);
});

// A seeded tape with every series the SFP rule reads, on production row-time conventions: oi rows at :01,
// candles on the hour. Wicks + OI jumps are engineered every 37h on alternating sides, so the rule fires and
// both sides are exercised; every third burst confirms on the NEXT bar instead of the wick bar, so the 2-bar
// close-back is exercised too. The base tape's own OI never jumps 2% in an hour, so nothing fires unengineered.
function sfpTape(coin, seed) {
  const base = tape(coin, seed);
  const candleHist = base.candleHist.map((c) => ({ ...c }));
  const oiHist = base.oiHist.map((r) => ({ ...r }));
  const n = candleHist.length;
  let burst = 0;
  for (let i = 400; i < n - 2; i += 37) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - 24; k < i; k++) { const cc = candleHist[k]; if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    const up = burst % 2 === 0, nextBar = burst % 3 === 2;
    burst++;
    const c = candleHist[i];
    if (up) {
      c.h = hi * 1.01;
      c.c = nextBar ? hi * 1.002 : hi * 0.999;
    } else {
      c.l = lo * 0.99;
      c.c = nextBar ? lo * 0.998 : lo * 1.001;
    }
    if (nextBar) {
      const c2 = candleHist[i + 1];
      c2.c = up ? hi * 0.999 : lo * 1.001;
    }
    // OI jumps +3% on the wick hour (oi row at h, :01).
    oiHist[i].oi = oiHist[i - 1].oi * 1.03;
  }
  return { ...base, candleHist, oiHist };
}
const sfp = sfpTape("ETH", 11);

// The rule, recomputed independently in the test from the raw tape (plain hour maps, no repo helpers): at an
// hourly candle (hour h), the high exceeds the highest high of the prior 24 hourly candles (SHORT) or the low
// goes below the lowest low of the prior 24 (LONG), all 24 prior candles present, OI at h at least 2% above OI
// at h−1, and the close is back inside the range on candle h or on candle h+1 against the SAME level. Two-sided,
// 24h cooldown. Stamped at the confirming candle's close. Deeper wick wins if both sides confirm one hour.
function sfpRuleAlone(cs) {
  const om = new Map(), cbh = new Map();
  for (const r of cs.oiHist) if (Number.isFinite(r.price) && r.price > 0) om.set(hourBucket(r.t), r);
  for (const c of cs.candleHist) if ([c.o, c.h, c.l, c.c].every(Number.isFinite) && c.c > 0) cbh.set(hourBucket(c.t), c);
  const hours = [...cbh.keys()].sort((a, b) => a - b);
  const ev = [];
  let last = -Infinity;
  for (const h of hours) {
    if (h - last < 24) continue;
    let hi = -Infinity, lo = Infinity, ok = true;
    for (let k = h - 24; k < h; k++) { const cc = cbh.get(k); if (!cc) { ok = false; break; } if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    if (!ok) continue;
    const c = cbh.get(h);
    const wickUp = c.h > hi, wickDown = c.l < lo;
    if (!wickUp && !wickDown) continue;
    const a = om.get(h), b = om.get(h - 1);
    if (!a || !b || !(Number(a.oi) > 0) || !(Number(b.oi) > 0)) continue;
    if (!(Number(a.oi) / Number(b.oi) - 1 >= 0.02)) continue;
    const back = (side, close) => (side === "SHORT" ? close < hi : close > lo);
    const cands = [];
    if (wickUp && back("SHORT", c.c)) cands.push({ side: "SHORT", t: Number(c.t) + 3600000, depth: (c.h - hi) / hi });
    if (wickDown && back("LONG", c.c)) cands.push({ side: "LONG", t: Number(c.t) + 3600000, depth: (lo - c.l) / lo });
    if (!cands.length) {
      const c2 = cbh.get(h + 1);
      if (c2) {
        if (wickUp && back("SHORT", c2.c)) cands.push({ side: "SHORT", t: Number(c2.t) + 3600000, depth: (c.h - hi) / hi });
        if (wickDown && back("LONG", c2.c)) cands.push({ side: "LONG", t: Number(c2.t) + 3600000, depth: (lo - c.l) / lo });
      }
    }
    if (!cands.length) continue;
    cands.sort((x, y) => y.depth - x.depth);
    ev.push({ t: cands[0].t, side: cands[0].side });
    last = h;
  }
  return ev;
}

test("the read is exactly the rule on a seeded tape: wick + OI +2% + close back inside within 2 bars, two-sided, cooldown binds", () => {
  const got = sfpOiTrapEvents(sfp, null, null);
  assert.ok(got.length > 0, "the rule fires on the seeded tape (it is not a dead rule)");
  assert.deepEqual(got, sfpRuleAlone(sfp), "every event is a wick with an OI jump and a close-back, and no such hour is missed");
  assert.ok(got.every((e) => (e.side === "LONG" || e.side === "SHORT") && Number.isFinite(e.t)), "two-sided, {t, side}");
  assert.ok(got.some((e) => e.side === "LONG") && got.some((e) => e.side === "SHORT"), "both sides fire on the tape");
  // Both close-back bars fire: most events stamp on the wick bar's close, some on the next bar's.
  const isNextBar = (e) => {
    const h = hourBucket(e.t) - 1;
    const c = sfp.candleHist.find((x) => hourBucket(x.t) === h);
    if (!c) return false;
    let hi = -Infinity, lo = Infinity;
    for (let k = h - 24; k < h; k++) { const cc = sfp.candleHist.find((x) => hourBucket(x.t) === k); if (!cc) continue; if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    return (c.h > hi && !(c.c < hi)) || (c.l < lo && !(c.c > lo));
  };
  assert.ok(got.some((e) => !isNextBar(e)), "same-bar close-backs fire");
  assert.ok(got.some(isNextBar), "next-bar close-backs fire");
  for (let i = 1; i < got.length; i++) assert.ok(hourBucket(got[i].t) - hourBucket(got[i - 1].t) >= 24, "cooldown binds between events");
  assert.deepEqual(EXPLORER_GENS[SFP](sfp, null, null), got, "the scoreboard runs the exported rule");
  assert.equal(EXPLORER_GENS[SFP].source, sfpOiTrapEvents, "the shared body names its rule");
});

test("the read does not fire when the OI jump is missing, the close never comes back, or a candle in the range window is missing", () => {
  const base = sfpOiTrapEvents(sfp, null, null);
  assert.ok(base.length > 0, "the base tape fires");
  // OI flat: no hour jumps 2%, so the trap condition never holds even where the candles still sweep.
  const flatOi = { ...sfp, oiHist: sfp.oiHist.map((r) => ({ ...r, oi: 1000 })) };
  assert.deepEqual(sfpOiTrapEvents(flatOi, null, null), [], "flat OI: no fire");
  // No close-back: every engineered wick bar and the bar after it close outside the range they swept
  // (and neither bar wicks the other way either), so neither side can confirm.
  const noBack = { ...sfp, candleHist: sfp.candleHist.map((c) => ({ ...c })) };
  let burst = 0;
  for (let i = 400; i < noBack.candleHist.length - 2; i += 37) {
    let hi = -Infinity, lo = Infinity;
    for (let k = i - 24; k < i; k++) { const cc = noBack.candleHist[k]; if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    const up = burst++ % 2 === 0;
    const c = noBack.candleHist[i], c2 = noBack.candleHist[i + 1];
    if (up) { c.c = hi * 1.002; c2.c = hi * 1.002; c.l = lo * 1.001; c2.l = lo * 1.001; }
    else { c.c = lo * 0.998; c2.c = lo * 0.998; c.h = hi * 0.999; c2.h = hi * 0.999; }
  }
  assert.deepEqual(sfpOiTrapEvents(noBack, null, null), [], "no close-back within 2 bars: no fire");
  // One candle missing in the middle: no event in the 24h after the gap, even though the full tape fires there.
  // (The gap is 3h before the burst at 696, inside that burst's 24h range window, so the burst dies with it.)
  const full = sfpOiTrapEvents(sfp, null, null);
  const k = hourBucket(sfp.candleHist[693].t);
  assert.ok(full.some((e) => { const h = hourBucket(e.t); return h > k && h <= k + 24; }), "the full tape fires in the 24h after the gap");
  const gapped = { ...sfp, candleHist: sfp.candleHist.filter((c) => hourBucket(c.t) !== k) };
  assert.deepEqual(sfpOiTrapEvents(gapped, null, null).filter((e) => { const h = hourBucket(e.t); return h > k && h <= k + 24; }), [],
    "a missing candle in the range window: no fire");
});

test("the read decides each event on data up to its own time (no lookahead)", () => {
  const full = sfpOiTrapEvents(sfp, null, null);
  assert.ok(full.length > 0, "the tape must make it fire");
  const cut = sfp.candleHist[Math.floor(sfp.candleHist.length * 2 / 3)].t;
  const trim = (rows) => rows.filter((r) => r.t <= cut + 3600000);
  const part = sfpOiTrapEvents(
    { ...sfp, candleHist: trim(sfp.candleHist), oiHist: trim(sfp.oiHist), basisHist: trim(sfp.basisHist), spotCvdHist: trim(sfp.spotCvdHist), smHist: trim(sfp.smHist) },
    null, null);
  const before = (list) => JSON.stringify(list.filter((e) => e.t <= cut));
  assert.equal(before(part), before(full), "decides on data up to its own time");
});

test("an unread series means no fire", () => {
  assert.deepEqual(sfpOiTrapEvents({ ...sfp, oiHist: [] }, null, null), [], "no oi rows");
  assert.deepEqual(sfpOiTrapEvents({ ...sfp, candleHist: [] }, null, null), [], "no candles");
  assert.deepEqual(sfpOiTrapEvents({ coin: "ETH", oiHist: [], candleHist: [] }, null, null), [], "neither series");
});

// The parity test (the disbelief lesson): the stamp is the brain's decision time. The oi row at h lands at
// h:00 + 2 min, before the wick candle closes, and the stamp is the confirming candle's close — so at the stamp,
// the brain has every input closed and sees the same event. If the stamp were the wick candle's close, the brain
// at that stamp would not yet have the next bar's close-back, and a 2-bar event would be missing.
test("parity: the stamp is the brain's decision time — the confirming candle's close, after the OI row and the close-back", () => {
  const full = sfpOiTrapEvents(sfp, null, null);
  assert.ok(full.length > 0, "the tape must make it fire");
  // Every event's stamp is exactly a candle's close (a candle's t + 1h).
  const closes = new Set(sfp.candleHist.map((c) => Number(c.t) + 3600000));
  for (const e of full) assert.ok(closes.has(e.t), `event at ${e.t} is a candle close`);
  // The brain at the stamp: with only the rows closed by each event's own time, the same event still fires.
  for (const e of full.slice(0, 3)) {
    const at = (rows) => rows.filter((r) => r.t <= e.t);
    const part = sfpOiTrapEvents({ ...sfp, candleHist: at(sfp.candleHist), oiHist: at(sfp.oiHist) }, null, null);
    assert.ok(part.some((x) => x.t === e.t && x.side === e.side), `at ${e.t} the brain sees the same event`);
  }
  // The negative case: a 2-bar event stamped at the wick candle's close, before the next bar closed back in.
  const nextBar = full.filter((e) => {
    const h = hourBucket(e.t) - 1, c = sfp.candleHist.find((x) => hourBucket(x.t) === h);
    if (!c) return false;
    let hi = -Infinity, lo = Infinity;
    for (let k = h - 24; k < h; k++) { const cc = sfp.candleHist.find((x) => hourBucket(x.t) === k); if (!cc) continue; if (cc.h > hi) hi = cc.h; if (cc.l < lo) lo = cc.l; }
    return (c.h > hi && !(c.c < hi)) || (c.l < lo && !(c.c > lo));
  });
  assert.ok(nextBar.length > 0, "the tape has 2-bar events to test the negative case");
  for (const e of nextBar.slice(0, 3)) {
    const wickClose = e.t - 3600000;
    const at = (rows) => rows.filter((r) => r.t <= wickClose);
    const part = sfpOiTrapEvents({ ...sfp, candleHist: at(sfp.candleHist), oiHist: at(sfp.oiHist) }, null, null);
    assert.ok(!part.some((x) => x.t === e.t), `at the wick close ${wickClose} the brain cannot yet see the 2-bar event at ${e.t}`);
  }
});
