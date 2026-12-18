// Batch-11 explorer DRAFTS (docs/research/batch11-basis-relative-fade-prereg.md). The first batch drafted under the signed
// pre-registration template. Drafts stay off the scoreboard and nothing trades them; only the count-only power check runs
// them. Run: node --test workers/nexus-lab-api/explorerDrafts11.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFT_GENS_11, DRAFT_READS_11, BATCH11, batch11Context, basisRelativeFadeEvents } from "./explorerDrafts11.mjs";
import { AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

test("drafts are not graded: off the scoreboard, unregistered, and nothing else imports them", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_11)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "./relativeReversal.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /explorerDrafts11/, `${f} must not import the drafts`);
  }
  assert.deepEqual(DRAFT_READS_11.map((r) => r.name), ["basis_relative_fade", "relative_oi_breakout", "relative_strength_pullback"]);
});

test("the numbers on the page are the numbers in the code", () => {
  assert.deepEqual({ ...BATCH11 }, {
    lookbackH: 720, minHistory: 360, cooldownH: 24,
    basisMinGroup: 7, basisLo: 0.03, basisHi: 0.97,
    oiMinGroup: 8, oiMoveLo: 0.10, oiMoveHi: 0.90, oiBuild: 0.80,
    rsMinGroup: 8, rsLead: 0.85, rsDip: 0.25,
  });
});

// Synthetic tapes only (no network, no recorded price): 9 basket coins with a basis that wiggles; one coin's basis
// gaps far under / over the group at set hours.
const H = 3600000, T0 = Date.UTC(2026, 0, 1);
const COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "AVAX", "LINK", "HYPE"];
function tapes(bump = () => 0) {
  return COINS.map((coin, k) => ({
    coin,
    basisHist: Array.from({ length: 1200 }, (_, i) => ({ t: T0 + i * H + 60000, basisPct: -0.05 + 0.01 * Math.sin(i / 7 + k) + (coin === "SOL" ? bump(i) : 0) })),
  }));
}

test("basis_relative_fade: fires both sides on its own tails, stamped at the row time, 24h apart", () => {
  const sets = tapes((i) => (i === 700 ? -0.5 : i === 900 ? 0.5 : 0));
  const ev = basisRelativeFadeEvents(sets.find((s) => s.coin === "SOL"), null, { b11: batch11Context(sets) });
  const at = (i) => ev.find((e) => e.t === T0 + i * H + 60000);
  assert.equal(at(700)?.side, "LONG");
  assert.equal(at(900)?.side, "SHORT");
  for (let k = 1; k < ev.length; k++) assert.ok(ev[k].t - ev[k - 1].t >= 24 * H - 60000);
  assert.ok(ev.every((e) => e.t >= T0 + 360 * H));
});

test("a falling market alone moves nothing: the group median takes it out", () => {
  const flat = tapes(), shifted = tapes().map((s) => ({ ...s, basisHist: s.basisHist.map((p, i) => ({ ...p, basisPct: p.basisPct - i * 0.001 })) }));
  const a = basisRelativeFadeEvents(flat[2], null, { b11: batch11Context(flat) });
  const b = basisRelativeFadeEvents(shifted[2], null, { b11: batch11Context(shifted) });
  assert.deepEqual(a, b);
});

test("no group context or too few coins = no events, never a fallback", () => {
  const sets = tapes();
  assert.deepEqual(basisRelativeFadeEvents(sets[0], null, {}), []);
  const few = sets.slice(0, BATCH11.basisMinGroup - 1);
  assert.deepEqual(basisRelativeFadeEvents(few[0], null, { b11: batch11Context(few) }), []);
});
