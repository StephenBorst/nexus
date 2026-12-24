// A market our strategies trade gone unread: who can't trade, and what the owner is told, once (unreadMarkets.mjs).
// Run: node --test app/lib/unreadMarkets.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { UNREAD_AFTER_MS, lastReadAt, unreadMarkets, unreadLine, unreadAlerts, unreadState, watchedMarkets } from "./unreadMarkets.mjs";

const H = 3600_000, NOW = Date.parse("2026-12-24T20:49:00Z"), GONE = Date.parse("2026-12-23T08:00:00Z");
const [BTC, ETH, SOL, WLD] = ["BTC", "ETH", "SOL", "WLD"].map((c) => `PERP_${c}_USDC`);
const all = [BTC, ETH, SOL, WLD];
const S = [
  { name: "ranks_all", markets: all, group: { markets: all, min: 4 } },
  { name: "median_of_most", markets: all, group: { markets: all, min: 3 } },
  { name: "coin_by_coin", markets: all, group: null },
  { name: "three_coins", markets: [BTC, ETH, SOL], group: null },
];
const read = (over = {}) => ({ [BTC]: NOW - H, [ETH]: NOW - H, [SOL]: NOW - H, [WLD]: NOW - H, ...over });
const find = (over, delisted = []) => {
  const r = unreadMarkets(S, read(over), NOW);
  return { ...r, rows: r.rows.map((x) => ({ ...x, delisted: delisted.includes(x.market) })), watched: watchedMarkets(S) };
};

test("a reading needs both series: the older of the price row and the closed candle; never recorded = null", () => {
  assert.equal(lastReadAt([{ t: 5 * H }, { t: 9 * H }], [{ t: 6 * H }]), 7 * H, "a candle stamped 06:00 closed at 07:00");
  assert.equal(lastReadAt([{ t: 5 * H }], [{ t: 6 * H }]), 5 * H);
  assert.equal(lastReadAt([], [{ t: 6 * H }]), null);
  assert.equal(lastReadAt([{ t: 5 * H }], null), null);
});

test("over 12 hours, not at 12; an unreadable record is named and claims nothing", () => {
  assert.equal(UNREAD_AFTER_MS, 12 * H);
  assert.deepEqual(find({ [WLD]: NOW - 12 * H }).rows, []);
  assert.deepEqual(find({ [WLD]: NOW - 12 * H - 1 }).rows.map((r) => r.market), [WLD]);
  assert.deepEqual(find({ [WLD]: null }).rows.map((r) => r.market), [WLD], "never recorded is unread");
  const f = find({ [WLD]: undefined });
  assert.deepEqual([f.rows, f.failed], [[], [WLD]]);
});

test("one coin gone: only the strategy that needs its whole group is stuck; a strategy that never trades it isn't named", () => {
  const [r] = find({ [WLD]: GONE }).rows;
  assert.deepEqual([r.stuck, r.skip], [["ranks_all"], ["median_of_most", "coin_by_coin"]]);
  // a second coin takes the median under its minimum; every market gone sticks the rest
  assert.deepEqual(find({ [WLD]: GONE, [SOL]: GONE }).rows.map((x) => x.stuck), [["ranks_all", "median_of_most"], ["ranks_all", "median_of_most"]]);
  assert.deepEqual(find(Object.fromEntries(all.map((m) => [m, GONE]))).rows.find((x) => x.market === BTC).stuck, S.map((s) => s.name));
});

test("the words: delisted or not confirmed, since when, who is stuck, who skips it", () => {
  assert.equal(unreadLine(find({ [WLD]: GONE }, [WLD]).rows[0], NOW),
    "WLD: Orderly has delisted it, not read since 2026-12-23 08:00 UTC (36h). Can't trade at all without it: ranks_all. Stop it or fix the read. 2 running strategies skip it and trade their other markets.");
  assert.match(unreadLine(find({ [WLD]: GONE }).rows[0], NOW), /^WLD: not read since .* Not confirmed as delisted, so check the brain's logs\.$/);
  assert.match(unreadLine({ market: WLD, lastReadAt: null, stuck: [], skip: ["a"], delisted: true }, NOW), /it has never been read\. 1 running strategy skips it and trades its other markets\.$/);
  assert.match(unreadLine(find({ [BTC]: GONE }).rows[0], NOW), /take their trend from BTC/);
  assert.match(unreadLine({ market: WLD, lastReadAt: GONE, stuck: Array.from({ length: 9 }, (_, i) => `s${i}`), skip: [] }, NOW), /s5 and 3 more\. Stop them/);
});

test("said once, again when it gets worse or is confirmed, and once when it comes back", () => {
  const plain = find({ [WLD]: GONE }), confirmed = find({ [WLD]: GONE }, [WLD]);
  const first = unreadAlerts({}, plain, NOW);
  assert.deepEqual(first.map((a) => a.key), [`unread:${WLD}`]);
  const st = unreadState({}, plain);
  assert.deepEqual(unreadAlerts(st, plain, NOW + H), [], "nothing new an hour later");
  assert.equal(unreadAlerts(st, confirmed, NOW).length, 1, "now confirmed delisted");
  const st2 = unreadState(st, confirmed);
  assert.deepEqual(unreadAlerts(st2, plain, NOW), [], "one unsure answer after that isn't news");
  assert.deepEqual(unreadAlerts(unreadState(st2, plain), confirmed, NOW), [], "and neither is hearing it again");
  assert.equal(unreadAlerts(st2, find({ [WLD]: GONE, [SOL]: GONE }, [WLD]), NOW).length, 2, "a strategy newly stuck on WLD, and SOL itself");
  assert.deepEqual(unreadAlerts(st2, find(), NOW).map((a) => a.text), ["WLD is being read again."]);
  assert.deepEqual(unreadAlerts(st2, { rows: [], failed: [], watched: [BTC] }, NOW), [], "nobody trades it any more: not 'read again'");
});

test("a failed check is never good news and never a second alert", () => {
  const st = unreadState({}, find({ [WLD]: GONE }, [WLD]));
  const blind = find({ [WLD]: undefined });
  assert.deepEqual(unreadAlerts(st, blind, NOW), []);
  assert.deepEqual(unreadState(st, blind), st, "what was known is kept");
  assert.deepEqual([unreadAlerts(st, null, NOW), unreadState(st, null)], [[], st]);
});

test("the very first run ever says only what is stuck, never a burst", () => {
  assert.equal(unreadAlerts(null, find({ [WLD]: GONE }), NOW).length, 1);
  const none = { ...find({ [WLD]: GONE }) }; none.rows = none.rows.map((r) => ({ ...r, stuck: [] }));
  assert.deepEqual(unreadAlerts(null, none, NOW), []);
});
