// relative_reversal's house-run judgment page (docs/research/paper-judgment-house-run-relative-reversal.md, DRAFTED
// 2026-12-18, UNSIGNED): the signed oi_coil_break_v2 page's rules word for word except rule 3's cut-off date, the right
// house id, the read's recorded fingerprint, and no run wired or judged before the signature.
// Run: node --test app/lib/paperJudgeRelativeReversal.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_SKIP } from "./housePaper.mjs";
import { PAPER_JUDGMENTS } from "./paperJudge.mjs";
import { READ_FINGERPRINTS } from "./readFingerprints.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const PAGE = read("docs/research/paper-judgment-house-run-relative-reversal.md");
const V2 = read("docs/research/paper-judgment-house-run-oi-coil-break-v2.md");
const rulesOf = (doc) => doc.slice(doc.indexOf("## The rules"), doc.indexOf("## Results"));
const AXIS = "relative_reversal";

test("draft: the oi_coil_break_v2 rules word for word, only rule 3's date changed", () => {
  const want = rulesOf(V2).replace("later than 2026-12-12T00:00:00Z", "later than 2026-12-18T00:00:00Z");
  assert.notEqual(want, rulesOf(V2), "rule 3's date is the one change");
  assert.equal(rulesOf(PAGE), want);
});

test("draft: names relative_reversal with its sha256 house id, its fingerprint and its counted start", () => {
  const id = "0x" + createHash("sha256").update(`nexus/house-paper/v1/${AXIS}`).digest("hex").slice(0, 40);
  const rows = [...PAGE.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \|/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [[AXIS, id]]);
  const fp = READ_FINGERPRINTS[AXIS];
  assert.match(PAGE, new RegExp(`Its fingerprint is ${fp.events} events,\\s+sha256 \`${fp.sha256}\``));
  const reg = REGISTERED_READS.find((r) => r.axis === AXIS);
  assert.ok(PAGE.includes(`counts from ${reg.registeredAt.replace(".000", "")}`));
});

test("draft: unsigned, and nothing runs or judges before the signature", () => {
  assert.match(PAGE, /\*\*Signature: pending\.\*\*/);
  assert.ok(PAGE.endsWith("## Results\n\n(Append below. Never edit above this line.)\n"), "nothing under Results yet");
  assert.match(HOUSE_PAPER_SKIP[AXIS], /^house run pending/, "the house run stays skipped until the signed page's own PR");
  assert.equal(HOUSE_PAPER_IDS[AXIS], undefined);
  assert.equal(PAPER_JUDGMENTS[AXIS], undefined, "no code entry before the signature");
});
