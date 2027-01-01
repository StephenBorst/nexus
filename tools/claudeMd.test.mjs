// CLAUDE.md is loaded into every Claude Code session before the first word. It had grown to 3,407 lines (177,766 tokens)
// by 2027-01-01. Too long? Move the rule to its area's file in .claude/rules/; don't raise the number.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("CLAUDE.md stays under 200 lines and 20,000 characters", () => {
  const md = read("CLAUDE.md"), lines = md.trimEnd().split("\n").length;
  assert.ok(lines < 200, `CLAUDE.md is ${lines} lines: move area rules to .claude/rules/`);
  assert.ok(md.length < 20_000, `CLAUDE.md is ${md.length} characters: long lines cost the same as many`);
});

test("every rules file names the paths it loads for: one without them loads into every session too", () => {
  const files = readdirSync(new URL("../.claude/rules/", import.meta.url)).filter((f) => f.endsWith(".md"));
  assert.ok(files.length > 30);
  for (const f of files) assert.match(read(`.claude/rules/${f}`), /^---\r?\npaths:\r?\n(?:[ \t]+- \S[^\n]*\n)+---\r?\n/, f);
});
