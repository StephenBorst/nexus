import test from "node:test";
import assert from "node:assert/strict";
import { shortName, SHORT_NAME_MAX } from "./strategyNames.mjs";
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
