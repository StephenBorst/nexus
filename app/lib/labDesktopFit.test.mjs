// The Lab at 1440×900 (borst 2026-12-11, PR C): one header row on desktop, the Wire's four chips on one row, Hero Table
// rows that don't waste height. Measured with Playwright at 1440 / 1280 / 1024 / 800 / 360 (no sideways scroll on Runs,
// Flow, Proof, Smart Money or the Thesis Engine); these pins keep the choices that got it there. A phone is untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TERMINAL_COLUMNS } from "./pageShell.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const lab = read("../pages/lab/index.tsx");
const header = read("../pages/lab/LabHeader.tsx");
const hero = read("../pages/lab/HeroTable.tsx");
const wire = read("../pages/lab/TheWire.tsx");

test("desktop: the mode tabs ride the title's row; a phone keeps them on their own row", () => {
  assert.match(lab, /tabs=\{isMobile \? undefined : modeRow\} \/>/);
  assert.match(lab, /\{isMobile && modeRow\}/);
  assert.match(lab, /\{isMobile && statsRow\}/);
  // the account numbers get their own strip under the header on desktop, never dropped
  assert.match(lab, /\{!isMobile && statsRow && \(/);
  // the tabs inside the title row drop their own inset; the active underline still sits on the header's rule
  assert.match(header, /padding: inline \? 0 : "0 20px", marginBottom: -1/);
  assert.match(header, /const inline = !isMobile && !!tabs;/);
});

test("the Wire's rail fits its four filter chips on one row at 1440", () => {
  assert.equal(TERMINAL_COLUMNS, "clamp(272px, 23vw, 336px) minmax(0, 1fr)");
  assert.match(wire, /padding: isMobile \? "6px 12px" : "6px 10px"/);
  assert.match(wire, /gap: isMobile \? "0 8px" : "0 6px"/);
});

test("Hero Table rows: the action column is its button's width, the engine name one line on desktop", () => {
  const grid = hero.match(/const GRID = "([^"]+)"/)?.[1] ?? "";
  assert.ok(grid.trim().endsWith(" auto"), `last column should be auto, got: ${grid}`);
  assert.doesNotMatch(grid, /minmax\(150px, auto\)/);
  assert.match(hero, /title=\{r\.engine\}[^>]*textOverflow: "ellipsis", whiteSpace: "nowrap"/);
});
