// Open interest by venue: the numbers and every string the coin panel prints. Run: node --test app/lib/venueOi.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { venueReading, venueOiView, AGE_SHOWN_MS, CHANGE_MAX_AGE_MS, NO_CHANGE_NOTE, VENUE_OI_NOTE } from "./venueOi.mjs";

const H = 3600_000, MIN = 60_000, T = Date.UTC(2026, 11, 26, 12, 3);
/** n hourly readings ending at T, coins growing by 1 each, at $2 a coin. */
const hourly = (n, coins = 100) => Array.from({ length: n }, (_, i) => ({ at: T - (n - 1 - i) * H, coins: coins + i, usd: 2 * (coins + i) }));
const view = (venues, { unread = [], now = T } = {}) => venueOiView({ venues, unread }, now);

test("no 24h change until a reading from 24 hours before exists, at every count on the way", () => {
  for (let n = 1; n <= 24; n++) {
    const r = venueReading(hourly(n));
    assert.equal(r.changePct, null, `${n} readings`);
    assert.equal(view({ hyperliquid: r }).rows[1].change, "—");
  }
  assert.equal(venueReading(hourly(25)).changePct, 24, "the 25th closes the first full day: 100 → 124 coins");
});

test("the change is in coins: a price move alone is 0.0%, and a real zero is told from an unread one", () => {
  const rows = hourly(25).map((r, i) => ({ ...r, coins: 50, usd: 50 * (1 + i) }));
  assert.equal(venueReading(rows).changePct, 0);
  assert.equal(view({ okx: venueReading(rows) }).rows[2].change, "0.0%");
  assert.equal(view({ okx: { at: T, usd: 1, changePct: -0.01 } }).rows[2].change, "0.0%", "no signed zero");
  assert.equal(view({ okx: { at: T, usd: 1, changePct: -3.26 } }).rows[2].change, "−3.3%");
});

test("a gap at the hour 24 before = no change; a gap in between doesn't matter; order and minute don't matter", () => {
  const rows = hourly(30);
  assert.equal(venueReading(rows.filter((r) => r.at !== T - 24 * H)).changePct, null);
  const full = venueReading(rows);
  assert.deepEqual(venueReading(rows.filter((r) => r.at !== T - 5 * H).reverse()), full);
  assert.equal(venueReading(rows.map((r) => (r.at === T ? { ...r, at: T + 34 * MIN } : r))).changePct, full.changePct, "a reading from the :37 catch-up run");
});

test("a zero, missing or broken number is never a reading and never a base", () => {
  for (const bad of [0, null, undefined, NaN, "5", Infinity]) {
    assert.equal(venueReading([{ at: T, coins: bad, usd: 1 }]), null);
    assert.equal(venueReading(hourly(25).map((r, i) => (i ? r : { ...r, coins: bad }))).changePct, null);
  }
  assert.equal(venueReading(null), null);
});

test("a missed hour says its age; a change more than 3 hours old is dropped, the number stays", () => {
  const r = { at: T, usd: 2_348_712_442, changePct: 1.24 };
  const at = (ms) => view({ hyperliquid: r }, { now: T + ms }).rows[1];
  assert.deepEqual(at(63 * MIN), { id: "hyperliquid", name: "Hyperliquid", value: "$2.3B", change: "+1.2%", age: null });
  assert.equal(at(AGE_SHOWN_MS + MIN).age, "81m old");
  assert.deepEqual([at(2.5 * H).age, at(2.5 * H).change], ["2h old", "+1.2%"]);
  assert.deepEqual([at(CHANGE_MAX_AGE_MS + MIN).age, at(CHANGE_MAX_AGE_MS + MIN).change, at(CHANGE_MAX_AGE_MS + MIN).value], ["3h old", "—", "$2.3B"]);
  assert.equal(at(50 * H).age, "2d old");
  assert.equal(at(-5 * MIN).age, null, "a device clock behind ours");
});

test("unread, never recorded and read are three different rows; nothing ever prints NaN", () => {
  const v = view({ orderly: { at: T, usd: 5e6, changePct: 2 }, hyperliquid: null, okx: null }, { unread: ["okx"] });
  assert.deepEqual(v.rows.map((r) => [r.value, r.change, r.age]), [["$5.0M", "+2.0%", null], ["—", "—", "no reading yet"], ["unread", "—", null]]);
  assert.equal(v.note, `${VENUE_OI_NOTE} ${NO_CHANGE_NOTE}`);
  assert.deepEqual(venueOiView(null, T).rows.map((r) => r.value), ["unread", "unread", "unread"], "a failed read never looks like one still loading");
  const all = { at: T, usd: 1, changePct: 1 };
  assert.equal(view({ orderly: all, hyperliquid: all, okx: all }).note, VENUE_OI_NOTE, "the dash is explained only when one shows");
  for (const b of [null, {}, { venues: {} }, { venues: { okx: { at: T, usd: NaN, changePct: NaN } } }, { venues: { okx: { at: T, usd: 1, changePct: NaN } } }])
    assert.doesNotMatch(JSON.stringify(venueOiView(b, T)), /NaN|undefined|Infinity/);
});

test("the component formats nothing, reads through the one feed, and colours no side green or red", () => {
  const ui = readFileSync(new URL("../components/VenueOpenInterest.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /toFixed|Math\.|C\.pos|C\.neg|setInterval|fetch\(/);
  assert.match(ui, /useFeed<Body>\(recorded \? /, "a coin that isn't recorded asks for nothing");
});
