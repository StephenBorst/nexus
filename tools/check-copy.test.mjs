// The retired stage / verdict / grading words stay out of the shipped code (tools/check-copy.mjs). Run: node --test tools/check-copy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scan, termHits, wordHits, TERMS_ALLOWED, WORDS_ALLOWED } from "./check-copy.mjs";

test("no shipped file uses a retired word outside the listed exceptions", () => {
  const { files, problems } = scan();
  assert.ok(files > 500, `only ${files} files read`);
  assert.deepEqual(problems, []);
});

test("every retired name is caught, comments included", () => {
  for (const s of ["CLEARED", "served TRADEABLE on", "Validated lead", "the first-30 record", "first 30 trades", "graded traders", "TRUSTLESS",
    "a proven edge", "proven strategies", 'from "./paperJudge.mjs"', "PAPER_JUDGE", "PROMOTION_LOCKS", "promotionLock", "badgeBar", "Graveyard", "HowWeGrade",
    "VerdictShare", "courtroom", ["Plan", "Run", "Prove"].map((w) => `${w} it.`).join(" ")]) assert.equal(termHits(`// ${s}`).length, 1, s);
  for (const s of ["cleared: true", "timer cleared", "tradeable", "PAPER_JUDGMENTS", "first 300 rows", "registeredAt"]) assert.equal(termHits(s).length, 0, s);
});

test("copy is checked where people read it; code names, paths and enums are left alone", () => {
  for (const s of ['const a = "Every call graded from public price";', "const a = `${n} graded calls`;", "const a = <p>Inputs, not a verdict</p>;", 'const a = <b title="how it is judged" />;',
    'const a = "trustless grading";', 'const a = "30+ trading bots";', "const a = <p>Re-grade it</p>;"]) assert.equal(wordHits(s).length, 1, s);
  for (const s of ['if (g.status === "GRADED") gradeCall(t);', 'import { x } from "./gradedExit.mjs";', 'fetch("/intel/fade-grade");', 'const a = "see docs/research/graded-exit-prereg.md";',
    "// a graded call", 'const a = "`grade` is a field";', 'const a = "always relay fade_grade";', 'const a = "institutional-grade";', 'console.log("[grade] cron failed", e);']) assert.equal(wordHits(s).length, 0, s);
});

test("each exception says why", () => {
  for (const [f, [n, why]] of [...Object.entries(TERMS_ALLOWED), ...Object.entries(WORDS_ALLOWED)]) assert.ok(n > 0 && why.length > 20, f);
});

test("CI runs it", () => {
  assert.match(readFileSync(new URL("../.github/workflows/pr-checks.yml", import.meta.url), "utf8"), /run: node tools\/check-copy\.mjs/);
});
