// Batch 6 registrations (signed by borst 2026-11-30 in session, "Register the two signed reads"): oi_trend_confirm and
// or_squeeze_break, counting from 2026-12-01T00:00Z. Their pages are pinned above Results; the rule tests moved here
// unchanged from explorerDrafts6.test.mjs. Run: node --test workers/nexus-lab-api/batch6Reads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { oiTrendConfirmEvents, orSqueezeBreakEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, OVERLAP_PAIRS, GRADED_EXIT_AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";

const PAGES = Object.freeze({
  oi_trend_confirm: { doc: "docs/research/batch6-oi-trend-confirm-prereg.md", sha256: "f654d0cabaeb371ee7ad19f857ad252f0b7590a8bdda910ee1609ed949ecfb8c" },
  or_squeeze_break: { doc: "docs/research/batch6-or-squeeze-break-prereg.md", sha256: "c9805fc2c1e46ba4623a3e87bd11e5de9dd1e33231d01311389c4e1befd5149e" },
});

test("batch 6: registered from 2026-12-01 on both sides, graded, a house run, a fingerprint, one bet with oi_coil_break, pages pinned", () => {
  for (const [axis, { doc, sha256 }] of Object.entries(PAGES)) {
    const reg = REGISTERED_READS.find((r) => r.axis === axis);
    assert.ok(reg, `${axis} is registered`);
    assert.equal(reg.registeredAt, "2026-12-01T00:00:00Z");
    assert.equal(reg.doc, doc);
    assert.ok(reg.holdout && reg.gradedExit && !reg.paperWallet && reg.side === "BOTH");
    assert.ok(AXES.some((a) => a.name === axis) && axis in EXPLORER_GENS && GRADED_EXIT_AXES.includes(axis), `${axis} is on the scoreboard`);
    assert.ok(HOUSE_PAPER_IDS[axis], `${axis} has a house paper run`);
    assert.equal(READ_FINGERPRINTS[axis]?.at, "2026-11-30");
    assert.ok(OVERLAP_PAIRS.some((p) => p[0] === "oi_coil_break" && p[1] === axis), `oi_coil_break × ${axis} is one bet`);
    const page = readFileSync(new URL(`../../${doc}`, import.meta.url), "utf8");
    const above = page.slice(0, page.indexOf("## Results"));
    assert.equal(createHash("sha256").update(above).digest("hex"), sha256, `${doc} changed above Results`);
    assert.match(above, /Signed by borst 2026-11-30/);
    assert.match(above, /Out-of-sample events start at 2026-12-01T00:00:00Z/);
  }
});

test("batch 6: the four killed drafts stay killed (not on the scoreboard, not registered, pages say so)", () => {
  for (const [axis, slug] of [["eth_lead_lag", "eth-lead-lag"], ["alt_solo_spike_fade", "alt-solo-spike-fade"], ["volume_climax_fade", "volume-climax-fade"], ["funding_flip", "funding-flip"]]) {
    assert.ok(!AXES.some((a) => a.name === axis) && !REGISTERED_READS.some((r) => r.axis === axis), `${axis} was killed`);
    assert.match(readFileSync(new URL(`../../docs/research/batch6-${slug}-prereg.md`, import.meta.url), "utf8"), /KILLED by borst 2026-11-30 · never registered/);
  }
});

const H = 3600000;
const T0 = Date.UTC(2026, 6, 1); // a UTC midnight

// ── hand-built tapes ──────────────────────────────────────────────────────────────────────────────
// A candle tape with a small deterministic wiggle (so ranks aren't flat), `n` hours from T0.
function tape(n, { base = 100, amp = 0.002, vol = 100, f = () => null } = {}) {
  const out = [];
  let px = base;
  for (let i = 0; i < n; i++) {
    const w = Math.sin(i * 1.7) * amp * (1 + (i % 7) / 7);
    const o = px, c = px * (1 + w);
    const bar = { t: T0 + i * H, o, h: Math.max(o, c) * 1.0005, l: Math.min(o, c) * 0.9995, c, v: vol };
    Object.assign(bar, f(i, bar) || {});
    out.push(bar);
    px = bar.c;
  }
  return out;
}
// Lookahead guard: events decided before `cut` must not change when every bar from `cut` on is replaced.
function noLookahead(gen, mk, ctxOf = () => ({})) {
  const full = mk(false), poisoned = mk(true);
  const a = gen(full, null, ctxOf(false)), b = gen(poisoned, null, ctxOf(true));
  const cut = T0 + 600 * H;
  assert.deepEqual(a.filter((e) => e.t <= cut), b.filter((e) => e.t <= cut));
}
const poison = (rows, from = 600) => rows.map((r, i) => (i > from ? { ...r, c: r.c * 3, h: r.h * 3, l: r.l * 3, o: r.o * 3, price: (r.price || 0) * 3, oi: (r.oi || 0) * 5, funding: -(r.funding || 0), v: (r.v || 0) * 9 } : r));

function oiTape(n, f) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const w = Math.sin(i * 1.3) * 0.004;
    const row = { t: T0 + i * H + 5000, price: 100 * (1 + w), oi: 1000 * (1 + Math.sin(i * 0.7) * 0.005), funding: 0.0001 * (1 + Math.sin(i * 0.37)) };
    out.push({ ...row, ...(f(i, row) || {}) });
  }
  return out;
}

test("B oi_trend_confirm: a strong 24h move on rising OI and calm funding is followed; falling OI never fires", () => {
  const at = 700;
  const up = (i) => (i > at - 24 && i <= at ? { price: 100 * (1 + 0.08 * (i - (at - 24)) / 24), oi: 1000 * (1 + 0.06 * (i - (at - 24)) / 24), funding: 0.00005 } : null);
  const ev = oiTrendConfirmEvents({ coin: "ETH", oiHist: oiTape(800, up) });
  assert.ok(ev.some((e) => e.side === "LONG" && e.t <= T0 + at * H + 5000 && e.t > T0 + (at - 24) * H), JSON.stringify(ev));
  const fall = (i) => (i > at - 24 && i <= at ? { price: 100 * (1 + 0.08 * (i - (at - 24)) / 24), oi: 1000 * (1 - 0.06 * (i - (at - 24)) / 24) } : null);
  assert.ok(!oiTrendConfirmEvents({ coin: "ETH", oiHist: oiTape(800, fall) }).some((e) => e.t > T0 + (at - 24) * H && e.t <= T0 + at * H + 5000));
  noLookahead(oiTrendConfirmEvents, (p) => ({ coin: "ETH", oiHist: p ? poison(oiTape(800, up)) : oiTape(800, up) }));
});

test("F or_squeeze_break: a tight opening range broken later that day is followed once; a wide one is not", () => {
  const days = 34, n = days * 24;
  // wide opening ranges every day but the last, which is tight and breaks up at 09:00
  const f = (i) => {
    const d = Math.floor(i / 24), hh = i % 24, last = d === days - 1;
    if (hh < 4) return last ? { o: 100, c: 100.02, h: 100.05, l: 99.98 } : { o: 100, c: 100, h: 101 + (d % 5) * 0.1, l: 99 };
    if (last && hh === 9) return { o: 100, c: 100.4, h: 100.45, l: 99.99 };
    return { o: 100, c: 100, h: 100.01, l: 99.99 };
  };
  const cs = tape(n, { f });
  const ev = orSqueezeBreakEvents({ coin: "BNB", candleHist: cs });
  assert.deepEqual(ev.map((e) => [e.t, e.side]), [[T0 + ((days - 1) * 24 + 10) * H, "LONG"]]);
});
