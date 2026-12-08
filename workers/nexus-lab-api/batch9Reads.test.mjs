// Batch 9 registration (signed by borst 2026-12-08 in session, about 12:15 MST): session_fade_up_normal,
// counting from 2026-12-09T00:00Z. The page is pinned above Results; the rule is the parent session_fade rule
// plus the UP x NORMAL gate at each event's own time (regimeAt trend UP, volAtFrom NORMAL, rule v2).
// Run: node --test workers/nexus-lab-api/batch9Reads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { sessionFadeEvents, sessionFadeUpNormalEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, OVERLAP_PAIRS, GRADED_EXIT_AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { regimeInputs, regimeAt } from "./regime.mjs";
import { volAtFrom } from "./closeWrapVol.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";

const AXIS = "session_fade_up_normal";
const DOC = "docs/research/batch9-session-fade-up-normal-prereg.md";
const PAGE = Object.freeze({ sha256: "47529d84670278c9aafb7d019a7146b4fd351c5639473201096e0ce7d1719e4d", events: 55, fp: "7c392d85004483479f0ea8bae4c45d37a8e9f9ed86d0984fc854c0502f7f0abe" });

test("batch 9: registered from 2026-12-09 on both sides, graded, house run pending, a fingerprint, one bet, page pinned", () => {
  const reg = REGISTERED_READS.find((r) => r.axis === AXIS);
  assert.ok(reg, `${AXIS} is registered`);
  assert.equal(reg.registeredAt, "2026-12-09T00:00:00Z");
  assert.equal(reg.doc, DOC);
  assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "BOTH");
  assert.ok(AXES.some((a) => a.name === AXIS) && AXIS in EXPLORER_GENS && GRADED_EXIT_AXES.includes(AXIS), `${AXIS} is on the scoreboard`);
  assert.equal(HOUSE_PAPER_IDS[AXIS], undefined, `${AXIS} has no house run yet`);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], "house run pending: its own PR after its own signed judgment page (borst 2026-12-08)", `${AXIS} is skipped until its own judgment-page PR`);
  assert.equal(READ_FINGERPRINTS[AXIS]?.at, "2026-12-08");
  assert.deepEqual({ events: READ_FINGERPRINTS[AXIS]?.events, sha256: READ_FINGERPRINTS[AXIS]?.sha256 }, { events: PAGE.events, sha256: PAGE.fp });
  assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "session_fade" && p[1] === AXIS), `session_fade × ${AXIS} is one bet`);
  assert.ok(!OVERLAP_PAIRS.some((p) => p.includes(AXIS) && p.includes("session_momentum")), `${AXIS} is never one bet with session_momentum (the opposite side)`);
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
const btc = tape("BTC", 7);
const btcCandles = new Map(btc.candleHist.map((c) => [hourBucket(c.t), c]));
const ctx = { btcCandles };

// The gate, applied independently in the test through the same helpers the generator uses (regimeAt for the trend,
// volAtFrom for the vol, both at the event's own time): the gated read is exactly the parent's events at UP x NORMAL.
function gateLabels(t) {
  const inputs = regimeInputs(btc.candleHist);
  const volAt = volAtFrom(btc.candleHist);
  return { trend: regimeAt(t, inputs, null).trend.state ?? null, vol: volAt(t) ?? null };
}

test("the gated read is exactly the parent's events at UP x NORMAL, and the registered body is the exported rule", () => {
  const parent = sessionFadeEvents(eth, null, ctx);
  const gated = sessionFadeUpNormalEvents(eth, null, ctx);
  assert.ok(parent.length > 0, "the parent fires on the seeded tape");
  assert.ok(gated.length > 0, "the gate binds on the seeded tape (it is not a dead rule)");
  assert.ok(gated.length < parent.length, "the gate cuts events (a subset, not the parent renamed)");
  assert.deepEqual(gated, parent.filter((e) => { const g = gateLabels(e.t); return g.trend === "UP" && g.vol === "NORMAL"; }),
    "every gated event is UP x NORMAL at its own time, and no UP x NORMAL parent event is missed");
  assert.deepEqual(EXPLORER_GENS[AXIS](eth, null, ctx), gated, "the scoreboard runs the exported rule");
  assert.equal(EXPLORER_GENS[AXIS].source, sessionFadeUpNormalEvents, "the shared body names its rule");
  assert.ok(gated.every((e) => (e.side === "LONG" || e.side === "SHORT") && Number.isFinite(e.t)), "gated: {t, side}");
});

