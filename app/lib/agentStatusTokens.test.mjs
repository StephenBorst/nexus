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

// borst 2026-12-04 phone check: the caption under DAILY P&L was missing on an INACTIVE agent, and the current-position card
// coloured its border by side. The caption is now always said; the border stays neutral, the word LONG / SHORT wears its side (borst 2026-12-28).
import { dayWindowCaption } from "./agentStory.mjs";
test("the DAILY P&L caption is always said, in every agent state", () => {
  const now = Date.UTC(2026, 11, 4, 19), fmt = (ms) => new Date(ms).toISOString().slice(11, 16);
  assert.equal(dayWindowCaption({ active: true, last_reset: now - 3600e3 }, now, fmt), "since 18:00 · rolling 24h");
  assert.equal(dayWindowCaption({ active: true, last_reset: now - 25 * 3600e3 }, now, fmt), "since 18:00 · resets at its next check");
  assert.equal(dayWindowCaption({ active: true }, now, fmt), "rolling 24h · starts with its first check");
  assert.equal(dayWindowCaption({ active: false, last_reset: now - 3600e3 }, now, fmt), "paused · the day counts while it runs · last day began 18:00");
  assert.equal(dayWindowCaption({ active: false }, now, fmt), "paused · the day counts while it runs");
  assert.equal(dayWindowCaption(null, now, fmt), "paused · the day counts while it runs");
  assert.match(seg, /\{dayWindowCaption\(agentState, Date\.now\(\), clockText\)\}/, "rendered unconditionally");
});

test("the current-position card: neutral border, P&L tone only from money that moved", () => {
  const pos = src.slice(src.indexOf("{hasPosition && agentState?.current_position && ("), src.indexOf("{isActive && !hasPosition && ("));
  assert.ok(pos.length > 500);
  assert.match(pos, /borderColor: C\.borderStrong/);
  assert.match(pos, /color: sideColor\(agentState\.current_position\.direction\)/, "long green, short red, on the word");
  assert.doesNotMatch(pos, /borderColor: sideColor/, "never the border");
  assert.deepEqual(pos.match(/["'`]#[0-9a-fA-F]{3,8}/g) || [], []);
  assert.match(pos, /color: pnlTone\(agentState\.current_position\.pnl_percent \?\? 0\)/);
});
