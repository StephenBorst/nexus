// Batch 7 registrations (signed by borst 2026-12-07 in session, "Sign both"): spot_lead_basis and
// spot_buys_crowded_perp, counting from 2026-12-08T00:00Z. Their pages are pinned above Results; the rule tests moved
// here unchanged from explorerDrafts7.test.mjs. Run: node --test workers/nexus-lab-api/batch7Reads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spotLeadBasisEvents, spotBuysCrowdedPerpEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, OVERLAP_PAIRS, GRADED_EXIT_AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";

const PAGES = Object.freeze({
  spot_lead_basis: { doc: "docs/research/batch7-spot-lead-basis-prereg.md", sha256: "35c9a63f3383b2cbc44fe432f5974631366d7dd2907affe8dfbfae86e6a95d3e", events: 207, fp: "510581f07cc46b47c8260595c82e026fccb37c65b79575f2f2c5b8722ec5ee22", wallet: "0x5ae748fbc07bf285acd5c589cb650f5f4da91554" },
  spot_buys_crowded_perp: { doc: "docs/research/batch7-spot-buys-crowded-perp-prereg.md", sha256: "3faf7e1dcd06e1f5fe3373ce22d0650137260bbd54b485bce90eb6ed4882a7fa", events: 182, fp: "c581e21430af52c7a065f5366ebee0cf3a110f2549d1e24fc098331ca22155f1", wallet: "0xdcb12515d8e8c68e697072876afbebbc2f3169ef" },
});

const OVERLAP = Object.freeze({
  spot_lead_basis: [["funding_basis_split", "spot_lead_basis"]],
  spot_buys_crowded_perp: [["spot_absorb", "spot_buys_crowded_perp"], ["funding_basis_split", "spot_buys_crowded_perp"]],
});

test("batch 7: registered from 2026-12-08 on both sides, graded, house run wired, a fingerprint, one bet, pages pinned", () => {
  for (const [axis, { doc, sha256, events, fp, wallet }] of Object.entries(PAGES)) {
    const reg = REGISTERED_READS.find((r) => r.axis === axis);
    assert.ok(reg, `${axis} is registered`);
    assert.equal(reg.registeredAt, "2026-12-08T00:00:00Z");
    assert.equal(reg.doc, doc);
    assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "BOTH");
    assert.ok(AXES.some((a) => a.name === axis) && axis in EXPLORER_GENS && GRADED_EXIT_AXES.includes(axis), `${axis} is on the scoreboard`);
    assert.equal(HOUSE_PAPER_IDS[axis], wallet, `${axis} has its house run`);
    assert.equal(HOUSE_PAPER_SKIP[axis], undefined, `${axis} is wired by its signed judgment page's PR`);
    assert.equal(READ_FINGERPRINTS[axis]?.at, "2026-12-07");
    assert.deepEqual({ events: READ_FINGERPRINTS[axis]?.events, sha256: READ_FINGERPRINTS[axis]?.sha256 }, { events, sha256: fp });
    for (const [a, b] of OVERLAP[axis]) assert.ok(OVERLAP_PAIRS.some((p) => p[0] === a && p[1] === b), `${a} × ${b} is one bet`);
    const page = readFileSync(new URL(`../../${doc}`, import.meta.url), "utf8");
    const above = page.slice(0, page.indexOf("## Results"));
    assert.equal(createHash("sha256").update(above).digest("hex"), sha256, `${doc} changed above Results`);
    assert.match(above, /Signed by borst in session on 2026-12-07/);
    assert.match(above, /Out-of-sample events start at 2026-12-08T00:00:00Z/);
  }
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
const btc = tape("BTC", 7), eth = tape("ETH", 11);
const btcCandles = new Map(btc.candleHist.map((c) => [hourBucket(c.t), c]));
const GENS = { spot_lead_basis: spotLeadBasisEvents, spot_buys_crowded_perp: spotBuysCrowdedPerpEvents };

test("every batch 7 read fires on a moving tape, and decides each event on data up to its own time (no lookahead)", () => {
  for (const [name, gen] of Object.entries(GENS)) {
    assert.equal(EXPLORER_GENS[name], gen, `${name} is the registered gen`);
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

test("the flow reads say nothing without their series", () => {
  assert.deepEqual(GENS.spot_lead_basis({ ...eth, basisHist: [] }, null, {}), []);
  assert.deepEqual(GENS.spot_buys_crowded_perp({ ...eth, spotCvdHist: [] }, null, {}), []);
});
