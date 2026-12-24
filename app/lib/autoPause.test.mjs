import test from "node:test";
import assert from "node:assert/strict";
import { afterForcedClose, autoPauseLine, FORCED_CLOSE_WINDOW_MS } from "./autoPause.mjs";
import { agentStory } from "./agentStory.mjs";

const T = Date.UTC(2026, 11, 24, 12);
test("the second forced close inside 24h pauses; one, or two a day apart, doesn't", () => {
  const one = afterForcedClose({}, T); assert.deepEqual(one, { forced_closes: [T] });
  const two = afterForcedClose(one, T + FORCED_CLOSE_WINDOW_MS - 1);
  assert.equal(two.active, false); assert.equal(two.auto_pause.count, 2);
  assert.deepEqual(afterForcedClose(one, T + FORCED_CLOSE_WINDOW_MS), { forced_closes: [T + FORCED_CLOSE_WINDOW_MS] });
  assert.deepEqual(afterForcedClose({ forced_closes: "bad" }, T), { forced_closes: [T] });
});
test("the Agent tab says why it is off, and never while it runs", () => {
  const state = { ...afterForcedClose({ forced_closes: [T - 1] }, T) };
  assert.match(agentStory({ config: { mode: "AUTONOMOUS" }, state, now: T }).lines[0].text, /^Paused itself 2026-12-24 at 12:00 UTC: 2 positions/);
  assert.equal(autoPauseLine({ ...state, active: true }), null); assert.equal(autoPauseLine({ active: false }), null);
});
