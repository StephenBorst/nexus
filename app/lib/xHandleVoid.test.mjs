// A voided call on the X handle page (#1085): "Void · market removed", never "Expired unfilled", and counted apart.
import test from "node:test";
import assert from "node:assert/strict";
import { importedCalls, recordStats, recordLines, handleRecord, outcomeWords } from "./xHandle.mjs";

const call = (id, extra) => ({
  wallet: "0x" + "a".repeat(40), id: `c${id}`, isPublic: true, symbol: "ETH", direction: "LONG",
  sourcePost: `https://x.com/kai/status/187654321098765432${id}`, publishedAt: id, fillState: "EXPIRED", status: "EXPIRED", ...extra,
});
const index = importedCalls([call(1, { expiredReason: "NO_MARKET" }), call(2, { expiredReason: "STOP_FIRST" }), call(3, { expiredReason: "TIME" })]);
const words = (id) => outcomeWords(index.find((r) => r.id === `c${id}`));

test("each void says why; a plain unfilled order still reads Expired unfilled", () => {
  assert.equal(words(1), "Void · market removed");
  assert.equal(words(2), "Void · stop reached before the entry");
  assert.equal(words(3), "Expired unfilled");
});

test("void calls are counted apart from expired ones", () => {
  const rec = handleRecord(index, "kai");
  assert.equal(rec.stats.expired, 1);
  assert.equal(rec.stats.voided, 2);
  assert.equal(rec.stats.closed, 0, "in no record");
  assert.match(recordLines(rec).counts, /1 expired unfilled · 2 void$/);
  assert.equal("voided" in recordStats([]), false, "no new field when there is nothing void");
});
