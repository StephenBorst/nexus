import { test } from "node:test";
import assert from "node:assert/strict";
import { closedPositions } from "./hlPositions.mjs";

const T = Date.UTC(2026, 11, 1);
let id = 0;
/** One fill. `d` = signed size (+ buys), `s` = size held before it. */
const fill = (sec, d, s, { pnl = 0, fee = 0, coin = "BTC", px = 100, dir } = {}) => {
  const e = s + d;
  const words = dir ?? (s === 0 || s * d > 0 ? `Open ${e > 0 ? "Long" : "Short"}` : s * e < 0 ? (s > 0 ? "Long > Short" : "Short > Long") : `Close ${s > 0 ? "Long" : "Short"}`);
  return { tid: ++id, time: T + sec * 1000, coin, px: String(px), sz: String(Math.abs(d)), side: d > 0 ? "B" : "A", startPosition: String(s), dir: words, closedPnl: String(pnl), fee: String(fee) };
};
const sum = (rows) => rows.reduce((s, r) => s + r.pnl, 0);
const slim = (r) => r.positions.map((p) => [p.symbol, p.direction, +p.pnl.toFixed(6), p.qty]);
const noSize = (f) => { const { startPosition: _gone, ...rest } = f; return rest; };

test("a position closed in many pieces is ONE closed position, its money whole and its fees all paid", () => {
  const fills = [fill(0, 10, 0, { fee: 1 }), fill(5, 10, 10, { fee: 1 }), ...Array.from({ length: 20 }, (_, i) => fill(10 + i, -1, 20 - i, { pnl: 3, fee: 0.1, px: 100 + i }))];
  const { positions, booked, unmatched, gaps } = closedPositions(fills);
  assert.equal(positions.length, 1);
  const [p] = positions;
  assert.deepEqual([p.symbol, p.direction, p.side, p.qty, p.openTimestamp, p.timestamp], ["BTC", "LONG", "A", 20, T, T + 29000]);
  assert.equal(+p.pnl.toFixed(6), 56, "60 booked less 2 of opening fees and 2 of closing fees");
  assert.equal(+p.price.toFixed(6), 109.5, "the average exit");
  assert.equal(booked.filter((r) => r.closing).length, 20);
  assert.deepEqual([unmatched, gaps], [0, 0]);
});

test("a flip closes the old side and opens the new one; the fee is split by size", () => {
  const r = closedPositions([fill(0, 2, 0), fill(1, -6, 2, { pnl: 10, fee: 3 }), fill(2, 4, -4, { pnl: 5 })]);
  assert.deepEqual(slim(r), [["BTC", "LONG", 9, 2], ["BTC", "SHORT", 3, 4]]);
  assert.equal(r.positions[1].openTimestamp, T + 1000);
});

test("a position still open isn't counted; what it booked is kept apart", () => {
  const r = closedPositions([fill(0, 10, 0, { fee: 1 }), fill(1, -4, 10, { pnl: 40 })]);
  assert.equal(r.positions.length, 0);
  assert.equal(sum(r.booked.filter((b) => b.open)), 39);
});

test("fills in one millisecond come in any order: same positions", () => {
  const a = [fill(0, 3, 0), fill(1, -1, 3, { pnl: 1 }), fill(1, -1, 2, { pnl: 2 }), fill(1, -1, 1, { pnl: 3 }), fill(1, 5, 0), fill(1, -5, 5, { pnl: 4 })];
  const want = [["BTC", "LONG", 6, 3], ["BTC", "LONG", 4, 5]];
  for (const order of [[0, 1, 2, 3, 4, 5], [0, 5, 4, 3, 2, 1], [0, 3, 5, 1, 4, 2]]) {
    const r = closedPositions(order.map((i) => a[i]));
    assert.deepEqual(slim(r), want);
    assert.equal(r.gaps, 0);
  }
});

test("spot fills are not positions", () => {
  const r = closedPositions([
    fill(0, -5, 5, { coin: "@107", dir: "Sell", pnl: 900 }), fill(1, -5, 5, { coin: "PURR/USDC", dir: "Sell", pnl: 9 }), fill(2, 1, 0, { coin: "HYPE", dir: "Buy" }),
  ]);
  assert.deepEqual([r.positions.length, r.booked.length], [0, 0]);
});

test("rows stored before the size was kept: worked out from the first fill, or from a newer row; never guessed", () => {
  const tape = [fill(0, 2, 0), fill(1, -2, 2, { pnl: 5 }), fill(2, -3, 0), fill(3, 3, -3, { pnl: 7 })];
  const want = slim(closedPositions(tape));
  assert.deepEqual(slim(closedPositions(tape.map(noSize))), want, "the whole tape: starts from flat");
  assert.deepEqual(slim(closedPositions([...tape.slice(0, 3).map(noSize), tape[3]], { completeFrom: T })), want, "a partial tape: walked back from the newer row");
  const blind = closedPositions(tape.map(noSize), { completeFrom: T });
  assert.deepEqual([blind.positions.length, blind.unmatched, sum(blind.booked)], [0, 2, 12], "nothing to start from: left out and counted, the money still said");
});

test("a tape that starts mid-position: it counts when it closes, with no opening time", () => {
  const [p] = closedPositions([fill(0, -1, 3, { pnl: 1 }), fill(1, -2, 2, { pnl: 1 })], { completeFrom: T }).positions;
  assert.equal(p.pnl, 2);
  assert.equal(p.openTimestamp, undefined);
});

test("fills Hyperliquid's list skipped: a position whose last close is missing still closed, and the gap is counted", () => {
  const r = closedPositions([fill(0, 5, 0), fill(1, -3, 5, { pnl: 6 }), fill(9, -1, 0), fill(10, 1, -1, { pnl: 2 })]);
  assert.deepEqual(slim(r), [["BTC", "LONG", 6, 3], ["BTC", "SHORT", 2, 1]]);
  assert.equal(r.gaps, 1);
});

test("200 seeded tapes: every dollar is in exactly one closed or open position, and the count is right", () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 200; k++) {
    const fills = [], held = { A: 0, B: 0, C: 0 };
    let closes = 0, sec = 0;
    for (let i = 0; i < 120; i++) {
      const coin = "ABC"[Math.floor(rnd() * 3)], s = held[coin];
      const d = (rnd() < 0.5 ? 1 : -1) * (1 + Math.floor(rnd() * 4)), e = s + d;
      if (s !== 0 && (e === 0 || s * e < 0)) closes++;
      fills.push(fill(sec += rnd() < 0.4 ? 0 : 1, d, s, { coin, pnl: s * d < 0 ? Math.round((rnd() - 0.5) * 100) : 0, fee: rnd() }));
      held[coin] = e;
    }
    const direct = fills.reduce((a, f) => a + Number(f.closedPnl) - Number(f.fee), 0);
    const r = closedPositions(fills);
    assert.equal(r.positions.length, closes, `tape ${k}`);
    assert.ok(Math.abs(sum(r.booked) - direct) < 1e-6);
    assert.ok(Math.abs(sum(r.positions) + sum(r.booked.filter((b) => b.open)) - direct) < 1e-6);
  }
});

test("nothing in, nothing out", () => {
  for (const v of [undefined, null, [], [null]]) assert.deepEqual(closedPositions(v), { positions: [], booked: [], unmatched: 0, gaps: 0, openDays: 0 });
});
