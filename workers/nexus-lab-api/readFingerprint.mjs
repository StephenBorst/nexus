// ── A registered read's fingerprint: what its rule DOES, frozen at registration (borst 2026-11-20) ─────────────────
// pipeline-if-then.md "Reads no longer retire": registrations no longer need a signature; they stay frozen by
// fingerprint. The fingerprint is behavioural: the read's own scoreboard generator (axisbt AXES, called as buildEvents
// calls it: the OI price spine, BTC's candles as context) runs on fixed seeded tapes, and the events it fires
// (time + side) are hashed. A change to the rule, a threshold or a helper it uses changes the events and so the hash;
// a faster body that fires identical events keeps it (the kept-reference rule the scoreboard already follows).
//
// The record is app/lib/readFingerprints.mjs: one frozen entry per registered read, written with its registration.
// readFingerprint.test.mjs recomputes every hash and fails on any difference. There is no "update": a read whose events
// change is a NEW read, with a new name and a new registration date. The tapes are pinned too (TAPES_SHA256): a future
// read that needs a series these tapes lack gets a second tape set recorded beside this one, never an edit to it.
//
// Its limit, said plainly: a gate that never binds on these tapes isn't seen. The tapes are wide on purpose (random
// walks with calm and busy stretches, every series the reads use, a falling stretch for the short-only reads).
//
// Print the current fingerprints (to record a new registration): node workers/nexus-lab-api/readFingerprint.mjs
import { createHash } from "node:crypto";
import process from "node:process";
import { AXES } from "./axisbt.mjs";
import { priceByHour, hourBucket } from "../../app/lib/basisStack.mjs";
import { basketContext } from "./relativeReversal.mjs";
import { basisGroupContext } from "./basisRelativeFade.mjs";
import { xsContext } from "./xsRegimeMomo.mjs";
import { TREND_READS } from "../../app/lib/slowTrend.mjs";
import { SEED_CLOSES } from "../../app/lib/slowTrendCloses.mjs";

const H = 3600000;
const T0 = Date.UTC(2026, 6, 1, 0, 0, 0);

// Tape A: the seeded random tape the no-lookahead test uses (explorerReads.test.mjs `tape`), copied here and frozen
// (TAPES_SHA256 in app/lib/readFingerprints.mjs), so editing that test never moves a fingerprint.
function tapeA(n, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = 100, oi = 1000;
  const oiHist = [], candleHist = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    p *= 1 + (rnd() - 0.5) * 0.02 * (i % 300 < 60 ? 0.3 : 1.5);
    oi *= 1 + (rnd() - 0.5) * 0.03;
    const hi = Math.max(o, p) * (1 + rnd() * 0.006), lo = Math.min(o, p) * (1 - rnd() * 0.006);
    candleHist.push({ t: T0 + i * H, o, h: hi, l: lo, c: p, v: 1 });
    oiHist.push({ t: T0 + i * H + 120000, price: p, oi, funding: (rnd() - 0.5) * 0.0006 });
  }
  let f = (seed * 7919) >>> 0;
  const frnd = () => { f = (f * 1103515245 + 12345) >>> 0; return f / 2 ** 32; };
  const cvdHist = [], spotCvdHist = [];
  for (let i = 0; i < n; i++) {
    cvdHist.push({ t: T0 + i * H + 300000, buy: Math.round(frnd() * 100), sell: Math.round(frnd() * 100) });
    spotCvdHist.push({ t: T0 + i * H + 300000, buy: Math.round(frnd() * 100), sell: Math.round(frnd() * 100) });
  }
  for (const r of oiHist) if (Math.floor((r.t - T0) / H / 24) % 5 === 0) r.oi = 1000;
  let g = (seed * 104729) >>> 0;
  const grnd = () => { g = (g * 22695477 + 1) >>> 0; return g / 2 ** 32; };
  const basisHist = [];
  let bx = 0;
  for (let i = 0; i < n; i++) { bx += (grnd() - 0.5) * 0.02; basisHist.push({ t: T0 + i * H + 300000, basisPct: bx }); }
  let q = (seed * 15485863) >>> 0;
  const qrnd = () => { q = (q * 214013 + 2531011) >>> 0; return q / 2 ** 32; };
  const smHist = [];
  for (let i = 0; i < n; i++) {
    const long = Math.floor(qrnd() * 8), short = Math.floor(qrnd() * 8);
    if (Math.max(long, short) >= 2) smHist.push({ t: T0 + i * H + 600000, side: long >= short ? "LONG" : "SHORT", long, short });
  }
  return { oiHist, candleHist, cvdHist, spotCvdHist, basisHist, smHist };
}

