// The pages the retired rules were signed on stay exactly as signed, and the stage snapshot is frozen as it last stood
// (borst 2026-12-23, docs/research/open-testing-2026-12-23.md). History, not rules: no code reads any of it.
// The signed judgment pages are pinned in paperJudge.test.mjs; each registration's page in its own read's test.
// Run: node --test app/lib/signedPages.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const page = (p) => readFileSync(new URL(`../../docs/research/${p}`, import.meta.url), "utf8");
const sha = (t) => createHash("sha256").update(t).digest("hex");

test("the badge bar and the frozen stage bars: unedited above Results", () => {
  for (const [doc, want] of [
    ["badge-bar-v2.md", "2e1cd891abfa61654e1e1a4d1419ff65cb62ddf3da23ac9b8fcc2b61e753c269"],
    ["pipeline-bars-freeze.md", "b2ce0bdf15cd0add3cdedcb951ea9a521d0d5cfd4b026af7a06d83b296c6367f"],
  ]) {
    const p = page(doc);
    assert.equal(sha(p.slice(0, p.indexOf("## Results"))), want, `${doc} changed above Results`);
  }
});

test("pipeline-stages.json is the final snapshot: nothing writes it again", () => {
  assert.equal(sha(page("pipeline-stages.json")), "a216d3808f1c847ff30a861f8a9da6f65ab2727a98d8544926ac3be0eb9bdd49", "frozen 2026-12-23: a new read is not added here");
});
