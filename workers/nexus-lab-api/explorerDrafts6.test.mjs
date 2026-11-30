// Batch-6 explorer DRAFTS (docs/research/explorer-drafts-6.md + one batch6-*-prereg.md page a read, all UNSIGNED).
// Run: node --test workers/nexus-lab-api/explorerDrafts6.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  DRAFT_GENS_6, DRAFT_READS_6, altSoloSpikeFadeEvents, oiTrendConfirmEvents, volumeClimaxFadeEvents, fundingFlipEvents,
  ethLeadLagEvents, orSqueezeBreakEvents,
} from "./explorerDrafts6.mjs";
import { AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { EXPLORER_GENS } from "./explorerReads.mjs";

const H = 3600000;
const T0 = Date.UTC(2026, 6, 1); // a UTC midnight

test("drafts are not graded: off the scoreboard, unregistered, and nothing else imports them", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_6)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
    assert.ok(!(n in EXPLORER_GENS), `${n} is in explorerReads before it is signed`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /explorerDrafts6/, `${f} must not import the drafts`);
  }
});

test("every draft has its own unsigned pre-registration page", () => {
  for (const r of DRAFT_READS_6) {
    const p = new URL(`../../${r.doc}`, import.meta.url);
    assert.ok(existsSync(p), `${r.doc} is missing`);
    const txt = readFileSync(p, "utf8");
    assert.match(txt, /DRAFT · not registered · unsigned/, `${r.doc} must say it is an unsigned draft`);
    assert.match(txt, new RegExp("`" + r.name + "`"), `${r.doc} must name the read`);
    assert.match(txt, /^## Results$/m);
  }
});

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
const hourMap = (cs) => new Map(cs.map((c) => [Math.floor(c.t / H), c]));
// Lookahead guard: events decided before `cut` must not change when every bar from `cut` on is replaced.
function noLookahead(gen, mk, ctxOf = () => ({})) {
  const full = mk(false), poisoned = mk(true);
  const a = gen(full, null, ctxOf(false)), b = gen(poisoned, null, ctxOf(true));
  const cut = T0 + 600 * H;
  assert.deepEqual(a.filter((e) => e.t <= cut), b.filter((e) => e.t <= cut));
}
const poison = (rows, from = 600) => rows.map((r, i) => (i > from ? { ...r, c: r.c * 3, h: r.h * 3, l: r.l * 3, o: r.o * 3, price: (r.price || 0) * 3, oi: (r.oi || 0) * 5, funding: -(r.funding || 0), v: (r.v || 0) * 9 } : r));

test("A alt_solo_spike_fade: a lone spike on a quiet BTC hour is faded; a spike while BTC moves is not", () => {
  const n = 800, spikeAt = 700;
  const alt = tape(n, { f: (i, b) => (i === spikeAt ? { c: b.o * 1.06, h: b.o * 1.061 } : null) });
  const btcQuiet = tape(n, { amp: 0.002 });
  const ev = altSoloSpikeFadeEvents({ coin: "SOL", candleHist: alt }, null, { btcCandles: hourMap(btcQuiet) });
  assert.ok(ev.some((e) => e.t === T0 + (spikeAt + 1) * H && e.side === "SHORT"), JSON.stringify(ev));
  const btcLoud = tape(n, { f: (i, b) => (i === spikeAt ? { c: b.o * 1.05, h: b.o * 1.051 } : null) });
  const ev2 = altSoloSpikeFadeEvents({ coin: "SOL", candleHist: alt }, null, { btcCandles: hourMap(btcLoud) });
  assert.ok(!ev2.some((e) => e.t === T0 + (spikeAt + 1) * H));
  assert.deepEqual(altSoloSpikeFadeEvents({ coin: "BTC", candleHist: alt }, null, { btcCandles: hourMap(btcQuiet) }), []);
  noLookahead(altSoloSpikeFadeEvents, (p) => ({ coin: "SOL", candleHist: p ? poison(alt) : alt }), (p) => ({ btcCandles: hourMap(p ? poison(btcQuiet) : btcQuiet) }));
});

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
  const up = (i, r) => (i > at - 24 && i <= at ? { price: 100 * (1 + 0.08 * (i - (at - 24)) / 24), oi: 1000 * (1 + 0.06 * (i - (at - 24)) / 24), funding: 0.00005 } : null);
  const ev = oiTrendConfirmEvents({ coin: "ETH", oiHist: oiTape(800, up) });
  assert.ok(ev.some((e) => e.side === "LONG" && e.t <= T0 + at * H + 5000 && e.t > T0 + (at - 24) * H), JSON.stringify(ev));
  const fall = (i, r) => (i > at - 24 && i <= at ? { price: 100 * (1 + 0.08 * (i - (at - 24)) / 24), oi: 1000 * (1 - 0.06 * (i - (at - 24)) / 24) } : null);
  assert.ok(!oiTrendConfirmEvents({ coin: "ETH", oiHist: oiTape(800, fall) }).some((e) => e.t > T0 + (at - 24) * H && e.t <= T0 + at * H + 5000));
  noLookahead(oiTrendConfirmEvents, (p) => ({ coin: "ETH", oiHist: p ? poison(oiTape(800, up)) : oiTape(800, up) }));
});

