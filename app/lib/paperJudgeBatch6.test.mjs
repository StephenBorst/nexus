// The batch-6 house runs' judgment page (docs/research/paper-judgment-house-runs-batch6.md, drafted 2026-12-03, SIGNED by
// borst 2026-12-03, text above Results pinned): the signed house-runs page's rules word for word (only rule 3's cut-off date differs), and exactly the house
// runs that page doesn't name. Run: node --test app/lib/paperJudgeBatch6.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { createHash } from "node:crypto";
import { HOUSE_JUDGED_RUNS, HOUSE_JUDGED_RUNS_B6, HOUSE_JUDGMENT_DOC_B6, PAPER_JUDGMENTS } from "./paperJudge.mjs";
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";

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
  // Exactly the runs this page judges: a later run (btc_lead_lag_short) has its own page, so it is not named here.
  const want = Object.keys(HOUSE_PAPER_IDS).filter((a) => !HOUSE_JUDGED_RUNS.includes(a) && PAPER_JUDGMENTS[a]?.doc === HOUSE_JUDGMENT_DOC_B6);
  assert.deepEqual(rows.map((r) => r[0]), want);
  for (const [axis, id, start] of rows) {
    assert.equal(id, HOUSE_PAPER_IDS[axis], axis);
    assert.ok(Number.isFinite(Date.parse(start)) && /Z$/.test(start), `${axis}: record start ${start}`);
  }
  assert.doesNotMatch(PAGE, /RECORD_STATE_LINE|START_[A-Z_]+/, "placeholders filled");
  assert.match(PAGE, /^## Results$/m);
});

// borst 2026-12-03: "signed". The text above Results is the draft he reviewed, byte for byte.
const SIGNED_SHA256 = "bbfc48e5d4fb59841a9ff29349256ed0bbaaa79e604c2af9ea715bac505df25b";

test("batch-6 page: signed, pinned above Results, and the code judges both runs by it", () => {
  assert.equal(createHash("sha256").update(PAGE.slice(0, PAGE.indexOf("## Results"))).digest("hex"), SIGNED_SHA256);
  assert.match(PAGE.slice(PAGE.indexOf("## Results")), /Signed by borst on 2026-12-03 \("signed"\)/);
  const named = [...PAGE.matchAll(/^\| ([a-z0-9_]+) \| `0x/gm)].map((m) => m[1]);
  assert.deepEqual([...HOUSE_JUDGED_RUNS_B6], named);
  for (const axis of HOUSE_JUDGED_RUNS_B6) {
    const j = PAPER_JUDGMENTS[axis], first = PAPER_JUDGMENTS[HOUSE_JUDGED_RUNS[0]];
    assert.ok(j, axis);
    assert.equal(j.doc, HOUSE_JUDGMENT_DOC_B6);
    assert.equal(j.wallet, HOUSE_PAPER_IDS[axis]);
    assert.equal(j.signedAt, "2026-12-03T00:00:00Z", "rule 3's cut-off");
    assert.equal(j.signature, "signed");
    assert.equal(j.trades, PAPER_MIN_TRADES);
    for (const k of ["trades", "feeBps", "tapeTolBps", "parityEarlyMs", "paritySettleMs", "passAboveBps"]) assert.equal(j[k], first[k], `${axis} ${k}`);
  }
});
