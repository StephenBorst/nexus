// Batch-11 explorer DRAFTS (docs/research/batch11-basis-relative-fade-prereg.md). The first batch drafted under the signed
// pre-registration template. Drafts stay off the scoreboard and nothing trades them; only the count-only power check runs
// them. Run: node --test workers/nexus-lab-api/explorerDrafts11.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFT_GENS_11, DRAFT_READS_11, BATCH11 } from "./explorerDrafts11.mjs";
import { AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

test("drafts are not graded: off the scoreboard, unregistered, and nothing else imports them", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_11)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "./relativeReversal.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs", "./basisRelativeFade.mjs", "./parityEvents.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /(from|import\()\s*["'][^"']*explorerDrafts11/, `${f} must not import the drafts`);
  }
  // basis_relative_fade was signed (PR #764) and moved to basisRelativeFade.mjs; its tests moved with it
  assert.deepEqual(DRAFT_READS_11.map((r) => r.name), ["relative_oi_breakout", "relative_strength_pullback"]);
});

test("the numbers on the page are the numbers in the code", () => {
  assert.deepEqual({ ...BATCH11 }, {
    lookbackH: 720, minHistory: 360, cooldownH: 24,
    oiMinGroup: 8, oiMoveLo: 0.10, oiMoveHi: 0.90, oiBuild: 0.80,
    rsMinGroup: 8, rsLead: 0.85, rsDip: 0.25,
  });
});
