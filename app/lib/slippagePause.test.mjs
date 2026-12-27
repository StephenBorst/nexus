import test from "node:test";
import assert from "node:assert/strict";
import * as S from "./slippagePause.mjs";
import { slipRecord, pushSlip } from "./slippage.mjs";
import { agentStory } from "./agentStory.mjs";
import { decisionText, logSkip } from "./skipLog.mjs";
import { afterForcedClose } from "./autoPause.mjs";
import { ENTRY_SLIPPAGE, MAX_COST_BPS } from "../../workers/nexus-agent-exec/entryQuality.mjs";
import { housePaperConfig, HOUSE_PAPER_IDS } from "./housePaper.mjs";

const T = Date.UTC(2026, 11, 27, 12), MIN = 60_000, ETH = "PERP_ETH_USDC", LIVE = { mode: "AUTONOMOUS" };
/** Fills, oldest first as they happened, a minute apart, the last one now → the list exec keeps. */
const list = (...bps) => bps.reduce((l, b, i) => [{ t: T - (bps.length - 1 - i) * MIN, symbol: ETH, bps: Math.abs(b), ...(b < 0 ? { late: true } : {}) }, ...l], []);
const breach = (l, o = {}) => S.slipBreach(l, { now: T, ...o });

test("one fill 1% or more worse pauses; just under it doesn't", () => {
  assert.deepEqual(breach(list(100)), { at: T, symbol: ETH, bps: 100, kind: "fill" });
  assert.equal(breach(list(99.9)), null); assert.equal(breach([]), null); assert.equal(breach(null), null);
});
test("three of the last five at 0.3% or more pause; two, or three spread over six, don't; good fills never do", () => {
  assert.deepEqual(breach(list(30, 2, 45, 0, 31)), { at: T, symbol: ETH, bps: 31, kind: "repeat", hits: 3, of: 5 });
  assert.equal(breach(list(40, 40, 40)).of, 3, "three in a row don't wait for five");
  assert.equal(breach(list(40, 2, 40)), null); assert.equal(breach(list(40, 1, 1, 40, 1, 40)), null);
  assert.equal(breach(list(40, 40, 29.9)), null, "the fill that just came in has to be one of them");
  assert.equal(breach([{ t: T, symbol: ETH, bps: -250 }]), null, "better than its price is never a breach");
});
test("not counted: a late close, fills from before the agent was switched on, fills over a week old, junk", () => {
  assert.equal(breach(list(-900)), null); assert.equal(breach(list(40, 40, -40)), null);
  assert.equal(breach(list(40, -40, 40)), null); assert.equal(breach(list(40, 40, 40), { since: T - 1.5 * MIN }), null);
  assert.equal(breach(list(150), { since: T }), null);
  assert.equal(breach([...list(40), { t: T - S.SLIP_RECENT_MS, bps: 90 }, { t: T - S.SLIP_RECENT_MS, bps: 90 }]), null);
  assert.equal(breach([{ t: T, bps: NaN }]), null); assert.equal(breach([null, { t: T, bps: 200 }]), null);
  assert.equal(breach(pushSlip([{ t: T - 9 * MIN, symbol: ETH, bps: 500 }], slipRecord({ t: T, symbol: ETH, direction: "LONG", kind: "close", mark: 100, fill: { price: 100, source: "exchange" } }))), null, "an old bad fill isn't found again by the next good one");
});
test("only an agent that opens real trades by itself is ever paused", () => {
  assert.equal(S.opensLive(LIVE), true);
  for (const mode of ["PAPER", "dry_run", "Dry Run", "ASSISTED"]) assert.equal(S.opensLive({ mode }), false, mode);
  assert.equal(S.opensLive(null), false);
  for (const read of Object.keys(HOUSE_PAPER_IDS)) assert.equal(S.opensLive(housePaperConfig(read)), false, read);
});
test("switching the agent on again ends the pause", () => {
  const p = breach(list(120));
  assert.equal(S.slipPauseOf({ slip_pause: p, activated_at: T - 1 }), p); assert.equal(S.slipPauseOf({ slip_pause: p }), p);
  assert.equal(S.slipPauseOf({ slip_pause: p, activated_at: T + 1 }), null); assert.equal(S.slipPauseOf({}), null); assert.equal(S.slipPauseOf(null), null);
});

