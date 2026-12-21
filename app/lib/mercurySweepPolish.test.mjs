// Mercury sweep polish (2026-12-20): header eye-line, OI table tracks + header ink, /proof density, Flow Map axis legibility + dot separation.
// Source-pin checks (the layout itself is eyeballed at 360px and 1440px). Run: node --test app/lib/mercurySweepPolish.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const header = src("../pages/lab/LabHeader.tsx");
const intel = src("../pages/intel/index.tsx");
const flow = src("../pages/lab/FlowMap.tsx");
const readTable = src("../pages/proof/ReadTable.tsx");
const proof = src("../pages/proof/index.tsx");

test("header: the 58px row and 59px tab box are unchanged; the label is lifted by bottom padding only", () => {
  assert.match(header, /height: inline \? 58 : undefined/);
  assert.match(header, /display: "inline-flex", alignItems: "center", height: 59, padding: "0 2px 4px"/);
  assert.match(header, /className=\{secondary \? undefined : "nx-labtab"\}/);
});

test("OI table: the two flexible tracks are tighter and the column heads use the fog ink", () => {
  const cols = (intel.match(/const TABLE_COLS = "([^"]+)"/) || [])[1];
  assert.ok(cols, "TABLE_COLS present");
  assert.ok(!/2fr/.test(cols) && !/minmax\(160px/.test(cols), "the wide tracks are gone");
  assert.equal(cols.replace(/minmax[(][^)]*[)]/g, "M").split(" ").length, 8, "still eight columns (TABLE_HEADS pins eight)");
  const heads = intel.slice(intel.indexOf("{TABLE_HEADS.map("), intel.indexOf("{TABLE_HEADS.map(") + 400);
  assert.match(heads, /color: C\.text\.fog/);
  assert.doesNotMatch(heads, /color: DIM/);
});

test("/proof: desktop top padding and table spacing are tighter; the phone layout keeps its values", () => {
  assert.match(proof, /\{ top: 24, bottom: 144 \} : \{ top: 24, bottom: 80 \}/);
  assert.match(readTable, /marginTop: isMobile \? 28 : 12/);
  assert.match(readTable, /padding: isMobile \? "12px 12px" : "6px 14px"/);
  assert.doesNotMatch(readTable, /nowrap.*single-line/, "no single-line row rewrite in this PR");
});

test("Flow Map: axis labels are white-alpha 0.62 at 9px; dots carry a dark separation ring on their true coordinates", () => {
  assert.match(flow, /const microFont = \{ fontFamily: MONO, fontSize: 9,/);
  assert.equal((flow.match(/fill=\{W\(0\.62\)\} style=\{microFont\}/g) || []).length, 4);
  assert.doesNotMatch(flow, /fill=\{W\(0\.4\)\} style=\{microFont\}/);
  assert.match(flow, /r=\{rSize \+ 0\.8\} fill="none" stroke=\{C\.canvas\}/);
  assert.match(flow, /<circle cx=\{px\} cy=\{py\} r=\{rSize\} fill=\{dotFill\}/, "the dot itself still sits at the data coordinate");
  assert.match(flow, /pw \/ 2 - 12/, "the 12px plot inset is untouched (shared scale)");
});
