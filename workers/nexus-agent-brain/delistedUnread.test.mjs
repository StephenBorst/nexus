import test from "node:test";
import assert from "node:assert/strict";
import { countsAsUnread, quietReason } from "./logic.mjs";
import { readPaperConfig } from "../../app/lib/housePaper.mjs";

test("a delisted market is not 'unread'; any other missing market still is", () => {
  assert.equal(countsAsUnread("PERP_WLD_USDC"), false);
  assert.equal(countsAsUnread("PERP_BTC_USDC"), true);
  assert.doesNotMatch(quietReason(Array(10).fill("no event this hour"), 0), /unread/);
});

test("the registered coin list itself is unchanged", () => {
  assert.ok(readPaperConfig("relative_reversal").symbols.includes("PERP_WLD_USDC"));
});
