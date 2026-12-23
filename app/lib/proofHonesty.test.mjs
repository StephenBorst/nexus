// /proof honesty pass (borst 2026-11-28; open testing 2026-12-23): no ungraded scores, no agreement counts or advice, no
// stage or verdict words, raw numbers only. Run: node --test app/lib/proofHonesty.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ORDER_LINES } from "./proofCopy.mjs";

const dir = new URL("../pages/proof/", import.meta.url);
const page = (f) => readFileSync(new URL(f, dir), "utf8");
// Code without its comments: the rules below are about what the page renders, not what its notes say.
const visible = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const pages = readdirSync(dir).filter((f) => f.endsWith(".tsx"));

test("no composite score on the caller, agent or desk rows: the record's own numbers + what the order is", () => {
  const src = visible(page("index.tsx"));
  for (const v of ["c.score", "a.score", "d.score"]) assert.ok(!src.includes(`{${v}`), `${v} is a 0–100 blend, not a grade`);
  assert.match(src, /ORDER_LINES\.callers/);
  assert.match(src, /ORDER_LINES\.agents/);
  assert.match(src, /ORDER_LINES\.desks/);
  assert.match(ORDER_LINES.agents, /not a graded record/);
});

test("plain words: 'beat N%' is a share of random entries, not how often a trade won", () => {
  for (const f of pages) assert.doesNotMatch(visible(page(f)), /% of the time/, f);
});

test("no ladder on /proof: no stage, lock, badge or bar left on any page", () => {
  for (const f of pages) assert.doesNotMatch(visible(page(f)), /\b(CLEARED|TRADEABLE|REGISTERED|LEAD)\b|[Ss]till testing|promotion lock|PIPELINE_RULES|BADGE_BAR|of 30\b/, f);
});

test("no claim words on /proof: no proven / conviction / confluence / agree counts / luck", () => {
  for (const f of pages) {
    const src = visible(page(f));
    assert.doesNotMatch(src, /\bproven\b|\bprovably\b|\+EV|guarantee/i, f);
    assert.doesNotMatch(src, /conviction|confluen|reads? confirm/i, f);
    assert.doesNotMatch(src, /\bagree(s|ment)?\b(?! *ing)/i, f);
    assert.doesNotMatch(src, /\bit’s luck\b|price luck/i, f);
  }
  const carry = visible(page("CarrySleeve.tsx"));
  assert.doesNotMatch(carry, /real edge|the edge actually holds|most promising/i, "the carry sleeve isn't graded: no edge claim");
  assert.doesNotMatch(carry, /carrySharePct >= 55 \? POS/, "a ratio is ink, not money green");
});
