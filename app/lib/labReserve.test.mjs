// The Lab holds a board's loaded height while it reads (labReserve.mjs, the /lab layout-shift pass, borst 2026-12-17).
// Run: node --test app/lib/labReserve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STATUS_BAR_MIN_H, HERO_READING_MIN_H_MOBILE, statusBarMinHeight } from "./labReserve.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the status bar holds its loaded height in every state (collapsing on unread jumped the page: CLS 0.73)", () => {
  assert.equal(statusBarMinHeight(true), 113);
  assert.equal(statusBarMinHeight(false), 44);
  assert.deepEqual(STATUS_BAR_MIN_H, { mobile: 113, desktop: 44 });
  assert.equal(HERO_READING_MIN_H_MOBILE, 520);
});

test("the status bar renders while reading (it used to return null, then pop in 114 px tall)", () => {
  const src = read("../pages/lab/LabStatusBar.tsx");
  assert.doesNotMatch(src, /regime === undefined && pipeline === undefined\) return null/);
  assert.match(src, /minHeight: statusBarMinHeight\(isMobile\),\n\s*display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center"/);
  assert.match(src, /Regime · reading…/);
});

test("the Hero Table's reading line holds the phone reserve; its failure line doesn't", () => {
  const src = read("../pages/lab/HeroTable.tsx");
  assert.match(src, /\{!hero && !failed && <div style=\{\{[^}]*minHeight: isMobile \? HERO_READING_MIN_H_MOBILE : undefined[^}]*\}\}>Reading every market…<\/div>\}/);
  assert.doesNotMatch(src.split("\n").find((l) => l.includes("Couldn’t read the table")) || "", /minHeight/);
});
