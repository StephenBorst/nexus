import test from "node:test";
import assert from "node:assert/strict";
import { signalProgress, paperLine, paperWalletsFor, liveSignals } from "./signalProgress.mjs";
import { registrationFor } from "./readPipeline.mjs";

const read = (axis, exitTrades, exitNetBps, over = {}) => ({ axis, numbers: { exitTrades, exitNetBps }, ...over });
const board = (...reads) => ({ pipeline: { reads } });
const on = (...axes) => (axis) => axes.includes(axis);

test("lists only reads the registry switched live, whatever their numbers or the served flag say", () => {
  const sc = board(read("level_reclaim", 42, 25.2, { live: true }), read("oi_coil_break", 400, 90));
  assert.deepEqual(signalProgress(sc), [], "none is live by default");
  const p = signalProgress(sc, {}, on("level_reclaim"));
  assert.deepEqual(p.map((x) => [x.axis, x.trades]), [["level_reclaim", 42]]);
});

test("the paper count is the wallet's closed trades; unread is null, never 0", () => {
  const wallet = registrationFor("level_reclaim").paperWallet, live = on("level_reclaim");
  const sc = board(read("level_reclaim", 42, 25.2));
  assert.deepEqual(signalProgress(sc, { [wallet.toLowerCase()]: 3 }, live)[0].paper, { wallet, trades: 3 });
  assert.equal(signalProgress(sc, {}, live)[0].paper.trades, null);
  assert.deepEqual(paperWalletsFor(sc, live), [wallet]);
  assert.deepEqual(paperWalletsFor(sc), []);
});

test("the plain line: a count or unread; never a P&L number", () => {
  assert.equal(paperLine({ paper: { trades: 0 } }), "On paper: 0 closed trades.");
  assert.equal(paperLine({ paper: { trades: 1 } }), "On paper: 1 closed trade.");
  assert.equal(paperLine({ paper: { trades: null } }), "On paper: count unread right now.");
  assert.equal(paperLine({ paper: null }), "On paper: count unread right now.");
});

test("a headline that names nothing lists nothing; it only ever lists what it names", () => {
  const signals = [{ axis: "a" }, { axis: "b" }];
  assert.deepEqual(liveSignals({ headline: null, signals }), []);
  assert.deepEqual(liveSignals({ headline: { cleared: true }, signals }), []);
  assert.deepEqual(liveSignals({ headline: { cleared: true, axes: ["b"] }, signals }), [{ axis: "b" }]);
});

test("an unread or empty scoreboard lists nothing", () => {
  assert.deepEqual(signalProgress(null, {}, () => true), []);
  assert.deepEqual(signalProgress({ failed: true }, {}, () => true), []);
});
