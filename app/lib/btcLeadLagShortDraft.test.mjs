// btc_lead_lag_short is a DRAFT pre-registration (borst 2026-12-05, "draft Move A … so I can review and sign it"). Until
// borst signs the page and a separate registration PR wires it, nothing may register, grade or trade it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const page = readFileSync(new URL("../../docs/research/btc-lead-lag-short-prereg.md", import.meta.url), "utf8");

test("the page is an unsigned draft, and says what the side split is", () => {
  assert.match(page, /^# btc_lead_lag_short · one-sided read \(DRAFT, unsigned\)/);
  assert.match(page, /## Sign-off\n\n_Unsigned draft\._/);
  assert.match(page, /Most of the gap between the sides is the market, not the read\./, "the honest reading leads");
  assert.match(page, /These numbers were read by outcome\.\*\* So none of them counts\./);
  assert.match(page, /A directional variant to test forward/, "framed as a variant to test, borst 2026-12-05");
  assert.match(page, /It is NOT a finding that the long side is broken\./);
});

test("nothing registers, grades or trades it before it is signed", () => {
  assert.equal(REGISTERED_READS.some((r) => r.axis === "btc_lead_lag_short"), false, "not in the registry");
  const reads = readFileSync(new URL("../../workers/nexus-lab-api/explorerReads.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(reads, /btcLeadLagShort|btc_lead_lag_short/, "no body yet");
  const stages = readFileSync(new URL("../../docs/research/pipeline-stages.json", import.meta.url), "utf8");
  assert.doesNotMatch(stages, /btc_lead_lag_short/);
});
