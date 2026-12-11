// Volume surges on the Wire (borst 2026-12-11, graduated from the shadow week): plain words, no direction, BTC / ETH / SOL
// only, at most 3 rows a UTC day. Rules: volumeSurge.mjs surgeWireRows. Run: node --test app/lib/surgeWire.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { surgeWireRows, TRACK_15M, SURGE_WIRE_MAX_PER_DAY, SURGE_WIRE_LINE, SHADOW_TARGET_PER_DAY, BAR_MS } from "./volumeSurge.mjs";
import { WIRE_KINDS, WIRE_FILTERS, filterWire, wireSummary } from "./wire.mjs";

const T0 = Date.parse("2026-12-11T15:30:00Z");
const NOW = T0 + 20 * 60_000;
const ev = (id, first, members, extra = {}) => ({ id, group: "crypto-majors", first, last: first, members, seenAt: first, updatedAt: first, ...extra });
const m = (rvol, movePct = 1.7, impulse = 2.3) => ({ t: T0, rvol, movePct, impulse });
// The words a reader sees on a row.
const WORDS = (rows) => rows.flatMap((r) => [r.title, r.detail, r.source, r.graded]).join(" ");
const DIRECTION = /\b(up|down|rose|fell|rise|drop(ped)?|bull\w*|bear\w*|break(out|down)?|pump\w*|dump\w*|long|short|buy\w*|sell\w*|rall\w*|crash\w*|squeez\w*|surg(es|ed|ing)? (higher|lower)|signal|edge|proven)\b/i;

test("one track: BTC / ETH / SOL; NVDA dropped, and an old NVDA event in the log is never a Wire row", () => {
  assert.deepEqual([...TRACK_15M.coins], ["BTC", "ETH", "SOL"]);
  const rows = surgeWireRows([
    ev("surge-us-equity-20261211-1530", T0, { NVDA: m(307, 3.1) }),
    ev("surge-crypto-majors-20261211-1530", T0, { BTC: m(70.4, -1.72), NVDA: m(200, 2) }),
  ], { now: NOW });
  assert.equal(rows.length, 1, "an NVDA-only event has no row");
  assert.deepEqual(rows[0].coins, ["BTC"], "a mixed event keeps only the track's own markets");
});

test("a row in plain words: the volume fact, the size of the move, no side, no sign", () => {
  const [r] = surgeWireRows([ev("surge-crypto-majors-20261211-1530", T0, { BTC: m(70.4, -1.72, 2.31) }, { macro: "within 30m of 08:30 ET macro release (CPI m/m)" })], { now: NOW, paperOpen: () => 2 });
  assert.equal(r.kind, "SURGE");
  assert.equal(r.id, "surge-crypto-majors-20261211-1530");
  assert.equal(r.coin, "BTC");
  assert.equal(r.title, "BTC-PERP traded 70x its usual 15-minute volume");
  assert.equal(r.detail, "Price moved 1.7% in that bar, 2.3x the average size of the 14 bars before it. Within 30m of 08:30 ET macro release (CPI m/m). 2 of our paper reads hold a BTC trade now.");
  assert.equal(r.t, T0 + BAR_MS, "dated when the bar closed");
  assert.equal(r.graded, SURGE_WIRE_LINE);
  assert.match(r.graded, /^A measured surge, not a read\./);
  // The same words for a down bar and an up bar: size, never a side.
  const [down] = surgeWireRows([ev("a", T0, { BTC: m(70.4, -1.72) })], { now: NOW });
  const [up] = surgeWireRows([ev("a", T0, { BTC: m(70.4, 1.72) })], { now: NOW });
  assert.equal(down.detail, up.detail);
  assert.doesNotMatch(WORDS([r, down, up]), DIRECTION);
  assert.doesNotMatch(WORDS([r]), /[a-z]_[a-z]/, "no snake_case");
  assert.doesNotMatch(WORDS([r]), /[+−-]\d/, "no signed number");
  assert.doesNotMatch(WORDS([r]), /[\u{1F300}-\u{1FAFF}]/u, "no emoji");
});

test("two or three markets in one event are one row, each with its own volume", () => {
  const [r] = surgeWireRows([ev("g", T0, { BTC: m(70.4, 1.7), ETH: m(31.2, -2.2), SOL: m(12.9, 3.1) })], { now: NOW, paperOpen: () => 3 });
  assert.equal(r.title, "BTC-PERP, ETH-PERP and SOL-PERP traded far above their usual 15-minute volume");
  assert.equal(r.detail, "BTC-PERP 70x its usual volume, price moved 1.7% in the bar; ETH-PERP 31x its usual volume, price moved 2.2% in the bar; SOL-PERP 13x its usual volume, price moved 3.1% in the bar.");
  assert.deepEqual(r.coins, ["BTC", "ETH", "SOL"]);
  assert.equal(r.coin, "BTC", "the lead is the biggest volume");
  assert.doesNotMatch(r.detail, /paper reads/, "a paper count is only said for a single market");
  assert.doesNotMatch(WORDS([r]), DIRECTION);
});

