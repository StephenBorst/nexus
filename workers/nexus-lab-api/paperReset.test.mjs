import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resetPaperRecord } from "./paperReset.mjs";

const NOW = Date.UTC(2026, 11, 24, 12);
const state = (over = {}) => ({ active: true, daily_pnl: -48, daily_r: -2, trades_today: 4, last_reset: 5, live_slip: [1], paper_trades: [{}, {}],
  paper_agg: { trades: 9, wins: 4, net: 3, firstTradeAt: 1, lastTradeAt: 2 }, current_position: { paper: true }, ...over });

test("a paper agent: record, totals and the day all start clean; what was wiped is logged", () => {
  const s = state();
  assert.equal(resetPaperRecord(s, { mode: "PAPER", now: NOW }), 2);
  assert.deepEqual([s.daily_pnl, s.daily_r, s.trades_today, s.paper_trades, s.paper_agg, s.current_position, s.paper_reset_at, s.paper_resets], [0, 0, 0, [], null, null, NOW, 1]);
  assert.deepEqual(s.paper_reset_log, [{ at: NOW, cleared: 2, wiped: { trades: 9, wins: 4, net: 3, firstTradeAt: 1, lastTradeAt: 2 } }]);
});

test("a live agent keeps its day: resetting paper can't reopen a daily limit. Same for assisted or an unread mode", () => {
  for (const mode of ["AUTONOMOUS", "ASSISTED", undefined, null]) {
    const live = { paper: false, symbol: "PERP_ETH_USDC" }, s = state({ current_position: live });
    resetPaperRecord(s, { mode, now: NOW });
    assert.deepEqual([s.daily_pnl, s.daily_r, s.trades_today, s.last_reset], [-48, -2, 4, 5], String(mode));
    assert.equal(s.current_position, live); assert.deepEqual(s.paper_trades, []);
  }
});

test("the route passes the STORED mode, and nothing else in lab-api zeroes a running day", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /resetPaperRecord\(state, \{ mode: \(await storedConfig\(\)\)\?\.mode, now: Date\.now\(\) \}\)/);
  assert.doesNotMatch(src, /state\.(daily_pnl|trades_today|daily_r|last_reset)\s*=[^=]/);
});