// Tape B: a drifting-down candle tape with volume bursts (the shelf_breakdown_short no-lookahead tape), with an OI row
// per hour on the same prices so the OI-spine reads see it too.
function tapeB(n, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = 100;
  const candleHist = Array.from({ length: n }, (_, i) => {
    const o = p; p *= 1 + (rnd() - 0.55) * 0.02;
    return { t: T0 + i * H, o, h: Math.max(o, p) * (1 + rnd() * 0.003), l: Math.min(o, p) * (1 - rnd() * 0.003), c: p, v: 50 + rnd() * 100 * (rnd() < 0.25 ? 5 : 1) };
  });
  const oiHist = candleHist.map((c, i) => ({ t: c.t + 120000, price: c.c, oi: 1000 * (1 + 0.1 * Math.sin(i / 37)), funding: 0.0001 * Math.cos(i / 53) }));
  return { oiHist, candleHist, cvdHist: [], spotCvdHist: [], basisHist: [], smHist: [] };
}

let cached = null;
/** The fixed inputs every fingerprint runs on (built once). */
export function fingerprintTapes() {
  if (cached) return cached;
  const btc = tapeA(3000, 3);
  const ctx = { btcCandles: new Map(btc.candleHist.map((c) => [hourBucket(c.t), c])) };
  cached = [
    { id: "A7", cs: { coin: "ETH", ...tapeA(3000, 7) }, ctx },
    { id: "A19", cs: { coin: "SOL", ...tapeA(3000, 19) }, ctx },
    { id: "B11", cs: { coin: "ARB", ...tapeB(3000, 11) }, ctx },
  ];
  return cached;
}

// Tape set 2 (2026-12-08, liquidation_flush_absorb): the same three tapes, plus a seeded liq:hist series.
// Set 1's tapes lack liq:hist, and the test forbids editing them — so a read that needs liq:hist gets its
// fingerprint on this second set, recorded beside set 1 (TAPES2_SHA256 in app/lib/readFingerprints.mjs), never
// by editing set 1. Rows land at :17, the production hourly cron's minute; a seeded burst every ~15h on a
// random side at 3–6× the quiet baseline, so the flush detector fires and the confirmations can pass.
function liqHistFor(seed, n) {
  let s = (seed * 40503) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const rows = [];
  for (let i = 0; i < n; i++) {
    let longMag = 0.7 + rnd() * 0.6, shortMag = 0.7 + rnd() * 0.6;
    if (i >= 400 && i % 15 === 0) { if (rnd() < 0.5) longMag = 3 + rnd() * 3; else shortMag = 3 + rnd() * 3; }
    rows.push({ t: T0 + i * H + 17 * 60000, longMag: Math.round(longMag * 100) / 100, shortMag: Math.round(shortMag * 100) / 100 });
  }
  return rows;
}

let cached2 = null;
/** Tape set 2: set 1's tapes with a seeded liq:hist series attached (same ids, same ctx). */
export function fingerprintTapes2() {
  if (cached2) return cached2;
  cached2 = fingerprintTapes().map((t) => ({ ...t, cs: { ...t.cs, liqHist: liqHistFor(Number(t.id.slice(1)), 3000) } }));
  return cached2;
}

// Reads whose fingerprint runs on tape set 2 (they need a series set 1 lacks).
const TAPE_SET_2 = new Set(["liquidation_flush_absorb"]);

