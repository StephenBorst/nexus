// docs/research/exit-wide-stop-prereg.md: the wide stop (2.0× 4h ATR, 1.5R, 168h), SIGNED by borst in session 2026-12-11
// ("sign #673"), the signature recorded under its Results. The text above Results is pinned by its sha256; the reads, the
// run ids and the numbers are pinned to the code. A changed number = a new page under a new name, never an edit.
// Run: node --test app/lib/exitWideStop.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { R_CONTRACT } from "./rContract.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";

const PAGE = readFileSync(new URL("../../docs/research/exit-wide-stop-prereg.md", import.meta.url), "utf8");
const above = PAGE.slice(0, PAGE.indexOf("## Results"));
const flat = above.replace(/\s+/g, " ");
const sha = (s) => createHash("sha256").update(s).digest("hex");

export const EXIT_WIDE_STOP_SHA256 = "c4fa7d34176fdf87f5a093b62db288364f05661791442d2a1756d531a56065a4";
export const EXIT_WIDE_SIGNED_AT = "2026-12-11";
export const EXIT_WIDE_FROM = "2026-12-13T00:00:00Z";

test("the signed page is unchanged above Results, and the signature is recorded under it", () => {
  assert.match(PAGE, /^## Results$/m);
  assert.equal(sha(above), EXIT_WIDE_STOP_SHA256,
    "the signed wide-stop page changed above Results: a new number is a new page under a new name");
  const results = PAGE.slice(PAGE.indexOf("## Results"));
  assert.match(results, /### 2026-12-11 · signed\n\nSigned by borst on 2026-12-11, in session, after reviewing the draft in PR #673: "sign #673\./);
  assert.ok(results.includes(EXIT_WIDE_STOP_SHA256), "the Results entry names the pinned hash");
  assert.ok(Date.parse(EXIT_WIDE_SIGNED_AT) < Date.parse(EXIT_WIDE_FROM), "signed before the counted start");
});

test("one variable: the stop moves 1.2 → 2.0, the target and the time stop are the house contract's", () => {
  assert.deepEqual({ ...R_CONTRACT }, { atrMult: 1.2, rMultiple: 1.5, maxHoldH: 168 }, "the house contract this page compares against");
  assert.match(flat, /Widen the stop from 1\.2× 4h ATR to 2\.0× 4h ATR/);
  assert.match(flat, /\| Time stop \| 168h \| 168h \|/);
  assert.match(flat, /a target is \+1\.5R, a stop −1R/);
  assert.match(flat, /Name: \*\*`R_CONTRACT_WIDE`\*\*/);
  assert.match(flat, new RegExp(`counted from ${EXIT_WIDE_FROM}`));
  assert.match(flat, /beat 90% of 300 random entries over 30 paper trades/);
  assert.equal(BADGE_BAR.runs, 300);
  assert.equal(BADGE_BAR.beatPct, 90);
  assert.equal(BADGE_BAR.minUsable, 250);
  assert.equal(BADGE_BAR.feeBps, 2.5);
});

const named = () => {
  const m = flat.match(/none added later \(a read registered after the signature needs its own page\): ([a-z0-9_, ]+)\./);
  return m[1].split(",").map((s) => s.trim()).filter(Boolean);
};

test("every read registered at signing, none left out, none added later", () => {
  const atSigning = REGISTERED_READS.filter((r) => Date.parse(r.registeredAt) <= Date.parse(`${EXIT_WIDE_SIGNED_AT}T23:59:59Z`)).map((r) => r.axis);
  assert.equal(atSigning.length, 27);
  assert.deepEqual(named(), atSigning);
});

test("each wide run's id is the sha256 of its own tag, and the table names every read once", () => {
  const rows = [...above.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows.map((r) => r[0]), named());
  for (const [read, id] of rows) assert.equal(id, "0x" + sha("nexus/house-paper-wide/v1/" + read).slice(0, 40), read);
  assert.equal(new Set(rows.map((r) => r[1])).size, rows.length);
});
