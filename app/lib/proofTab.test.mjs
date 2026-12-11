// The Lab's Proof tab (borst 2026-12-11): /proof's own page inside the Lab, replacing the Shelf tab. One page, not a copy:
// the same rows in the same order, a Direction filter that only drops rows, the headline + status line left out when it
// sits under the Lab's own status bar, and /proof itself untouched. Run: node --test app/lib/proofTab.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { readTableRows, sortRows, filterByDirection, readDirection, DIRECTION_FILTERS } from "./readTable.mjs";
import { DIRECTION_FILTERS as SHELF_DIRECTIONS } from "./strategyShelf.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (p) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// A board over every registered read, a few events each (some enough to show numbers, some not).
const reads = REGISTERED_READS.map((r, i) => ({
  axis: r.axis, stage: i % 5 === 0 ? "LEAD" : "REGISTERED", registeredAt: "2026-11-01T00:00:00Z", next: "mean R > 0",
  numbers: { events: 5 + (i * 7) % 40, meanR: ((i % 7) - 3) / 10, beatsRandomPct: 20 + (i * 11) % 70 }, gates: [], failing: [],
}));
const sc = { axes: reads.map((r) => ({ name: r.axis, label: r.axis, oos: { r: { hitRate: 40 + (r.numbers.events % 30), meanR: r.numbers.meanR } } })), pipeline: { reads, rules: { minEvents: 30, failEvents: 100 } } };
const rows = readTableRows(sc, {});

test("the direction filter only drops rows: the order stays the board's, and the pills partition every read", () => {
  assert.ok(rows.length >= 10, "a real board");
  assert.deepEqual(filterByDirection(rows, "all").map((r) => r.axis), rows.map((r) => r.axis), "All = every row, same order");
  assert.deepEqual(filterByDirection(rows, "nonsense").map((r) => r.axis), rows.map((r) => r.axis), "an unknown value drops nothing");
  const seen = [];
  for (const d of DIRECTION_FILTERS.filter((x) => x.id !== "all")) {
    const part = filterByDirection(rows, d.id);
    assert.ok(part.every((r) => readDirection(r.axis) === d.id), `${d.id}: only that side`);
    const order = part.map((r) => rows.findIndex((x) => x.axis === r.axis));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), `${d.id}: the board's relative order`);
    seen.push(...part.map((r) => r.axis));
  }
  assert.deepEqual([...seen].sort(), rows.map((r) => r.axis).sort(), "Long + Short + Both = every read, none twice");
  // it composes with a sort: the sorted order is kept inside a side
  const sorted = sortRows(rows, "winRate", "desc").map((r) => r.axis);
  const longSorted = filterByDirection(sortRows(rows, "winRate", "desc"), "LONG").map((r) => r.axis);
  assert.deepEqual(longSorted, sorted.filter((a) => readDirection(a) === "LONG"));
});

test("one copy of the direction rule: the Shelf (still on the Agent tab) reads the same pills", () => {
  assert.deepEqual(SHELF_DIRECTIONS, DIRECTION_FILTERS);
  assert.deepEqual(DIRECTION_FILTERS.map((d) => d.label), ["All", "Long", "Short", "Both"]);
  assert.match(code("lib/strategyShelf.mjs"), /readDirection\(row\.id\)/);
  assert.doesNotMatch(code("lib/strategyShelf.mjs"), /SIDE_BY_READ/, "the side map lives once, in readTable.mjs");
});

test("the Proof tab renders /proof's page, embedded; /proof itself renders it whole", () => {
  const lab = code("pages/lab/index.tsx");
  assert.match(lab, /<ProofPage embedded \/>/);
  assert.doesNotMatch(lab, /StrategyShelf|activeTab === "shelf"/, "the Shelf tab is gone from the Lab");
  const main = code("main.tsx");
  assert.match(main, /\{ index: true, element: <ProofPage \/> \}/, "the public route renders the page with no props");
  const page = code("pages/proof/index.tsx");
  assert.match(page, /\{!embedded && <FeaturedLead /, "no headline row under the Lab's own status bar");
  assert.equal((page.match(/<FeaturedLead /g) || []).length, 1, "the standalone page still has its headline");
  assert.equal((page.match(/<ReadTable /g) || []).length, 1, "one table, one order, both places");
  assert.match(page, /className="nx-sheen"/, "/proof keeps its sheen; the embedded page adds none");
  assert.match(page, /return embedded \? page : <div className="nx-sheen">/);
});

test("the table: the status line only when not embedded; the Direction pills on both layouts", () => {
  const t = code("pages/proof/ReadTable.tsx");
  assert.match(t, /\{!embedded && <div[^>]*>\{statusLine\(counts\)\}<\/div>\}/);
  assert.equal((t.match(/\{dirPills\}/g) || []).length, 2, "desktop toolbar + phone toolbar");
  assert.match(t, /DIRECTION_FILTERS\.map/);
  assert.doesNotMatch(t, /\b(rows|base)\.(filter|sort)\(/, "the rows are filtered and sorted through the rules file, not in place");
  assert.match(t, /filterByDirection\(sortRows\(/);
});

test("the status bar: 'Full record' opens the Proof tab inside the Lab, and is gone while it is open", () => {
  const bar = code("pages/lab/LabStatusBar.tsx");
  assert.match(bar, /onProof \? \(/, "on the Proof tab the line stays, the link has nothing left to open");
  assert.match(bar, /onOpenProof\(\)/);
  assert.match(bar, /to="\/lab\?tab=proof"/, "a real link too: new tab / no script lands on the Proof tab");
  assert.doesNotMatch(bar, /to="\/proof"/);
  assert.match(code("pages/lab/index.tsx"), /<LabStatusBar onProof=\{activeTab === "proof"\} onOpenProof=\{\(\) => setActiveTab\("proof"\)\} \/>/);
});
