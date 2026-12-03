// The batch-6 house runs' judgment page (docs/research/paper-judgment-house-runs-batch6.md, drafted 2026-12-03 for borst
// to sign): the signed house-runs page's rules word for word (only rule 3's cut-off date differs), and exactly the house
// runs that page doesn't name. Run: node --test app/lib/paperJudgeBatch6.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { HOUSE_JUDGED_RUNS } from "./paperJudge.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const PAGE = read("docs/research/paper-judgment-house-runs-batch6.md");
const HOUSE = read("docs/research/paper-judgment-house-runs.md");
const rulesOf = (doc) => doc.slice(doc.indexOf("## The rules"), doc.indexOf("## Results"));

test("batch-6 page: the house-runs rules word for word, only rule 3's cut-off date moved", () => {
  const mine = rulesOf(PAGE), theirs = rulesOf(HOUSE);
  assert.ok(mine.length > 1000);
  assert.equal(mine, theirs.replace("later than 2026-11-20T00:00:00Z", "later than 2026-12-03T00:00:00Z"));
});

test("batch-6 page: names exactly the house runs the signed page doesn't, with their ids and a real record start", () => {
  const rows = [...PAGE.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \| ([^|]+) \|$/gm)].map((m) => [m[1], m[2], m[3].trim()]);
  const want = Object.keys(HOUSE_PAPER_IDS).filter((a) => !HOUSE_JUDGED_RUNS.includes(a));
  assert.deepEqual(rows.map((r) => r[0]), want);
  for (const [axis, id, start] of rows) {
    assert.equal(id, HOUSE_PAPER_IDS[axis], axis);
    assert.ok(Number.isFinite(Date.parse(start)) && /Z$/.test(start), `${axis}: record start ${start}`);
  }
  assert.doesNotMatch(PAGE, /RECORD_STATE_LINE|START_[A-Z_]+/, "placeholders filled");
  assert.match(PAGE, /^## Results$/m);
});
