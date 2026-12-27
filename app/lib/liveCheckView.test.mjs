import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveCheckView, monoParts, troubleSeverity } from "./liveCheckView.mjs";

const row = (id, status) => ({ id, status, line: "x" });

test("a warning never blocks; a block, an unknown status or a not-ready answer does", () => {
  assert.equal(liveCheckView({ ready: true, items: [row("key", "pass"), row("price", "warn")] }).blocked, false);
  assert.equal(liveCheckView({ ready: true, items: [row("funds", "block")] }).blocked, true);
  assert.equal(liveCheckView({ ready: true, items: [row("funds", "odd")] }).blocked, true);
  assert.equal(liveCheckView({ items: [row("key", "pass")] }).blocked, true);
  assert.equal(liveCheckView({ ready: true, items: [] }), null);
  assert.equal(liveCheckView(null), null);
});

test("numbers are split out and the sentence is kept whole", () => {
  const line = "You have $1,234.50 free. A fill is 0.3% off, 30 bps.";
  const parts = monoParts(line);
  assert.equal(parts.join(""), line);
  assert.deepEqual(parts.filter((_, i) => i % 2), ["$1,234.50", "0.3%", "30 bps"]);
});

test("critical only when an open live trade is at risk", () => {
  const pos = { symbol: "PERP_ETH_USDC" };
  assert.equal(troubleSeverity({ current_position: pos, account_trouble: { kind: "key" } }), "critical");
  assert.equal(troubleSeverity({ current_position: { ...pos, margin_low: { kind: "liq" } } }), "critical");
  assert.equal(troubleSeverity({ current_position: { ...pos, margin_low: { kind: "free" } } }), "watch");
  assert.equal(troubleSeverity({ account_trouble: { kind: "key" } }), "watch");
  assert.equal(troubleSeverity({ current_position: { ...pos, close_progress: { reason: "SL" } } }), "watch", "a close a moment old");
  assert.equal(troubleSeverity({ current_position: { ...pos, close_progress: { reason: "SL", alerts: 1 } } }), "critical");
  assert.equal(troubleSeverity({ current_position: { ...pos, paper: true, close_progress: { reason: "SL", alerts: 1 } } }), "watch");
  assert.equal(troubleSeverity({ stuck: { symbol: "PERP_ETH_USDC", at: 1 } }), "watch"); assert.equal(troubleSeverity({ stuck: { symbol: "PERP_ETH_USDC", at: 1 }, kill_attempts: 1 }), "critical"); assert.equal(troubleSeverity({ stuck: { symbol: "PERP_ETH_USDC", at: 1, said: 2 } }), "critical");
});

test("the box holds Go live until the check passes, and links a key problem to Settings", () => {
  const read = (f) => readFileSync(new URL("../pages/lab/" + f, import.meta.url), "utf8");
  assert.match(read("LiveArmingConfirm.tsx"), /\(keyOnly \|\| preflightOk\) && key\.ok/);
  assert.match(read("LivePreflightCard.tsx"), /\/live-check/);
  assert.match(read("LivePreflightCard.tsx"), /to="\/portfolio\/setting"/);
});

test("Orderly being away is a watch, not an alarm", () => {
  assert.equal(troubleSeverity({ current_position: { symbol: "PERP_ETH_USDC" }, account_trouble: { kind: "reads", away: true } }), "watch");
});