const SAY = {
  fill: "New live trades paused after ETH: it filled 1.32% worse than the price it was decided on (limit 1%)",
  repeat: "New live trades paused after ETH: 3 of the last 5 live fills were 0.3% or more worse than the price they were decided on",
};
test("the skip log says it in plain English, with its numbers and without", () => {
  for (const [kind, n] of [["fill", { bps: 132, kind: "fill" }], ["repeat", { bps: 41, kind: "repeat", hits: 3, of: 5 }]]) {
    const s = {}; assert.equal(logSkip(s, { by: "slippage_pause", symbol: ETH, n }, T), true); assert.equal(decisionText(s.skip_log[0]), SAY[kind]);
  }
  assert.equal(decisionText({ kind: "skip", by: "slippage_pause" }), "New live trades paused: it filled too far worse than the price it was decided on (limit 1%)");
  assert.equal(decisionText({ kind: "skip", by: "slippage_pause", symbol: ETH, n: { bps: 132, kind: "fill", add: true } }), "Skipped a safety order on ETH: it filled 1.32% worse than the price it was decided on (limit 1%)");
});
test("the Agent tab: paused while it finishes a trade, then why it is off; two forced closes still speak first; nothing on paper", () => {
  const p = { ...breach(list(132)) }, on = { active: true, slip_pause: p, current_position: { symbol: ETH, direction: "SHORT", entry_price: 2000, opened_at: T } };
  const status = (state, config = LIVE) => agentStory({ config, state, now: T }).lines[0].text;
  assert.equal(status(on), "Paused: it opens nothing new, and manages your short ETH until it closes. ETH filled 1.32% worse than the price it was decided on (limit 1%).");
  assert.equal(status({ active: false, slip_pause: p }), "Paused itself 2026-12-27 at 12:00 UTC. ETH filled 1.32% worse than the price it was decided on (limit 1%). Nothing opens until you activate it again.");
  assert.match(status({ slip_pause: p, ...afterForcedClose({ forced_closes: [T - 1] }, T) }), /no stop would rest/);
  assert.match(status({ active: true, slip_pause: p }, { mode: "PAPER" }), /^Running on paper/);
  assert.match(status({ active: true, slip_pause: p, activated_at: T + 1 }), /^Live:/);
  const said = agentStory({ config: LIVE, state: { ...on, skip_log: [{ at: T, kind: "skip", by: "slippage_pause", symbol: ETH, n: { bps: 132, kind: "fill" } }] }, now: T }).lines.filter((l) => /1\.32%/.test(l.text));
  assert.equal(said.length, 1, "said once");
});
test("the message to its owner", () => {
  const p = breach(list(132));
  assert.equal(S.slipAlert(p, { symbol: ETH, direction: "LONG" }), "⏸ <b>The agent paused itself</b>\nETH filled 1.32% worse than the price it was decided on (limit 1%). It still manages your long ETH to its exit, then switches off. Nothing new opens until you activate it again in the Lab.");
  assert.match(S.slipAlert({ ...p, kind: "repeat", hits: 3, of: 4, bps: 40 }, null), /\n3 of the last 4 live fills were 0\.3% or more worse than the price they were decided on\. It holds nothing now\. Nothing new opens/);
});
test("the numbers fit the entry checks they stand beside", () => {
  assert.equal(S.SLIP_HIGH_BPS, MAX_COST_BPS, "past what the entry check lets a trade cost");
  assert.ok(S.SLIP_FILL_BPS > ENTRY_SLIPPAGE * 1e4, "above the cap every live entry carries");
});