// Tape set 3 (2026-12-18, relative_reversal): set 1's three tapes and BTC's, plus seven more seeded tapes (tape A, its
// own seeds) so the 11 main-card coins are all there, and the context carries their basket (ctx.basket24, built by
// relativeReversal.mjs basketContext from these 11). Set 1 must never be edited, so a read that needs the whole main card
// is fingerprinted here (TAPES3_SHA256 in app/lib/readFingerprints.mjs). Same three fingerprinted tapes, same ids.
const BASKET_EXTRA = Object.freeze([["XRP", 29], ["DOGE", 31], ["BNB", 37], ["AVAX", 41], ["LINK", 43], ["HYPE", 47], ["WLD", 53]]);
// quiet_runner_* (2027-01-01) trade one coin each, and set 1 has no BTC tape: their tapes are set 3's own BTC, ETH and SOL
// inputs (already pinned by TAPES3_SHA256), so each fires on its coin's tape and on nothing else.
const TAPE_SET_3_MAJORS = new Set(["quiet_runner_btc", "quiet_runner_eth", "quiet_runner_sol"]);
const majorTapes = () => fingerprintTapes3().basketSets.filter((cs) => ["BTC", "ETH", "SOL"].includes(cs.coin)).map((cs) => ({ id: cs.coin, cs, ctx: fingerprintTapes()[0].ctx }));

let cached3 = null;
/** Tape set 3: set 1's tapes with the 11-coin basket in their context, and the basket's own tapes. */
export function fingerprintTapes3() {
  if (cached3) return cached3;
  const set1 = fingerprintTapes();
  const basketSets = [
    { coin: "BTC", ...tapeA(3000, 3) },
    ...set1.map((t) => t.cs),
    ...BASKET_EXTRA.map(([coin, seed]) => ({ coin, ...tapeA(3000, seed) })),
  ];
  // + the basis group (basis_relative_fade, 2026-12-19): basisRelativeFade.mjs basisGroupContext from the same 11 tapes,
  // which takes only the nine basis coins (WLD's seeded basis here is ignored, ARB's tape B has none). The tapes and
  // TAPES3_SHA256 are unchanged; relative_reversal reads only basket24, so its fingerprint can't move.
  // + the strength ranking (xs_regime_momo, 2026-12-23), from the same 11 tapes. Nobody else reads ctx.xs.
  const ctx = { ...set1[0].ctx, basket24: basketContext(basketSets).basket24, basisGroup: basisGroupContext(basketSets).basisGroup, xs: xsContext(basketSets).xs };
  cached3 = { tapes: set1.map((t) => ({ ...t, ctx })), basketSets };
  return cached3;
}
const TAPE_SET_3 = new Set(["relative_reversal", "basis_relative_fade", "xs_regime_momo"]);

// Tape set 4 (2026-12-22, oi_coil_break_okx): set 1's tapes, plus a seeded okxoi:hist series in the recorder's row shape
// (t = the bar's open, so the row for hour i has t = i − 1h). One row in 23 is stamped `late`, which the read must skip.
function okxOiHistFor(seed, oiHist) {
  let s = (seed * 60013) >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let coin = 50000;
  return oiHist.map((r, i) => {
    coin *= 1 + (rnd() - 0.5) * 0.03;
    return { t: T0 + (i - 1) * H, coin: Math.round(coin * 1e4) / 1e4, usd: Math.round(coin * r.price), ...(i % 23 === 11 ? { late: true } : {}) };
  });
}
let cached4 = null;
/** Tape set 4: set 1's tapes with a seeded OKX open-interest series attached (same ids, same ctx). */
export function fingerprintTapes4() {
  if (cached4) return cached4;
  cached4 = fingerprintTapes().map((t) => ({ ...t, cs: { ...t.cs, okxOiHist: okxOiHistFor(Number(t.id.slice(1)), t.cs.oiHist) } }));
  return cached4;
}
const TAPE_SET_4 = new Set(["oi_coil_break_okx", "oi_flush_snap"]);

