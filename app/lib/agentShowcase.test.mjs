// agentShowcase.mjs: counts and states only; unread never 0.
// Run: node --test app/lib/agentShowcase.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readTitle, paperRows, publicShowcaseRows, haltLine, liveLine, runsSummary } from "./agentShowcase.mjs";

test("read titles", () => {
  assert.equal(readTitle("oi_div_reversal_4h"), "OI divergence 4h");
  assert.equal(readTitle("level_reclaim"), "Level reclaim");
  assert.equal(readTitle("rsi_reset_deep"), "RSI reset");
  assert.equal(readTitle("smart_consensus_2x"), "Smart money 2x");
  assert.equal(readTitle("bb_rsi_momentum"), "BB + RSI momentum");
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
  assert.match(runsSummary(r), /^5 strategies, each with its own paper agent · 1 open now\.$/);
  assert.equal(paperRows(null).unread, true);
  assert.equal(runsSummary(paperRows(null)), "The paper runs are unread right now.");
});

test("publicShowcaseRows: win rate + PnL (+ optional R), <5 closed renders — and sorts last, rest sorted PnL desc", () => {
  const base = [
    { id: "small", title: "Small", count: 4, open: true, unread: false },
    { id: "loss", title: "Loss", count: 12, open: false, unread: false },
    { id: "win_hi", title: "Win Hi", count: 20, open: false, unread: false },
    { id: "win_lo", title: "Win Lo", count: 8, open: false, unread: false },
    { id: "unread", title: "Unread", count: null, open: false, unread: true },
  ];
  const board = [
    { axis: "small", closed: 4, all: { usd: "+$999", tone: "pos" }, sort: { all: 999, winPct: 100 }, unread: false },
    { axis: "loss", closed: 12, all: { usd: "−$45", tone: "neg" }, sort: { all: -45, winPct: 33.3 }, unread: false },
    { axis: "win_hi", closed: 20, all: { usd: "+$210", tone: "pos" }, sort: { all: 210, winPct: 55.2, r: 2.4 }, unread: false },
    { axis: "win_lo", closed: 8, all: { usd: "+$80", tone: "pos" }, sort: { all: 80, winPct: 50.0 }, unread: false },
    { axis: "unread", closed: 10, all: { usd: "+$50", tone: "pos" }, sort: { all: 50, winPct: 60 }, unread: true },
  ];
  const out = publicShowcaseRows(base, board);
  assert.deepEqual(out.map((r) => r.id), ["win_hi", "win_lo", "loss", "small", "unread"]);
  assert.equal(out[0].winText, "55% win");
  assert.equal(out[0].netText, "+$210");
  assert.equal(out[0].netTone, "pos");
  assert.equal(out[0].rText, "+2.4R");
  assert.equal(out[1].rText, null);
  assert.equal(out[2].winText, "33% win");
  assert.equal(out[2].netText, "−$45");
  assert.equal(out[2].netTone, "neg");
  assert.equal(out[3].winText, "—");
  assert.equal(out[3].netText, "—");
  assert.equal(out[4].winText, "—");
  assert.equal(out[4].netText, "—");
});

test("halt + live lines: unread is said, never a default", () => {
  assert.equal(haltLine(null).paused, null);
  assert.equal(haltLine({ halted: true }).paused, true);
  assert.match(haltLine({ halted: false }).text, /open/);
  assert.equal(liveLine(null), "Live agents: unread right now.");
  assert.equal(liveLine({ count: 0 }), "No live agent is publishing a position right now.");
  assert.equal(liveLine({ count: 2 }), "2 live agents are publishing their positions right now.");
});

test("18 of 19: a registered read with no paper agent is named, never a silent count (borst 2026-12-05)", () => {
  const r = paperRows({ runs: { a_read: { count: 3, target: 30 }, b_read: { count: 1, target: 30, open: true } } }, ["a_read", "b_read", "session_momentum"]);
  assert.deepEqual(r.missing, ["NY open drive"]);
  assert.equal(runsSummary(r), "2 of 3 strategies run their own paper agent (NY open drive has none) · 1 open now.");
  const all = paperRows({ runs: { a_read: { count: 3 } } }, ["a_read"]);
  assert.match(runsSummary(all), /^1 strategies, each with its own paper agent/);
});
