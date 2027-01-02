// Run: node --test app/lib/xrayMargin.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lowestMargin, marginTone, marginText, MARGIN_DANGER, MARGIN_WATCH, MARGIN_NOTE } from "./xrayMargin.mjs";

const acct = (account_id, margin_ratio) => ({ account_id, margin_ratio });
const pos = (account_id, position_qty = 1) => ({ account_id, position_qty });

test("an account with nothing open is ignored: its 1000% is never printed", () => {
  // The live shape of 2026-12-09: an empty main account at 10, a sub account holding the book.
  const book = { accounts: [acct("main", 10), acct("sub", 0.668071353817)], positions: [pos("sub", -11464130), pos("sub", 12.5)] };
  assert.equal(lowestMargin(book), 0.668071353817);
  assert.equal(marginText(lowestMargin(book)), "66%");
  assert.equal(lowestMargin({ accounts: [acct("main", 10)], positions: [] }), null, "nothing open anywhere = no ratio");
  assert.equal(lowestMargin({ accounts: [acct("main", 10)], positions: [pos("main", 0)] }), null, "a row of size 0 is not a position");
  assert.equal(lowestMargin({ accounts: [acct("main", 0.02), acct("sub", 0.5)], positions: [pos("sub")] }), 0.5, "empty is ignored on the low side too");
  for (const b of [null, undefined, {}]) assert.equal(lowestMargin(b), null);
});

test("the lowest of the accounts holding a position is the one shown", () => {
  const book = { accounts: [acct("a", 0.9), acct("b", 0.07), acct("c", 0.3)], positions: [pos("a"), pos("b", -2), pos("c")] };
  assert.equal(lowestMargin(book), 0.07);
  assert.equal(lowestMargin({ ...book, accounts: [acct("a", 0.9), acct("b", -0.01), acct("c", 0.3)] }), -0.01, "under water is the lowest of all");
  for (const unread of [0, NaN, undefined]) assert.equal(lowestMargin({ ...book, accounts: [acct("a", 0.9), acct("b", unread), acct("c", 0.3)] }), null, "one unread = the lowest isn't known");
});

test("low is danger, high is safe", () => {
  assert.deepEqual([-0.01, 0.02, 0.0999].map(marginTone), ["danger", "danger", "danger"]);
  assert.deepEqual([MARGIN_DANGER, 0.15, 0.1999].map(marginTone), ["watch", "watch", "watch"]);
  assert.deepEqual([MARGIN_WATCH, 0.668, 0.95, 10].map(marginTone), ["ok", "ok", "ok", "ok"]);
  assert.equal(marginTone(null), "none");
  assert.deepEqual([0.0996, 0.07, 0.1, 0.1999, 0.2, 0.29, 1.5, null].map(marginText), ["9.9%", "7.0%", "10.0%", "19.9%", "20%", "29%", "150%", "—"], "a red number never rounds up to the line");
});

test("the panel reads these rules, and no longer says 100% is liquidation", () => {
  const src = readFileSync(new URL("../pages/analyze/XrayPanels.tsx", import.meta.url), "utf8");
  assert.match(src, /const margin = lowestMargin\(book\);/);
  assert.match(src, /\{ none: FAINT, danger: NEG, watch: WARN, ok: FOG \}\[marginTone\(margin\)\]/);
  assert.match(src, /\{MARGIN_NOTE\}/);
  assert.doesNotMatch(src, /100% is liquidation|highest across accounts|Math\.max\(\.\.\.margins\)/);
  assert.match(MARGIN_NOTE, /lower is riskier/);
});