test("the gate does not fire when the trend is DOWN, or when the vol is not NORMAL", () => {
  // A smooth BTC tape with a steady hourly drift: the trend holds one way for the whole tape. The parent still fires
  // on the alt's own candles.
  const driftTape = (seed, drift) => {
    let s = seed >>> 0;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const H = 3600000, t0 = Date.UTC(2026, 8, 1), n = 60 * 24, candleHist = [];
    let px = 100;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * H, o = px;
      px = px * (1 + drift + (rnd() - 0.5) * 0.004);
      candleHist.push({ t, o, h: Math.max(o, px) * 1.001, l: Math.min(o, px) * 0.999, c: px, v: 100 });
    }
    return candleHist;
  };
  // Falling BTC: the trend is DOWN at every parent event time, so nothing fires even though the parent does.
  const fall = driftTape(5, -0.0012);
  const downCtx = { btcCandles: new Map(fall.map((c) => [hourBucket(c.t), c])) };
  const parent = sessionFadeEvents(eth, null, downCtx);
  assert.ok(parent.length > 0, "the parent fires against a falling BTC tape");
  const inputs = regimeInputs(fall);
  assert.ok(parent.every((e) => regimeAt(e.t, inputs, null).trend.state === "DOWN"), "the falling tape is DOWN at every parent event");
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, downCtx), [], "DOWN trend: no fire");
  // Rising BTC with a vol regime change (volatile first 25 days, calm after): in days 27–32 the ATR-14 has settled
  // low against its own 30-day window, so the vol is LOW at every parent event there while the trend is UP.
  // The parent fires there; the gate must not.
  const volTape = () => {
    let s = 7 >>> 0;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const H = 3600000, t0 = Date.UTC(2026, 8, 1), n = 60 * 24, candleHist = [];
    let px = 100;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * H, o = px;
      const amp = i < 25 * 24 ? 0.02 : 0.001;
      px = px * (1 + 0.0012 + (rnd() - 0.5) * amp);
      candleHist.push({ t, o, h: Math.max(o, px) * 1.001, l: Math.min(o, px) * 0.999, c: px, v: 100 });
    }
    return candleHist;
  };
  const calm = volTape();
  const calmCtx = { btcCandles: new Map(calm.map((c) => [hourBucket(c.t), c])) };
  const calmInputs = regimeInputs(calm), calmVolAt = volAtFrom(calm);
  const lo = Date.UTC(2026, 8, 1) + 27 * 24 * 3600000, hi = Date.UTC(2026, 8, 1) + 32 * 24 * 3600000;
  const window = sessionFadeEvents(eth, null, calmCtx).filter((e) => e.t >= lo && e.t < hi);
  assert.ok(window.length > 0, "the parent fires in days 27–32 of the calm tape");
  assert.ok(window.every((e) => regimeAt(e.t, calmInputs, null).trend.state === "UP" && calmVolAt(e.t) === "LOW"),
    "days 27–32 are UP x LOW at every parent event");
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, calmCtx).filter((e) => e.t >= lo && e.t < hi), [],
    "UP but not NORMAL: no fire in days 27–32");
});

test("an unread gate means no fire", () => {
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, null), [], "no ctx");
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, {}), [], "no BTC tape");
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, { btcCandles: new Map() }), [], "empty BTC map");
  assert.deepEqual(sessionFadeUpNormalEvents(eth, null, { btcCandles: [] }), [], "empty BTC array");
});

test("the gated read decides each event on data up to its own time (no lookahead)", () => {
  const full = sessionFadeUpNormalEvents(eth, null, ctx);
  assert.ok(full.length > 0, "the tape must make it fire");
  const cut = eth.candleHist[Math.floor(eth.candleHist.length * 2 / 3)].t;
  const trim = (rows) => rows.filter((r) => r.t <= cut + 3600000);
  const part = sessionFadeUpNormalEvents(
    { ...eth, candleHist: trim(eth.candleHist), oiHist: trim(eth.oiHist), basisHist: trim(eth.basisHist), spotCvdHist: trim(eth.spotCvdHist), smHist: trim(eth.smHist) },
    null, { btcCandles: new Map([...btcCandles].filter(([, c]) => c.t <= cut + 3600000)) });
  const before = (list) => JSON.stringify(list.filter((e) => e.t <= cut));
  assert.equal(before(part), before(full), "decides on data up to its own time");
});
