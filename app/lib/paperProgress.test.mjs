// paperProgress.mjs: the clamped 0..100 and label behind the hairline bar on /proof's read rows (PR 6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paperProgress } from "./paperProgress.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("21 of 30 and 10 of 30 read as 70% and 33.3%", () => {
  assert.deepEqual(paperProgress({ count: 21, target: 30 }), { count: 21, target: 30, pct: 70, label: "21 of 30", done: false });
  assert.deepEqual(paperProgress({ count: 10, target: 30 }), { count: 10, target: 30, pct: 33.3, label: "10 of 30", done: false });
});

test("a run with no trades yet is 0%, still drawn (it is active, just empty)", () => {
  assert.deepEqual(paperProgress({ count: 0, target: 30 }), { count: 0, target: 30, pct: 0, label: "0 of 30", done: false });
});

test("clamped: at the target it is 100 and done; past it the label never says more than the target", () => {
  assert.deepEqual(paperProgress({ count: 30, target: 30 }), { count: 30, target: 30, pct: 100, label: "30 of 30", done: true });
  const over = paperProgress({ count: 34, target: 30 });
  assert.equal(over.pct, 100);
  assert.equal(over.label, "30 of 30");
  assert.equal(over.done, true);
});

test("the target defaults to the pipeline's 30 when absent or unusable", () => {
  for (const target of [undefined, null, 0, -5, NaN, "x"]) assert.equal(paperProgress({ count: 15, target }).target, PAPER_MIN_TRADES, String(target));
  assert.equal(PAPER_MIN_TRADES, 30);
  assert.equal(paperProgress({ count: 15 }).pct, 50);
});

test("nothing to draw: no run, an unread run, a missing, negative or non-numeric count", () => {
  for (const run of [null, undefined, {}, { unread: true, count: 12 }, { count: null }, { count: "" }, { count: -1 }, { count: NaN }, { count: "abc" }]) {
    assert.equal(paperProgress(run), null, JSON.stringify(run));
  }
});

test("a count and target that arrive as numeric strings and fractions are floored, never NaN", () => {
  assert.deepEqual(paperProgress({ count: "12", target: "30" }), { count: 12, target: 30, pct: 40, label: "12 of 30", done: false });
  assert.equal(paperProgress({ count: 12.9, target: 30 }).count, 12);
});

test("the bar on the page is monochrome, static and counts only", () => {
  const ui = src("../pages/proof/ReadTable.tsx");
  const bar = ui.slice(ui.indexOf("function PaperBar"), ui.indexOf("export default function ReadTable"));
  assert.ok(bar.length > 100, "PaperBar is there");
  assert.match(bar, /role="progressbar"/);
  assert.match(bar, /if \(!p \|\| p\.done\) return null;/, "unread or finished: no bar");
  assert.doesNotMatch(bar, /#[0-9a-fA-F]{3,8}|POS|NEG|C\.accent|transition|animation/, "no colour, no money tone, no motion");
  assert.equal((ui.match(/<PaperBar run=/g) || []).length, 2, "phone + desktop rows");
});