test("C volume_climax_fade: a run, then a new high on 3x volume that closes in its bottom third, is faded", () => {
  const at = 700;
  const f = (i, b) => {
    if (i > at - 25 && i < at) return { c: b.o * 1.004, h: b.o * 1.0045, l: b.o * 0.9998 };
    if (i === at) { const o = b.o; return { h: o * 1.03, l: o * 0.995, c: o * 0.997, v: 1000 }; }
    return null;
  };
  const cs = tape(800, { f });
  const ev = volumeClimaxFadeEvents({ coin: "DOGE", candleHist: cs });
  assert.ok(ev.some((e) => e.t === T0 + (at + 1) * H && e.side === "SHORT"), JSON.stringify(ev));
  const weak = tape(800, { f: (i, b) => (i === at ? { ...f(i, b), v: 150 } : f(i, b)) });
  assert.ok(!volumeClimaxFadeEvents({ coin: "DOGE", candleHist: weak }).some((e) => e.t === T0 + (at + 1) * H));
  noLookahead(volumeClimaxFadeEvents, (p) => ({ coin: "DOGE", candleHist: p ? poison(cs) : cs }));
});

test("D funding_flip: the first negative print after three positive days goes LONG; a choppy stretch does not", () => {
  const at = 500;
  const rows = oiTape(800, (i) => ({ funding: i < at ? 0.0001 : -0.00005 }));
  const ev = fundingFlipEvents({ coin: "XRP", oiHist: rows });
  assert.deepEqual(ev.filter((e) => e.t <= T0 + 700 * H).map((e) => [e.t, e.side]), [[T0 + at * H + 5000, "LONG"]]);
  const chop = oiTape(800, (i) => ({ funding: i % 3 === 0 ? -0.00002 : 0.0001 }));
  assert.equal(fundingFlipEvents({ coin: "XRP", oiHist: chop }).length, 0);
  noLookahead(fundingFlipEvents, (p) => ({ coin: "XRP", oiHist: p ? poison(rows) : rows }));
});

test("E eth_lead_lag: an ETH impulse on a quiet BTC hour drags a lagging alt; never on a BTC impulse hour", () => {
  const at = 700;
  const eth = tape(800, { f: (i, b) => (i === at ? { c: b.o * 1.04, h: b.o * 1.041 } : null) });
  const btcQuiet = tape(800), alt = tape(800);
  const ctx = { ethCandles: hourMap(eth), btcCandles: hourMap(btcQuiet) };
  assert.ok(ethLeadLagEvents({ coin: "ARB", candleHist: alt }, null, ctx).some((e) => e.t === T0 + (at + 1) * H && e.side === "LONG"));
  const btcLoud = tape(800, { f: (i, b) => (i === at ? { c: b.o * 1.03, h: b.o * 1.031 } : null) });
  assert.ok(!ethLeadLagEvents({ coin: "ARB", candleHist: alt }, null, { ...ctx, btcCandles: hourMap(btcLoud) }).some((e) => e.t === T0 + (at + 1) * H));
  for (const coin of ["BTC", "ETH"]) assert.deepEqual(ethLeadLagEvents({ coin, candleHist: alt }, null, ctx), []);
  noLookahead(ethLeadLagEvents, (p) => ({ coin: "ARB", candleHist: p ? poison(alt) : alt }), (p) => ({ ethCandles: hourMap(p ? poison(eth) : eth), btcCandles: hourMap(p ? poison(btcQuiet) : btcQuiet) }));
});

test("F or_squeeze_break: a tight opening range broken later that day is followed once; a wide one is not", () => {
  const days = 34, n = days * 24;
  // wide opening ranges every day but the last, which is tight and breaks up at 09:00
  const f = (i, b) => {
    const d = Math.floor(i / 24), hh = i % 24, last = d === days - 1;
    if (hh < 4) return last ? { o: 100, c: 100.02, h: 100.05, l: 99.98 } : { o: 100, c: 100, h: 101 + (d % 5) * 0.1, l: 99 };
    if (last && hh === 9) return { o: 100, c: 100.4, h: 100.45, l: 99.99 };
    return { o: 100, c: 100, h: 100.01, l: 99.99 };
  };
  const cs = tape(n, { f });
  const ev = orSqueezeBreakEvents({ coin: "BNB", candleHist: cs });
  assert.deepEqual(ev.map((e) => [e.t, e.side]), [[T0 + ((days - 1) * 24 + 10) * H, "LONG"]]);
});
