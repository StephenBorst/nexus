// Batch-7 explorer DRAFTS (docs/research/explorer-drafts-7.md): off the scoreboard, count only, decided on data up to
// their own time. Run: node --test workers/nexus-lab-api/explorerDrafts7.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFT_GENS_7, DRAFT_READS_7 } from "./explorerDrafts7.mjs";
import { AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";

test("drafts are not graded: off the scoreboard, unregistered, and nothing else imports them", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_7)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /explorerDrafts7/, `${f} must not import the drafts`);
  }
  assert.deepEqual(DRAFT_READS_7.map((r) => r.name), ["smart_vs_crowd", "smart_quiet_build", "trend_pullback_reclaim", "trend_aligned_breakout", "spot_lead_basis", "spot_buys_crowded_perp"]);
});

// A seeded tape with every series the drafts read: 60 days of hourly rows, trending then turning, with funding, OI,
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
const btc = tape("BTC", 7), eth = tape("ETH", 11);
const btcCandles = new Map(btc.candleHist.map((c) => [hourBucket(c.t), c]));

test("every draft fires on a moving tape, and decides each event on data up to its own time (no lookahead)", () => {
  for (const [name, gen] of Object.entries(DRAFT_GENS_7)) {
    const full = gen(eth, null, { btcCandles });
    assert.ok(full.length > 0, `${name} fires on the seeded tape`);
    assert.ok(full.every((e) => (e.side === "LONG" || e.side === "SHORT") && Number.isFinite(e.t)), `${name}: {t, side}`);
    // cut every series a third of the way back: each event before the cut must be the same event
    const cut = eth.candleHist[Math.floor(eth.candleHist.length * 2 / 3)].t;
    const trim = (rows) => rows.filter((r) => r.t <= cut + 3600000);
    const part = gen({ ...eth, candleHist: trim(eth.candleHist), oiHist: trim(eth.oiHist), basisHist: trim(eth.basisHist), spotCvdHist: trim(eth.spotCvdHist), smHist: trim(eth.smHist) },
      null, { btcCandles: new Map([...btcCandles].filter(([, c]) => c.t <= cut + 3600000)) });
    const before = (list) => JSON.stringify(list.filter((e) => e.t <= cut));
    assert.equal(before(part), before(full), `${name} decides on data up to its own time`);
  }
});

test("the trend reads need BTC as context, and the flow reads say nothing without their series", () => {
  assert.deepEqual(DRAFT_GENS_7.trend_pullback_reclaim(eth, null, {}), []);
  assert.deepEqual(DRAFT_GENS_7.trend_aligned_breakout(eth, null, {}), []);
  assert.deepEqual(DRAFT_GENS_7.smart_vs_crowd({ ...eth, smHist: [] }, null, {}), []);
  assert.deepEqual(DRAFT_GENS_7.spot_lead_basis({ ...eth, basisHist: [] }, null, {}), []);
  assert.deepEqual(DRAFT_GENS_7.spot_buys_crowded_perp({ ...eth, spotCvdHist: [] }, null, {}), []);
});
