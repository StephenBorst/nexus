// The Open Observatory ruling (docs/research/open-observatory.md, borst 2026-12-22): the page and the code say the same
// thing, the four recorded first-30 results stay on it, and the money gate didn't move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { HOUSE_RUNS_OPEN, OPEN_OBSERVATORY_DOC, PAPER_JUDGMENTS } from "./paperJudge.mjs";
import { isCleared } from "./signalCard.mjs";

const page = readFileSync(new URL(`../../${OPEN_OBSERVATORY_DOC}`, import.meta.url), "utf8");

test("every registered read runs on paper: its own wallet or a house run", () => {
  for (const r of REGISTERED_READS) assert.ok(r.paperWallet || HOUSE_PAPER_IDS[r.axis], `${r.axis} runs`);
});

test("every bot has first-30 arithmetic; the ones without their own page are exactly the ruling's table", () => {
  for (const r of REGISTERED_READS) assert.ok(PAPER_JUDGMENTS[r.axis], `${r.axis}: first 30 recorded`);
  const rows = [...page.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \| (\S+) \|$/gm)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(rows, HOUSE_RUNS_OPEN.map((a) => [a, HOUSE_PAPER_IDS[a], PAPER_JUDGMENTS[a].signedAt]));
  const model = PAPER_JUDGMENTS.relative_reversal;
  for (const a of HOUSE_RUNS_OPEN) {
    const { wallet: _w, doc, signedAt: _s, ...rest } = PAPER_JUDGMENTS[a];
    const { wallet: _w2, doc: _d, signedAt: _s2, ...want } = model;
    assert.equal(doc, OPEN_OBSERVATORY_DOC);
    assert.deepEqual(rest, want, `${a}: the same numbers as the page the ruling names`);
  }
});

test("the four recorded results are kept, with their numbers and the recorded word", () => {
  for (const [axis, day, bps] of [["funding_basis_split", "2026-12-11", "62.6"], ["level_reclaim", "2026-12-14", "68.3"], ["oi_div_reversal_4h", "2026-12-16", "37.2"], ["confluence_follow", "2026-12-17", "31.3"]]) {
    assert.ok(page.includes(`| ${axis} | ${day} | −${bps} bps | FAIL |`), axis);
  }
});

test("the money gate is untouched: a PASS alone is still not CLEARED", () => {
  const read = { axis: "x", stage: "PAPER", failing: null };
  const pass = { verdict: "PASS", recorded: true };
  assert.equal(isCleared(read, pass, null), false, "no random check");
});
