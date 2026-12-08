// session_momentum_down_extreme's house-run judgment page
// (docs/research/paper-judgment-house-run-session-momentum-down-extreme.md, DRAFTED 2026-12-07, SIGNED 2026-12-07): the signed
// batch-6 page's rules word for word except rule 3's cut-off date and rule 4's funding sentence (borst's 2026-12-06
// ruling), the right house id, and the run wired by the signed page's own PR.
// Run: node --test app/lib/paperJudgeSessionMomentumDownExtreme.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "./housePaper.mjs";
import { PAPER_JUDGMENTS } from "./paperJudge.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const PAGE = read("docs/research/paper-judgment-house-run-session-momentum-down-extreme.md");
const B6 = read("docs/research/paper-judgment-house-runs-batch6.md");
const rulesOf = (doc) => doc.slice(doc.indexOf("## The rules"), doc.indexOf("## Results"));
const AXIS = "session_momentum_down_extreme";

test("signed: the batch-6 rules word for word, only rule 3's date and rule 4's funding sentence changed", () => {
  const OLD = "A trade whose funding can't be read is judged without it and counted.";
  const NEW = "If any judged trade's funding can't be read (the recorded series unread, or\n"
    + "     a hole over its hours), there is no verdict: it is PENDING and the hourly judge retries for 6 hours from the first\n"
    + "     run that found the run otherwise ready; still unread then = HELD, nothing recorded (borst's ruling 2026-12-06).";
  const want = rulesOf(B6).replace(OLD, NEW).replace("later than 2026-12-03T00:00:00Z", "later than 2026-12-07T00:00:00Z");
  assert.equal(rulesOf(PAGE), want);
});

test("signed: names session_momentum_down_extreme with its sha256 house id", () => {
  const id = "0x" + createHash("sha256").update(`nexus/house-paper/v1/${AXIS}`).digest("hex").slice(0, 40);
  const rows = [...PAGE.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \|/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [[AXIS, id]]);
});

test("signed: the signature is recorded under Results and the run is wired and judged", () => {
  // The opening still says "Signature: pending" — it is frozen at drafting; the signature lives under Results.
  assert.match(PAGE, /\*\*Signature: pending\.\*\*/);
  assert.match(PAGE.slice(PAGE.indexOf("## Results")), /Signed by borst on 2026-12-07 \("signed"\)/);
  assert.equal(HOUSE_PAPER_SKIP[AXIS], undefined, "the signed page's PR removes the skip");
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0xbf32d2a47f4c8e101ac5ba44a22b28368983fd79");
  const rule = PAPER_JUDGMENTS[AXIS];
  assert.ok(rule, "no code entry for the signed run");
  assert.equal(rule.signature, "signed");
  assert.equal(rule.doc, "docs/research/paper-judgment-house-run-session-momentum-down-extreme.md");
  assert.equal(rule.signedAt, "2026-12-07T00:00:00Z", "the reset cut-off is the page's date, not the signature's");
  assert.equal(rule.wallet, HOUSE_PAPER_IDS[AXIS]);
});
