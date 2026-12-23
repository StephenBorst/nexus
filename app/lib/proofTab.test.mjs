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
  assert.match(page, /\{!embedded && <FeaturedLead /, "no headline row under the Lab's own status bar");
  assert.equal((page.match(/<FeaturedLead /g) || []).length, 1, "the standalone page still has its headline");
  assert.equal((page.match(/<OpenBoard /g) || []).length, 1, "one table, one order, both places");
  assert.match(page, /className="nx-sheen"/, "/proof keeps its sheen; the embedded page adds none");
  assert.match(page, /return embedded \? page : <div className="nx-sheen">/);
});

test("the status bar: 'Full record' opens the Proof tab inside the Lab, and is gone while it is open", () => {
  const bar = code("pages/lab/LabStatusBar.tsx");
  assert.match(bar, /\{isMobile && !onProof && link\}[\s\S]*\{!isMobile && !onProof && link\}/, "on the Proof tab the story stays, the link has nothing left to open");
  assert.match(bar, /onOpenProof\(\)/);
  assert.match(bar, /to=\{isMobile \? "\/proof" : "\/lab\?tab=proof"\}/, "a real link too: new tab / no script lands on the Proof tab (a phone has no Lab Proof tab: /proof)");
  assert.doesNotMatch(bar, /to="\/proof"/);
  assert.match(code("pages/lab/index.tsx"), /<LabStatusBar slim=\{mode === "tools" \|\| mode === "flow"\} onProof=\{activeTab === "proof"\} onOpenProof=\{\(\) => setActiveTab\("proof"\)\} \/>/);
});
