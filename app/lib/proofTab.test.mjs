// The Lab's Proof tab (borst 2026-12-11): /proof's own page inside the Lab, replacing the Shelf tab. One page, not a copy:
// the same rows in the same order, the headline left out when it
// sits under the Lab's own status bar, and /proof itself untouched. Run: node --test app/lib/proofTab.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("the Proof tab renders /proof's page, embedded; /proof itself renders it whole", () => {
  const lab = code("pages/lab/index.tsx");
  assert.match(lab, /<ProofPage embedded \/>/);
  assert.doesNotMatch(lab, /StrategyShelf|activeTab === "shelf"/, "the Shelf tab is gone from the Lab");
  const main = code("main.tsx");
  assert.match(main, /\{ index: true, element: <ProofPage \/> \}/, "the public route renders the page with no props");
  const page = code("pages/proof/index.tsx");
  assert.doesNotMatch(page, /FeaturedLead|FamilyRadar/, "no story header or family radar");
  assert.match(page, /Strategies, on paper, in public/);
  assert.match(page, /<ReadTable [^>]*titled=\{embedded\}/, "one intro, never two: /proof's header or the table's own title");
  assert.equal((page.match(/<ReadTable /g) || []).length, 1, "one table, one order, both places");
  assert.doesNotMatch(page, /OpenBoard|First30/, "the open board left Proof (2026-12-22)");
  assert.match(page, /className="nx-sheen"/, "/proof keeps its sheen; the embedded page adds none");
  assert.match(page, /return embedded \? page : <div className="nx-sheen">/);
});

test("no story bar over the Lab; definitions are a quiet link to /proof (2026-12-22)", () => {
  const lab = code("pages/lab/index.tsx");
  assert.doesNotMatch(lab, /LabStatusBar/);
  assert.match(lab, /<Link to="\/proof"[^>]*>Definitions<\/Link>/);
});
