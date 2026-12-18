import test from "node:test";
import assert from "node:assert/strict";
import { cleanEventSlug, EVENT_SLUG_LABELS, humanSignalMode, SIGNAL_MODE_LABELS } from "../app/config/displayLabels.ts";

test("cleanEventSlug maps known event slugs to clean plain-English titles", () => {
  assert.equal(cleanEventSlug("macro_window"), "Macro window");
  assert.equal(cleanEventSlug("weekend_drift"), "Weekend drift");
  assert.equal(cleanEventSlug("session_open"), "Session open");
  assert.equal(cleanEventSlug("session_fade"), "Session fade");
  assert.equal(cleanEventSlug("vol_expansion"), "Volatility expansion");
  assert.equal(cleanEventSlug("liquidity_sweep"), "Liquidity sweep");
  assert.equal(cleanEventSlug("basis_dislocation"), "Basis dislocation");
  assert.equal(cleanEventSlug("funding_extreme"), "Funding extreme");
});

test("cleanEventSlug handles unknown slugs, empty strings, and undefined/null cleanly", () => {
  assert.equal(cleanEventSlug("unknown_event_slug"), "Unknown event slug");
  assert.equal(cleanEventSlug("simple"), "Simple");
  assert.equal(cleanEventSlug(""), "");
  assert.equal(cleanEventSlug(undefined), "");
  assert.equal(cleanEventSlug(null), "");
});

test("humanSignalMode maps known signal modes to title-cased labels", () => {
  assert.equal(humanSignalMode("MOMENTUM"), "Momentum");
  assert.equal(humanSignalMode("MEAN_REVERSION"), "Mean Reversion");
  assert.equal(humanSignalMode("BREAKOUT"), "Breakout");
  assert.equal(humanSignalMode("TREND_FOLLOWING"), "Trend Following");
  assert.equal(humanSignalMode("CROSSOVER"), "Crossover");
  assert.equal(humanSignalMode("VOLATILITY"), "Volatility");
});

test("humanSignalMode handles unknown modes, empty strings, and undefined/null cleanly", () => {
  assert.equal(humanSignalMode("CUSTOM_REGIME"), "Custom regime");
  assert.equal(humanSignalMode(""), "");
  assert.equal(humanSignalMode(undefined), "");
  assert.equal(humanSignalMode(null), "");
});
