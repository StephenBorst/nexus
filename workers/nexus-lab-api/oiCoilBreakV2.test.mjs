// oi_coil_break_v2 (docs/research/oi-coil-break-v2-prereg.md): oi_coil_break's rule with the 24h cooldown applied in
// the order the breaks happen. The point of the read is one property: the events up to any hour are the same whether or
// not later hours exist (prefix-stable), so the live brain, which holds only the hours up to now, trades exactly what the
// grader grades. Ticked hour by hour on seeded tapes: v2 holds; v1 (the frozen, untouched rule) doesn't on the same tape,
// the defect found 2026-12-12 on its house run's parity. Synthetic tapes only; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { oiCoilBreakEvents, oiCoilBreakV2Events, OI_COIL, OI_COIL_V2, EXPLORER_GENS } from "./explorerReads.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "../../app/lib/housePaper.mjs";
import { PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";
import { OVERLAP_PAIRS } from "./axisbt.mjs";

const H = 3600000, T0 = Date.UTC(2026, 6, 1);
const doc = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const AXIS = "oi_coil_break_v2";

// The seeded tape the fingerprints use (calm and busy stretches, OI drifting), cut to 1400 hours.
function tape(n, seed) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = 100, oi = 1000;
  const oiHist = [], candleHist = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    p *= 1 + (rnd() - 0.5) * 0.02 * (i % 300 < 60 ? 0.3 : 1.5);
    oi *= 1 + (rnd() - 0.5) * 0.03;
    candleHist.push({ t: T0 + i * H, o, h: Math.max(o, p) * (1 + rnd() * 0.006), l: Math.min(o, p) * (1 - rnd() * 0.006), c: p, v: 1 });
    oiHist.push({ t: T0 + i * H + 120000, price: p, oi, funding: 0 });
  }
  return { coin: "ETH", oiHist, candleHist };
}
// What the brain would fire: at :10 past every hour, the rule on only the OI rows and CLOSED candles recorded by then,
// keeping the events stamped in the hour up to that tick.
function liveFired(gen, cs, from) {
  const out = [];
  const end = cs.candleHist.at(-1).t + H;
  for (let C = from; C <= end; C += H) {
    const now = C + 10 * 60000;
    const seen = { ...cs, oiHist: cs.oiHist.filter((r) => r.t <= now), candleHist: cs.candleHist.filter((c) => c.t + H <= now) };
    for (const e of gen(seen)) if (e.t > now - H && e.t <= now) out.push(`${e.t}|${e.side}`);
  }
  return out;
}
const graded = (gen, cs, from) => gen(cs).filter((e) => e.t > from).map((e) => `${e.t}|${e.side}`);
const FROM = T0 + 400 * H; // past the 15-day history the coil needs

test("the settings are v1's, the same frozen object; v1's body is untouched", () => {
  assert.equal(OI_COIL_V2, OI_COIL);
  assert.ok(Object.isFrozen(OI_COIL));
  assert.deepEqual({ ...OI_COIL }, { windowH: 24, lookbackH: 720, flatPct: 0.3, oiBuild: 0.03, breakWithinH: 12, cooldownH: 24, minHistory: 360 });
  assert.equal(EXPLORER_GENS.oi_coil_break, oiCoilBreakEvents);
  assert.equal(EXPLORER_GENS[AXIS], oiCoilBreakV2Events);
});

test("v2 is prefix-stable: ticked hour by hour, the brain fires exactly the graded events, nothing else", () => {
  for (const seed of [1, 7, 11]) {
    const cs = tape(1400, seed);
    const want = graded(oiCoilBreakV2Events, cs, FROM);
    assert.ok(want.length >= 5, `seed ${seed}: the tape must make it fire`);
    assert.deepEqual(liveFired(oiCoilBreakV2Events, cs, FROM), want, `seed ${seed}`);
  }
});

test("v1 isn't, on the same tape: a coil still waiting to break erases an event that already fired (the defect)", () => {
  const cs = tape(1400, 7);
  const live = liveFired(oiCoilBreakEvents, cs, FROM), g = new Set(graded(oiCoilBreakEvents, cs, FROM));
  const erased = live.filter((k) => !g.has(k));
  assert.equal(erased.length, 2, "two events the brain fired that the grader later drops");
  for (const k of g) assert.ok(live.includes(k), "the grader never adds one, it only drops");
  // v2 on the same tape: the same number of events, decided by the break that came first
  assert.equal(graded(oiCoilBreakV2Events, cs, FROM).length, g.size);
});

test("one event per 24h, decided by the break that came first", () => {
  const cs = tape(1400, 7);
  const ev = oiCoilBreakV2Events(cs);
  for (let i = 1; i < ev.length; i++) assert.ok(ev[i].t > ev[i - 1].t, "in time order, never two at one candle");
  for (const e of ev) assert.ok(e.side === "LONG" || e.side === "SHORT");
  // no lookahead past the stamp: the rule on the data up to each event's stamp already fires it
  for (const e of ev.filter((x) => x.t > FROM)) {
    const seen = { ...cs, oiHist: cs.oiHist.filter((r) => r.t <= e.t), candleHist: cs.candleHist.filter((c) => c.t + H <= e.t) };
    assert.ok(oiCoilBreakV2Events(seen).some((x) => x.t === e.t && x.side === e.side), `fired by its own stamp ${new Date(e.t).toISOString()}`);
  }
});