// Tape set 5 (2027-01-01, slow_trend_*): the trend looks 120 days back and never trades before 2027-01-04, so sets 1 to 4 (July to
// November 2026) can't see it. 300 days of hours per coin from 2027-01-01T00:00Z, starting at the coin's last frozen close
// (slowTrendCloses.mjs), drifting one way for weeks at a time, with a handful of violent hours so the wide stop is reached.
const T5 = Date.UTC(2027, 0, 1);
function tape5(coin, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = SEED_CLOSES[coin].at(-1), drift = 0;
  const oiHist = [], candleHist = [];
  for (let i = 0; i < 300 * 24; i++) {
    if (i % 840 === 0) drift = (rnd() - 0.5) * 0.0016;
    const o = p, shock = rnd() < 0.0015 ? (rnd() - 0.5) * 0.3 : 0;
    p *= 1 + drift + (rnd() - 0.5) * 0.012 + shock;
    candleHist.push({ t: T5 + i * H, o, h: Math.max(o, p) * (1 + rnd() * 0.003), l: Math.min(o, p) * (1 - rnd() * 0.003), c: p, v: 1 });
    oiHist.push({ t: T5 + i * H + 120000, price: o, oi: 1000, funding: (rnd() - 0.5) * 0.0002 });
  }
  return { coin, oiHist, candleHist, cvdHist: [], spotCvdHist: [], basisHist: [], smHist: [] };
}
let cached5 = null;
/** Tape set 5: BTC, ETH and SOL, 300 days from 2027-01-01. */
export function fingerprintTapes5() {
  cached5 ??= [["BTC", 101], ["ETH", 103], ["SOL", 107]].map(([coin, seed]) => ({ id: coin, cs: tape5(coin, seed), ctx: {} }));
  return cached5;
}
const TAPE_SET_5 = new Set(Object.keys(TREND_READS));

/** sha256 over the tape set 5 tapes: pinned like the other sets. */
export function tape5Sha256() {
  const h = createHash("sha256");
  for (const t of fingerprintTapes5()) h.update(`${t.id}\n${JSON.stringify(t.cs)}\n`);
  return h.digest("hex");
}

/** sha256 over the tape set 4 tapes: pinned like the other sets. */
export function tape4Sha256() {
  const h = createHash("sha256");
  for (const t of fingerprintTapes4()) h.update(`${t.id}\n${JSON.stringify(t.cs)}\n`);
  return h.digest("hex");
}

/** sha256 over tape set 3's inputs (the 11 basket tapes): pinned like the other sets. */
export function tape3Sha256() {
  const h = createHash("sha256");
  for (const cs of fingerprintTapes3().basketSets) h.update(`${cs.coin}\n${JSON.stringify(cs)}\n`);
  return h.digest("hex");
}

/** sha256 over the tape set 2 tapes themselves: pinned, so a fingerprint can't move because its inputs did. */
export function tape2Sha256() {
  const h = createHash("sha256");
  for (const t of fingerprintTapes2()) h.update(`${t.id}\n${JSON.stringify(t.cs)}\n`);
  return h.digest("hex");
}

/** sha256 over the tapes themselves: pinned, so a fingerprint can't move because its inputs did. */
export function tapeSha256() {
  const h = createHash("sha256");
  for (const t of fingerprintTapes()) h.update(`${t.id}\n${JSON.stringify(t.cs)}\n`);
  return h.digest("hex");
}

/** The events a read fires on the fixed tapes, as `tape|t|side` lines, and their sha256. Reads in TAPE_SET_2
 * run on tape set 2 (they need liq:hist, which set 1 lacks), TAPE_SET_3 on set 3 (the 11-coin basket), TAPE_SET_4 on set 4 (OKX open interest), TAPE_SET_5 on set 5 (2027, a year's daily closes); every other
 * read runs on set 1. */
export function readFingerprint(name) {
  const axis = AXES.find((a) => a.name === name);
  if (!axis) throw new Error(`${name} is not on the scoreboard`);
  const tapes = TAPE_SET_5.has(name) ? fingerprintTapes5() : TAPE_SET_3_MAJORS.has(name) ? majorTapes() : TAPE_SET_4.has(name) ? fingerprintTapes4() : TAPE_SET_3.has(name) ? fingerprintTapes3().tapes : TAPE_SET_2.has(name) ? fingerprintTapes2() : fingerprintTapes();
  const lines = [];
  for (const t of tapes) {
    for (const e of axis.gen(t.cs, priceByHour(t.cs.oiHist), t.ctx) || []) if (e) lines.push(`${t.id}|${e.t}|${e.side}`);
  }
  return { events: lines.length, sha256: createHash("sha256").update(`${name}\n${lines.join("\n")}`).digest("hex") };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { REGISTERED_READS } = await import("../../app/lib/readPipeline.mjs");
  console.log(JSON.stringify({ tapes: tapeSha256(), reads: Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, readFingerprint(r.axis)])) }, null, 2));
}
