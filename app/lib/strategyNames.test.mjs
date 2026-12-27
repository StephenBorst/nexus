import test from "node:test";
import assert from "node:assert/strict";
import { shortName, SHORT_NAME_MAX, formatTradeStrategy } from "./strategyNames.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

test("every registered strategy has its own short name, and it fits a phone row", () => {
  const names = REGISTERED_READS.map((r) => shortName(r.axis, "MISSING"));
  for (const [i, n] of names.entries()) {
    assert.notEqual(n, "MISSING", `${REGISTERED_READS[i].axis} needs a line in strategyNames.mjs`);
    assert.ok(n.length <= SHORT_NAME_MAX, n);
    assert.doesNotMatch(n, /_|[:,.]$|edge|proven/i, n);
  }
  assert.equal(new Set(names).size, names.length, "two strategies never share a name");
  assert.equal(shortName("someone_new", "Its full label"), "Its full label");
  assert.equal(shortName("toString"), "toString", "own keys only");
});

test("formatTradeStrategy formats raw BASIS_FADE / SWING trade tags into plain English", () => {
  assert.equal(formatTradeStrategy("BASIS_FADE"), "Basis fade");
  assert.equal(formatTradeStrategy("SWING · BASIS_FADE"), "Swing · Basis fade");
  assert.equal(formatTradeStrategy("DAY · CONFLUENCE"), "Day · Confluence");
  assert.equal(formatTradeStrategy("FUNDING_ONLY"), "Funding");
  assert.equal(formatTradeStrategy("oi_div_reversal_4h"), "OI divergence 4h");
  assert.equal(formatTradeStrategy(null), "—");
  assert.equal(formatTradeStrategy(""), "—");
});
