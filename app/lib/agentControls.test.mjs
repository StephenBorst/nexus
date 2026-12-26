import test from "node:test";
import assert from "node:assert/strict";
import { restingStop } from "./agentControls.mjs";

const live = { symbol: "PERP_ETH_USDC", direction: "LONG", paper: false };

test("the stop resting on Orderly: ours, the owner's, or none claimed", () => {
  assert.deepEqual(restingStop({ ...live, backstop: { id: 7, trigger: 1970 } }), { price: 1970, own: false });
  assert.deepEqual(restingStop({ ...live, backstop: { id: 8, trigger: 1990.5, foreign: true } }), { price: 1990.5, own: true });
  // a take-profit-only slot-holder, a record without an id, a bad price: no stop is claimed
  for (const bs of [undefined, { id: 8, trigger: null, foreign: true }, { trigger: 1970 }, { id: 7, trigger: "x" }, { id: 7, trigger: 0 }]) {
    assert.equal(restingStop({ ...live, backstop: bs }), null, JSON.stringify(bs));
  }
});