test("the paper count is the true count or nothing: unread and zero are left out, never printed as 0", () => {
  const one = (paperOpen) => surgeWireRows([ev("a", T0, { SOL: m(14, 0.9) })], { now: NOW, paperOpen })[0].detail;
  assert.match(one(() => 1), /1 of our paper reads holds a SOL trade now\.$/);
  assert.match(one(() => 4), /4 of our paper reads hold a SOL trade now\.$/);
  assert.doesNotMatch(one(() => null), /paper/);
  assert.doesNotMatch(one(() => 0), /paper|0 of/);
});

test("the cap: 3 rows a UTC day, the earliest first, a day over it says so; another day starts over", () => {
  assert.equal(SURGE_WIRE_MAX_PER_DAY, 3);
  assert.equal(SURGE_WIRE_MAX_PER_DAY, SHADOW_TARGET_PER_DAY, "the shadow week's target is the Wire's cap");
  const at = (h, min = 0) => Date.parse(`2026-12-11T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00Z`);
  const day = [1, 3, 6, 9, 12].map((h, i) => ev(`e${i}`, at(h), { [["BTC", "ETH", "SOL", "BTC", "ETH"][i]]: m(20 + i) }));
  const NOW2 = at(14);
  const rows = surgeWireRows(day, { now: NOW2 });
  assert.deepEqual(rows.map((r) => r.id), ["e0", "e1", "e2"], "the earliest 3 stay, in order");
  assert.match(rows[2].detail, /2 more volume surges on 2026-12-11 \(UTC\) held back: the Wire shows 3 a day\.$/, "a day over the cap says so, never silent");
  assert.doesNotMatch(rows[0].detail + rows[1].detail, /held back/);
  // A row never vanishes when a bigger or later one arrives: the same 3 ids.
  const more = surgeWireRows([...day, ev("e5", at(13), { BTC: m(500) })], { now: NOW2 });
  assert.deepEqual(more.map((r) => r.id), ["e0", "e1", "e2"]);
  assert.match(more[2].detail, /3 more volume surges/);
  // Exactly the cap = no note; the next UTC day counts from zero.
  const three = surgeWireRows(day.slice(0, 3), { now: NOW2 });
  assert.ok(three.every((r) => !/held back/.test(r.detail)));
  const next = surgeWireRows([...day.slice(0, 3), ev("n0", Date.parse("2026-12-12T00:30:00Z"), { BTC: m(40) })], { now: Date.parse("2026-12-12T01:00:00Z") });
  assert.deepEqual(next.map((r) => r.id), ["e0", "e1", "e2", "n0"]);
});

test("same id every build (a later bar updates the row in place); nothing from the future; bad rows are dropped", () => {
  const a = surgeWireRows([ev("same", T0, { BTC: m(40) })], { now: NOW })[0];
  const b = surgeWireRows([ev("same", T0, { BTC: m(55) }, { last: T0 + BAR_MS })], { now: NOW + BAR_MS })[0];
  assert.equal(a.id, b.id);
  assert.ok(b.t > a.t && b.title.includes("55x"));
  assert.deepEqual(surgeWireRows([ev("future", NOW + 3 * 3600_000, { BTC: m(40) })], { now: NOW }), []);
  assert.deepEqual(surgeWireRows([{ id: "x" }, null, ev("nomembers", T0, {})], { now: NOW }), []);
  assert.deepEqual(surgeWireRows(null, { now: NOW }), []);
});

test("on the Wire: its own Volume tag, in Markets and All, counted in the summary, never in Reads & calls", () => {
  assert.equal(WIRE_KINDS.SURGE, "Volume");
  const rows = surgeWireRows([ev("a", T0, { ETH: m(31) })], { now: NOW });
  assert.equal(filterWire(rows, "markets").length, 1);
  assert.equal(filterWire(rows, "all").length, 1);
  assert.equal(filterWire(rows, "pipeline").length, 0);
  assert.equal(filterWire(rows, "news").length, 0);
  assert.ok(WIRE_FILTERS.find((f) => f.id === "markets").kinds.includes("SURGE"));
  assert.match(wireSummary(rows, null, NOW), /1 volume surge/);
  assert.match(wireSummary([...rows, ...surgeWireRows([ev("b", T0 + BAR_MS, { BTC: m(30) })], { now: NOW })], null, NOW), /2 volume surges/);
});
