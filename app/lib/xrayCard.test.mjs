import { test } from "node:test";
import assert from "node:assert/strict";
import { xrayCard, cardVersion, utcStamp, shortAddr } from "./xrayCard.mjs";
import { gradeAllWindows, sinceFirstRead, xraySummary } from "./xrayGrade.mjs";

const DAY = 86400000;
const NOW = Date.UTC(2026, 8, 25, 14, 0);
const W = "0xDa744273F80b22412417F7cfE0503f3d721F987d";
const tr = (daysAgo, pnl) => ({ timestamp: NOW - daysAgo * DAY, pnl });
/** What xraySummary hands the card, from closed positions. */
const read = (closed) => ({ grades: gradeAllWindows(closed, NOW), lifetime: closed.reduce((s, t) => s + t.pnl, 0) });
const many = (n, daysAgo, pnl) => Array.from({ length: n }, () => tr(daysAgo, pnl));

test("graded 30D card shows its parts, lifetime as context, dated", () => {
  const trades = [...many(40, 60, 50), ...many(14, 5, 30), ...many(8, 5, -15)];
  const c = xrayCard({ address: W, summary: read(trades), now: NOW });
  assert.equal(c.kind, "HL");
  assert.equal(c.status, "GRADED");
  assert.deepEqual(c.stats.map((s) => s.label), ["CLOSED POSITIONS", "WIN RATE", "PROFIT FACTOR", "AVG PER POSITION"]);
  assert.deepEqual(c.stats.map((s) => s.value), ["22", "64%", "3.50", "+$13.64"]);
  assert.equal(c.headline, "30D · +$300.00 net");
  assert.ok(!c.stats.map((s) => s.value).includes("+$300.00"), "the headline net never repeats in the stat row");
  assert.equal(c.context, "lifetime +$2300.00 · 62 closed positions");
  assert.equal(c.title, "0xDa74…987d · 30D PF 3.50 · 64% win · 22 closed positions — Wallet X-Ray");
  assert.equal(c.stamp, "Sep 25 · 14:00 UTC");
  assert.match(c.description, /Sep 25 · 14:00 UTC/);
  assert.equal(c.partialNote, null);
  assert.equal(c.address, W.toLowerCase());
});

test("below 30D's minimum the card says ACCRUING — no win rate, no PF", () => {
  const c = xrayCard({ address: W, summary: read([...many(40, 60, 50), ...many(3, 2, 500)]), now: NOW });
  assert.equal(c.status, "ACCRUING");
  assert.equal(c.headline, "30D · ACCRUING");
  const labels = c.stats.map((s) => s.label);
  assert.ok(!labels.includes("WIN RATE") && !labels.includes("PROFIT FACTOR"));
  assert.match(c.title, /30D accruing \(3\/20 closed positions\)/);
});

test("partial tape inside 30D is disclosed on the card", () => {
  const trades = many(25, 3, 10);
  const c = xrayCard({ address: W, summary: read(trades), completeFrom: NOW - 10 * DAY, now: NOW });
  assert.equal(c.partialNote, "partial tape — complete from Sep 15");
  assert.match(c.context, /since Sep 15$/);
  const full = xrayCard({ address: W, summary: read(trades), completeFrom: NOW - 90 * DAY, now: NOW });
  assert.equal(full.partialNote, null, "tape reaching back past 30D ⇒ 30D is complete");
});

test("Orderly-only wallet shows its watched record", () => {
  const track = { building: false, netRealized: 4200, gradedWindows: 26, daysTracked: 27.4, winWindowRate: 62, maxDrawdown: 800 };
  const c = xrayCard({ address: W, track, now: NOW });
  assert.equal(c.kind, "WATCHED");
  assert.equal(c.status, "GRADED");
  assert.equal(c.headline, "27D SINCE FIRST READ · +$4200.00 net");
  assert.deepEqual(c.stats.map((s) => s.value), ["+$155.56", "26", "62%", "-$800.00"]);
  assert.ok(!c.stats.map((s) => s.value).includes("+$4200.00"), "the headline net never repeats in the stat row");
  const young = xrayCard({ address: W, track: { ...track, gradedWindows: 6, daysTracked: 6 }, now: NOW });
  assert.equal(young.status, "ACCRUING");
  assert.equal(young.stats[1].value, "6/20");
});