test("registered beside v1: its page, holdout line, same bet in OVERLAP_PAIRS", () => {
  const r = REGISTERED_READS.find((x) => x.axis === AXIS);
  assert.ok(r, "registered");
  assert.equal(r.doc, "docs/research/oi-coil-break-v2-prereg.md");
  assert.equal(r.side, "BOTH");
  assert.equal(r.holdout, true);
  assert.equal(r.gradedExit, true);
  assert.equal(r.paperWallet, null);
  const pairs = OVERLAP_PAIRS.map((p) => p.join("×"));
  for (const p of ["oi_coil_break×oi_coil_break_v2", "oi_coil_break_v2×oi_trend_confirm", "oi_coil_break_v2×or_squeeze_break", "oi_coil_break_v2×disbelief_squeeze_long"]) assert.ok(pairs.includes(p), p);
  const page = doc(r.doc);
  assert.match(page, /`oiCoilBreakV2Events`/);
  assert.match(page, /\(settings `OI_COIL_V2`\s+= `OI_COIL`, the same frozen object\)/);
  assert.ok(page.includes("## Results\n\n(Append below. Never edit above this line.)"));
  // the v1 page is not touched by this read
  assert.ok(!doc("docs/research/oi-coil-break-prereg.md").includes("v2"));
});

test("its house run: the sha256 id, judged by its own page (the sfp_oi_trap page's rules, rule 3's date moved)", () => {
  const id = "0x" + createHash("sha256").update(`nexus/house-paper/v1/${AXIS}`).digest("hex").slice(0, 40);
  assert.equal(HOUSE_PAPER_IDS[AXIS], id);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], undefined);
  const page = doc("docs/research/paper-judgment-house-run-oi-coil-break-v2.md");
  const rulesOf = (d) => d.slice(d.indexOf("## The rules"), d.indexOf("## Results"));
  const sfp = doc("docs/research/paper-judgment-house-run-sfp-oi-trap.md");
  assert.equal(rulesOf(page), rulesOf(sfp).replace("later than 2026-12-09T00:00:00Z", "later than 2026-12-12T00:00:00Z"));
  const rows = [...page.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \|/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [[AXIS, id]]);
  assert.match(page, /\*\*Signature: pending\.\*\*/);
  const rule = PAPER_JUDGMENTS[AXIS];
  assert.ok(rule, "a code entry for the run");
  assert.equal(rule.doc, "docs/research/paper-judgment-house-run-oi-coil-break-v2.md");
  assert.equal(rule.signedAt, "2026-12-12T00:00:00Z", "the reset cut-off is the page's date");
  assert.equal(rule.wallet, id);
  assert.equal(rule.feeBps, 2.5);
  assert.equal(rule.trades, 30);
  // the page names the fingerprint it was written against
  assert.match(page, /82 events, sha256\s+`6febf1ef2cdc5dde9c6317fa5a118582360243d1877788743535433a60378897`/);
});

// Signed by borst in session 2026-12-12 UTC ("Signed"): both pages are pinned above Results from here on.
const SIGNED = Object.freeze({
  prereg: "1a74685760c312d71ab01d0edec8e3f39be977e80f3a1570db9b6e3d06093498",
  judgment: "f22c6c59e517ba9b54fcb2785ec28fa4913d857283e8aee19077ec9f4d5b7047",
});
const aboveResults = (s) => s.slice(0, s.indexOf("## Results"));
const sha = (s) => createHash("sha256").update(s).digest("hex");

test("signed: the registration page is pinned above Results, signature + counted start recorded", () => {
  const page = doc("docs/research/oi-coil-break-v2-prereg.md");
  const above = aboveResults(page);
  assert.equal(sha(above), SIGNED.prereg, "oi-coil-break-v2-prereg.md changed above Results");
  assert.match(above, /Signed by borst in session on 2026-12-12/);
  assert.match(above, /Out-of-sample events start at 2026-12-13T00:00:00Z/);
  assert.doesNotMatch(above, /UNSIGNED/);
  assert.match(page.slice(page.indexOf("## Results")), /Signed by borst in session on 2026-12-12 UTC \("Signed"\)/);
  assert.equal(REGISTERED_READS.find((r) => r.axis === AXIS)?.registeredAt, "2026-12-13T00:00:00Z");
});

test("signed: the judgment page is pinned above Results, the signature recorded under it, the run wired", () => {
  const page = doc("docs/research/paper-judgment-house-run-oi-coil-break-v2.md");
  assert.equal(sha(aboveResults(page)), SIGNED.judgment, "paper-judgment-house-run-oi-coil-break-v2.md changed above Results");
  // The opening still says "Signature: pending": it is frozen at drafting; the signature lives under Results.
  assert.match(page.slice(page.indexOf("## Results")), /Signed by borst on 2026-12-12 \("Signed"\)/);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], undefined);
  assert.equal(PAPER_JUDGMENTS[AXIS]?.signature, "signed");
});
