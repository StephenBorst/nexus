import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { READING_W, TERMINAL_W, readingShell, terminalStrip } from "./pageShell.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("two widths, always centered and never shrink-to-fit", () => {
  assert.equal(READING_W, 960);
  assert.equal(TERMINAL_W, 1400);
  for (const s of [readingShell(false), readingShell(true), terminalStrip(false), terminalStrip(true)]) {
    assert.equal(s.margin, "0 auto");
    assert.equal(s.width, "100%");
    assert.equal(s.boxSizing, "border-box");
  }
  assert.equal(readingShell(false, { top: 8 }).padding, "8px 24px 0px");
  assert.equal(readingShell(true).padding, "0px 16px 0px");
});

test("Spot, Feed and Proof wear the one reading shell; no page keeps its own width", () => {
  for (const f of ["pages/token/Index.tsx", "pages/feed/index.tsx", "pages/proof/index.tsx"]) {
    const s = src(f);
    assert.match(s, /readingShell\(/, f);
    assert.doesNotMatch(s, /maxWidth: (860|980|1200),/, `${f} keeps a private width`);
  }
});

test("Lab: Regime line and PAPER OPEN strip sit on the same rails as the header and body", () => {
  assert.match(src("pages/lab/RegimeLine.tsx"), /terminalStrip\(/);
  assert.match(src("pages/lab/PaperCoinChips.tsx"), /terminalStrip\(/);
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /TERMINAL_W/);
  assert.match(lab, /TERMINAL_COLUMNS/);
  assert.doesNotMatch(lab, /1440/);
});
