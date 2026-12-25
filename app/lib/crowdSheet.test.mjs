// One coin of the Crowd board, opened in a sheet (borst 2026-12-25). Run: node --test app/lib/crowdSheet.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RANGE_NOTE, swipeCloses } from "./crowdBoard.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const board = strip(read("../pages/lab/CrowdBoard.tsx")), sheet = strip(read("../pages/lab/CrowdSheet.tsx"));

test("a tap opens the sheet; the row never grows in place; a shared link opens its coin", () => {
  assert.match(board, /aria-haspopup="dialog" aria-expanded=\{on\} onClick=\{\(\) => setOpen\(r\.key\)\}/);
  assert.doesNotMatch(board, /OpenRow|feeSchedule/);
  assert.match(board, /useState<string \| null>\(play \|\| null\)/);
  assert.match(board, /<span style=\{head\}>Fee<\/span>/);
});

test("the sheet: Trade and Call first, then Summary | Board; the range is a range, with no lean and no target", () => {
  const at = (s) => { const i = sheet.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("onClick={onTrade}") < at('"summary", "board"') && at('"summary", "board"') < at("<ProjectionBand"));
  assert.match(sheet, /<ProjectionBand symbol=\{r\.symbol\} showLean=\{false\}/);
  assert.match(sheet, /per 8h/, "the header says Fee, so the sheet says per what");
  assert.match(sheet, /<FundingRead coin=\{r\.key\} onBack=\{[^}]*\} embedded \/>/);
  assert.match(RANGE_NOTE, /isn’t a target or a direction/);
});

test("it never picks a side: a high fee is a suggestion, anything else asks", () => {
  assert.match(sheet, /r\.high \? onCall\(\) : setAsking/);
  assert.match(board, /handOffCall\(r\.symbol, fade, navigate, "crowd-smart", \{ chosen: false, facts \}\)/);
});

test("same words and colours rule as the board", () => {
  assert.doesNotMatch(sheet, /confluence|conviction|\bedge\b|\bscore\b|better odds|smart money|proven/i);
  assert.doesNotMatch(sheet, /C\.pos|C\.neg|"#3ecf8e"|"#f7525f"/);
});

test("it closes by ×, Esc, a tap outside or a pull down; a small nudge doesn't close it", () => {
  assert.match(sheet, /useEscapeKey\(onClose\)/);
  assert.match(sheet, /useOverlayLock\(true\)/);
  assert.match(sheet, /role="presentation" onClick=\{onClose\}/);
  assert.match(sheet, /aria-label="Close"/);
  assert.equal(swipeCloses(120, 900), true, "far");
  assert.equal(swipeCloses(40, 60), true, "a flick");
  assert.equal(swipeCloses(40, 600), false, "a slow nudge springs back");
  assert.equal(swipeCloses(-200, 60), false, "up never closes");
  assert.equal(swipeCloses(10, 5), false);
});
