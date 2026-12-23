// agentShowcase.mjs: counts and states only; unread never 0.
// Run: node --test app/lib/agentShowcase.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readTitle, paperRows, haltLine, liveLine, runsSummary } from "./agentShowcase.mjs";

test("read titles", () => {
  assert.equal(readTitle("oi_div_reversal_4h"), "OI Div Reversal 4h");
  assert.equal(readTitle("level_reclaim"), "Level Reclaim");
  assert.equal(readTitle("rsi_reset_deep"), "RSI Reset Deep");
  assert.equal(readTitle("smart_consensus_2x"), "Smart Consensus 2x");
  assert.equal(readTitle("bb_rsi_momentum"), "BB RSI Momentum");
});

test("paper rows: furthest first, unread last and never counted", () => {
  const r = paperRows({ runs: {
    rsi_reset_deep: { count: 0, target: 30, open: false, house: true },
    level_reclaim: { count: 13, target: 30, open: false },
    oi_div_reversal_4h: { count: 9, target: 30, open: true },
    session_fade: { count: 9, target: 30, open: false, house: true },
    spot_absorb: { unread: true },
  } }, ["rsi_reset_deep", "level_reclaim", "oi_div_reversal_4h", "session_fade", "spot_absorb"]);
  assert.deepEqual(r.rows.map((x) => x.id), ["level_reclaim", "oi_div_reversal_4h", "session_fade", "rsi_reset_deep", "spot_absorb"]);
  assert.equal(r.trades, 31);
  assert.equal(r.openNow, 1);
  assert.equal(r.rows[4].count, null);
  assert.match(runsSummary(r), /^5 strategies, each with its own paper agent · 31 trades so far · 1 open now\.$/);
  assert.equal(paperRows(null).unread, true);
  assert.equal(runsSummary(paperRows(null)), "The paper runs are unread right now.");
});

test("halt + live lines: unread is said, never a default", () => {
  assert.equal(haltLine(null).paused, null);
  assert.equal(haltLine({ halted: true }).paused, true);
  assert.match(haltLine({ halted: false }).text, /open/);
  assert.equal(liveLine(null), "Live agents: unread right now.");
  assert.equal(liveLine({ count: 0 }), "No live agent is publishing a position right now.");
  assert.equal(liveLine({ count: 2 }), "2 live agents are publishing their positions right now.");
});

test("no P&L words or money in the showcase", () => {
  const src = readFileSync(new URL("./agentShowcase.mjs", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(src, /pnl|profit|proven|\bedge\b|usd|dollar/i);
});

test("18 of 19: a registered read with no paper agent is named, never a silent count (borst 2026-12-05)", () => {
  const r = paperRows({ runs: { a_read: { count: 3, target: 30 }, b_read: { count: 1, target: 30, open: true } } }, ["a_read", "b_read", "session_momentum"]);
  assert.deepEqual(r.missing, ["Session Momentum"]);
  assert.equal(runsSummary(r), "2 of 3 strategies run their own paper agent (Session Momentum has none) · 4 trades so far · 1 open now.");
  const all = paperRows({ runs: { a_read: { count: 3 } } }, ["a_read"]);
  assert.match(runsSummary(all), /^1 strategies, each with its own paper agent/);
});