test("Hyperliquid tape wins over the watched record when both exist", () => {
  const c = xrayCard({ address: W, summary: read(many(25, 3, 10)), track: { building: false, netRealized: 1, gradedWindows: 30 }, now: NOW });
  assert.equal(c.kind, "HL");
});

test("nothing to grade → honest empty card", () => {
  const c = xrayCard({ address: W, now: NOW });
  assert.equal(c.kind, "NONE");
  assert.equal(c.stats.length, 0);
  assert.equal(c.title, "0xDa74…987d — Wallet X-Ray");
  assert.equal(xrayCard({ address: W, track: { building: true, points: 1 }, now: NOW }).kind, "NONE");
});

test("the card shows the page's own read: a position closed in 30 pieces is 1 of 20, its money counted once", () => {
  const f = (i, dir, side, sz, start, pnl) => ({ tid: i, coin: "BTC", px: "1", sz: String(sz), side, time: NOW - DAY + i * 1000, startPosition: String(start), dir, closedPnl: String(pnl), fee: "0" });
  const fills = [f(0, "Open Long", "B", 30, 0, 0), ...Array.from({ length: 30 }, (_, i) => f(i + 1, "Close Long", "A", 1, 30 - i, 2))];
  const c = xrayCard({ address: W, summary: xraySummary({ fills, now: NOW }), now: NOW });
  assert.equal(c.status, "ACCRUING");
  assert.match(c.context, /^1 of 20 closed positions in 30 days · lifetime \+\$60\.00 · 1 closed position$/);
});

test("version key changes when the tape or watched record grows", () => {
  const a = cardVersion({ newestFillTs: 100, fillCount: 10, trackPoints: 3 });
  assert.notEqual(a, cardVersion({ newestFillTs: 101, fillCount: 11, trackPoints: 3 }));
  assert.notEqual(a, cardVersion({ newestFillTs: 100, fillCount: 10, trackPoints: 4 }));
  assert.equal(cardVersion({}), "0-0-0-p");
});

test("helpers", () => {
  assert.equal(shortAddr(W), "0xDa74…987d");
  assert.equal(utcStamp(Date.UTC(2025, 0, 3, 9, 5), NOW), "Jan 3 2025 · 09:05 UTC");
});

test("the Orderly card words its total as 'since first read', never as watched time", () => {
  const track = { building: false, netRealized: 469000, gradedWindows: 26, daysTracked: 129, winWindowRate: 62, maxDrawdown: 800 };
  for (const t of [track, { ...track, gradedWindows: 3 }]) {
    const c = xrayCard({ address: W, track: t, now: NOW });
    for (const s of [c.headline, c.context, c.title, c.description]) {
      assert.match(s, /since first read/i);
      assert.doesNotMatch(s, /watch/i);
    }
  }
});

test("a $0 wallet is flat since first read: ink, no money colour, no sign", () => {
  for (const n of [0, 0.49, -0.49]) {
    assert.deepEqual(sinceFirstRead(n), { tone: "flat", label: "Flat since first read" });
    const c = xrayCard({ address: W, track: { building: false, netRealized: n, gradedWindows: 26, daysTracked: 129, winWindowRate: 0, maxDrawdown: 0 }, now: NOW });
    assert.equal(c.headline, "129D · FLAT SINCE FIRST READ");
    assert.equal(c.headlineTone, "flat");
    assert.deepEqual([c.stats[0].value, c.stats[0].tone], ["$0", "flat"]);
    assert.match(c.title, /flat since first read/);
    assert.match(c.description, /^Flat since first read \(129d\)/);
    const young = xrayCard({ address: W, track: { building: false, netRealized: n, gradedWindows: 3, daysTracked: 3 }, now: NOW });
    assert.deepEqual([young.stats[0].value, young.stats[0].tone], ["$0", "flat"]);
    assert.doesNotMatch(young.description, /[+-]\$/);
  }
  assert.equal(sinceFirstRead(0.5).tone, "pos");
  assert.equal(sinceFirstRead(-0.5).tone, "neg");
});
