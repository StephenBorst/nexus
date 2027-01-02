// Run: node --test app/lib/leaderboardRead.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOARD_FAILED, boardList, afterRead, boardFailed } from "./leaderboardRead.mjs";

const LIST = "/v1/broker/leaderboard/daily?page=1&size=100&aggregateBy=address_per_builder&broker_id=x&sort=descending_perp_volume&start_date=2026-10-04&end_date=2027-01-02";
const ME = "/v1/broker/leaderboard/daily?page=1&size=1&aggregateBy=address_per_builder&broker_id=x&address=0xabc";
const PHONE = `$inf$${LIST}`;

test("only the lists count: not the visitor's own row, not another request", () => {
  assert.deepEqual([LIST, PHONE, ME, "/v1/public/futures", "", undefined].map(boardList), ["table", "pages", null, null, null, null]);
});

test("a failed list is said; an answer clears it; an empty answer is still an answer", () => {
  let s = {};
  assert.equal(boardFailed(s, false), false, "nothing is said before a request ends");
  s = afterRead(s, { key: LIST, ok: false });
  assert.equal(boardFailed(s, false), true);
  assert.equal(boardFailed(afterRead(s, { key: ME, ok: true }), false), true, "your own row answering doesn't make the list read");
  assert.equal(afterRead(s, { key: LIST, ok: false }), s, "a second failure redraws nothing");
  s = afterRead(s, { key: LIST, ok: true });
  assert.equal(boardFailed(s, false), false);
});

test("a phone draws its own list: that one decides there", () => {
  const s = afterRead({}, { key: PHONE, ok: false });
  assert.deepEqual([boardFailed(s, true), boardFailed(s, false)], [true, false]);
  const t = afterRead({}, { key: LIST, ok: false });
  assert.deepEqual([boardFailed(t, true), boardFailed(t, false)], [false, true]);
});

test("rows already on screen stay when a refresh or the next page fails", () => {
  assert.equal(boardFailed(afterRead({}, { key: PHONE, ok: false, hasRows: true }), true), false);
});

test("the page: the message stands in for the widget, which stays mounted so its own retry can bring the board back", () => {
  assert.equal(BOARD_FAILED, "Couldn't read the leaderboard");
  const src = readFileSync(new URL("../pages/leaderboard/Index.tsx", import.meta.url), "utf8");
  assert.match(src, /\{failed && \(\s*<div role="status"/);
  assert.match(src, /\{BOARD_FAILED\}/);
  assert.match(src, /<SWRConfig value=\{listen\}>/);
  assert.match(src, /className="nx-board-shell oui-py-6" hidden=\{failed\}>\s*<GeneralLeaderboardWidget key=\{attempt\} \/>/);
});

// The widget is Orderly's: if an update changes the request these rules look for, the message would silently stop.
test("Orderly's widget still asks for its lists the way these rules read them", () => {
  const sdk = readFileSync(new URL("../../node_modules/@orderly.network/trading-leaderboard/dist/index.mjs", import.meta.url), "utf8");
  assert.ok(sdk.includes("return `/v1/broker/leaderboard/daily?${searchParams.toString()}`;"));
  assert.ok(sdk.includes('searchParams.set("sort", `${prefix}_${sort.sortKey}`);'));
  const swr = readFileSync(new URL("../../node_modules/swr/_internal/dist/index.mjs", import.meta.url), "utf8") + readFileSync(new URL("../../node_modules/swr/infinite/dist/index.mjs", import.meta.url), "utf8");
  assert.match(swr, /INFINITE_PREFIX = ['"]\$inf\$['"]/);
});
