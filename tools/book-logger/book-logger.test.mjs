import test from "node:test";
import assert from "node:assert/strict";
import { sessionTag, bookCosts, MARKETS } from "./book-logger.mjs";
const tag = (iso, open) => sessionTag(new Date(iso), open);

test("the three real readings get three different tags", () => {
  assert.equal(tag("2026-12-26T12:00:00Z", false), "weekend");
  assert.equal(tag("2026-12-28T07:45:00Z", false), "overnight");
  assert.equal(tag("2026-12-28T17:05:00Z", true), "us_hours");
});
test("weekend edges, winter time", () => {
  assert.equal(tag("2027-01-08T21:59:00Z", false), "overnight");
  assert.equal(tag("2027-01-08T22:00:00Z", false), "weekend");
  assert.equal(tag("2027-01-10T22:59:00Z", false), "weekend");
  assert.equal(tag("2027-01-10T23:00:00Z", false), "overnight");
});
test("weekend edges move an hour in summer time", () => {
  assert.equal(tag("2026-07-10T21:00:00Z", false), "weekend");
  assert.equal(tag("2026-07-12T22:00:00Z", false), "overnight");
});
test("weekday holiday is not US hours when the exchange says closed", () => {
  assert.equal(tag("2027-01-01T17:00:00Z", false), "overnight");
});
test("clock fallback", () => {
  assert.equal(tag("2026-12-28T14:29:00Z"), "overnight");
  assert.equal(tag("2026-12-28T14:30:00Z"), "us_hours");
  assert.equal(tag("2026-12-28T21:00:00Z"), "overnight");
});
test("cost maths, thin and crossed books", () => {
  assert.deepEqual(bookCosts({ bids: [["99", "60"]], asks: [["101", "1000"]] }).costBps, { 1000: 200, 5000: 200, 10000: null });
  assert.throws(() => bookCosts({ bids: [[101, 1]], asks: [[100, 1]] }), /crossed/);
  assert.throws(() => bookCosts({ bids: [], asks: [] }), /empty/);
});
test("only the six chosen markets, gold capped at $5K", () => {
  assert.deepEqual(MARKETS.map(m => m.symbol.split("_")[1]), ["NAS100", "SPX500", "NVDA", "TSLA", "GOOGL", "XAU"]);
  assert.deepEqual(MARKETS.filter(m => m.maxSizeUsd).map(m => [m.symbol, m.maxSizeUsd]), [["PERP_XAU_USDC", 5000]]);
});
