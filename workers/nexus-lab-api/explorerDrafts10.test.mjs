// Batch-10 explorer DRAFTS (docs/research/batch10-relative-reversal-prereg.md). Settled 2026-12-18: relative_reversal
// signed and moved to relativeReversal.mjs (its tests moved to relativeReversal.test.mjs). A new draft here stays off the
// scoreboard. Run: node --test workers/nexus-lab-api/explorerDrafts10.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFT_GENS_10, DRAFT_READS_10 } from "./explorerDrafts10.mjs";
import { AXES } from "./axisbt.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

test("drafts are not graded: off the scoreboard, unregistered, and nothing else imports them", () => {
  const graded = new Set(AXES.map((a) => a.name)), registered = new Set(REGISTERED_READS.map((r) => r.axis));
  for (const n of Object.keys(DRAFT_GENS_10)) {
    assert.ok(!graded.has(n), `${n} is on the scoreboard before it is registered`);
    assert.ok(!registered.has(n), `${n} is registered: move it out of the drafts file in the registration PR`);
  }
  for (const f of ["./axisbt.mjs", "./index.js", "./explorerReads.mjs", "./relativeReversal.mjs", "../nexus-agent-brain/index.js", "../nexus-agent-brain/logic.mjs", "../nexus-agent-exec/index.js", "./registeredReadLive.mjs"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /explorerDrafts10/, `${f} must not import the drafts`);
  }
  assert.deepEqual(DRAFT_READS_10.map((r) => r.name), []); // batch 10 settled 2026-12-18: relative_reversal signed
});
