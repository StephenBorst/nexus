// Layout polish 2026-12-06 (display only): the legend is a toggle closed by default, the projection header can't collide with
// its chips, the Intel flag badge uses short words and stays inside its cell, "More" is a KPI strip + two columns, and the
// carry sleeve sits in /proof's archive. Source-pinned, like the other layout tests.
// Run: node --test app/lib/polish6.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flagShort, flagLabel, FLAG_SHORT, FLAG_LABEL } from "./intelTape.mjs";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the card's guide is a '? How to read' toggle, closed by default, and the card takes the full width when closed", () => {
  const s = src("app/pages/lab/MispricedBoard.tsx");
  assert.match(s, /\? How to read/);
  assert.match(s, /localStorage\.getItem\("nx_ticket_legend_v2"\) === "1"/, "closed unless the viewer opened it");
  assert.match(s, /isMobile \|\| !legendOpen \? "block" : "grid"/);
  assert.doesNotMatch(s, /whiteSpace: "nowrap" \}\}>\{value\}/, "a lens value wraps, never truncates");
});

test("the projection header is one flex row with non-shrinking chips; the cone line shortens when narrow", () => {
  const s = src("app/components/ProjectionBand.tsx");
  assert.match(s, /justifyContent: "space-between", alignItems: "center", gap: 8, minWidth: 0/);
  assert.match(s, /flexShrink: 0 \}\}>\s*\{controlledHz/);
  assert.match(s, /30d realized vol · not a forecast/);
});

test("forecast charts stack below 1024px (the desktop two-column card is pinned in labDesktopPolish.test.mjs)", () => {
  assert.match(src("app/pages/lab/ForecastDivergence.tsx"), /gridTemplateColumns: "minmax\(0,1fr\)", gap: isMobile \? 0 : 14/);
});

test("flag badges: short words on the cell, the full label kept for the title, the old labels untouched", () => {
  assert.equal(flagShort("ELEVATED_OI"), "Building interest");
  assert.equal(flagShort("CROWDED_LONGS"), "Stretched long");
  assert.equal(flagShort("nope"), "Nothing stretched");
  assert.equal(flagLabel("ELEVATED_OI"), "Building open interest vs volume");
  assert.deepEqual(Object.keys(FLAG_SHORT), Object.keys(FLAG_LABEL));
  const v = src("app/pages/intel/IntelVisuals.tsx");
  assert.match(v, /title=\{flagLabel\(kind\)\}/);
  assert.match(v, /maxWidth: "100%"/);
  assert.match(v, /textOverflow: "ellipsis"/);
});

test("Intel 'More': a 3-column KPI strip, also-active as one line, then movers (gainers | losers) in two columns that stack on a phone", () => {
  const s = src("app/pages/intel/index.tsx");
  assert.match(s, /isMobile \? "1fr" : "repeat\(3, minmax\(0, 1fr\)\)"/);
  assert.match(s, /TOP 10 AVG FUNDING/);
  assert.ok(s.indexOf("ALSO ACTIVE · FUNDING 8H") > 0 && s.indexOf("MOVERS 24H") > s.indexOf("ALSO ACTIVE · FUNDING 8H"), "also active sits above the movers");
  assert.match(s, /isMobile \? "minmax\(0, 1fr\)" : "repeat\(2, minmax\(0, 1fr\)\)", gap: isMobile \? "12px" : "24px"/, "gainers | losers");
  assert.match(s, /TABLE_COLS = "64px 64px 88px 72px 72px minmax\(120px, 1.5fr\) minmax\(96px, 1fr\) 92px"/);
});

test("the carry sleeve is folded into /proof's archive, not the main flow", () => {
  const s = src("app/pages/proof/index.tsx");
  assert.match(s, /Archive · house carry sleeve/);
  assert.doesNotMatch(s, /Fold title="House carry sleeve · paper"/);
  assert.ok(s.indexOf("Archive · house carry sleeve") > s.indexOf("How we grade"), "after the method, at the bottom");
});
