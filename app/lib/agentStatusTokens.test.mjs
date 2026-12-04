// The Agent tab's status card, leaderboard standing and guardrail bars wear the shared tokens (borst 2026-12-04):
// no hard-coded hex, green / red only on money that moved ($0.00 is ink), caps fill ink → amber → danger, a missed
// leaderboard criterion is muted (never red: it isn't money).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
const seg = src.slice(src.indexOf("<div style={agentLabelStyle}>AGENT STATUS</div>"), src.indexOf("{hasPosition && agentState?.current_position && ("));

test("status card + standing + guardrails: tokens only, no hex", () => {
  assert.ok(seg.length > 2000, "found the status section");
  assert.deepEqual(seg.match(/["'`]#[0-9a-fA-F]{3,8}/g) || [], [], "no hard-coded colours");
  assert.match(seg, /barColor = \(pct: number\) => pct >= 90 \? C\.warn : pct >= 60 \? SIGNAL\.watch : C\.text\.fog/);
  assert.match(seg, /c\.met \? C\.text\.bright : C\.text\.muted/, "a missed criterion is muted, not red");
});

test("the day's P&L: green / red only when it moved, ink at zero, sign printed", () => {
  assert.match(src, /const pnlTone = \(v: number\) => \(v > 0 \? C\.pos : v < 0 \? C\.neg : C\.text\.bright\)/);
  assert.match(seg, /color: pnlTone\(agentState\?\.daily_pnl \?\? 0\)/);
  assert.match(seg, /\{signedUsd\(agentState\?\.daily_pnl \?\? 0\)\}/);
});
