// POST /agent/:a/tap: it writes one ask for the trade on screen, and nothing exec owns.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleAgentTap } from "./routes-tap.mjs";
import { TAP_TTL_MS, tapKey, tradeIdOf } from "../../app/lib/tradeTaps.mjs";

const A = "0xaa", T = Date.UTC(2026, 11, 28), POS = { symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T, qty: 1 }, TRADE = tradeIdOf(POS);
function kvOf(state = { active: true, current_position: POS }) {
  const m = new Map([[`agent:state:${A}`, typeof state === "string" ? state : JSON.stringify(state)]]), puts = [];
  return { m, puts, get: async (k) => m.get(k) ?? null, put: async (k, v, o) => { puts.push([k, o]); m.set(k, v); }, delete: async (k) => void m.delete(k) };
}
const tap = (kv, body = {}, now = T + 1000) => handleAgentTap({ kv, address: A, body: { action: "half", trade: TRADE, ...body }, now });

test("the ask is stored for this trade, runs out by itself, and the agent's record isn't touched", async () => {
  for (const action of ["half", "breakeven"]) {
    const kv = kvOf(), before = kv.m.get(`agent:state:${A}`), r = await tap(kv, { action });
    assert.equal(r.status, 200); assert.deepEqual(JSON.parse(kv.m.get(tapKey(action, A))), { at: T + 1000, trade: TRADE });
    assert.deepEqual(kv.puts, [[tapKey(action, A), { expirationTtl: 1200 }]]); assert.equal(kv.m.get(`agent:state:${A}`), before);
  }
});

test("tapping again while it waits is the same ask; once it is done, or dropped, it is a new one", async () => {
  const kv = kvOf(); await tap(kv);
  assert.equal((await tap(kv, {}, T + 9000)).body.at, T + 1000); assert.equal(kv.puts.length, 1);
  assert.equal((await tap(kv, {}, T + 2000 + TAP_TTL_MS)).body.at, T + 2000 + TAP_TTL_MS);
  const done = kvOf({ active: true, current_position: { ...POS, taps: { half: { at: T + 1000, ok: true } } } });
  done.m.set(tapKey("half", A), JSON.stringify({ at: T + 1000, trade: TRADE }));
  assert.equal((await tap(done, {}, T + 9000)).body.at, T + 9000);
});

test("refused with nothing written: no trade, another trade, one that is closing, a DCA ladder's half, a kill, a bad action, an unread record", async () => {
  const cases = [
    [kvOf({ active: true, current_position: null }), {}, 409, "no_open_trade"], [kvOf(null), {}, 409, "no_open_trade"],
    [kvOf(), { trade: "PERP_ETH_USDC|LONG|1" }, 409, "trade_changed"], [kvOf(), { trade: undefined }, 409, "trade_changed"],
    [kvOf({ current_position: { ...POS, close_progress: { reason: "TP" } } }), {}, 409, "closing"], [kvOf({ current_position: { ...POS, dca: {} } }), {}, 409, "dca"],
    [kvOf(), { action: "close" }, 400, "bad_action"], [kvOf("{broken"), {}, 503, "state_unread"],
  ];
  const kill = kvOf(); kill.m.set(`agent:kill:${A}`, "1"); cases.push([kill, {}, 409, "kill_pending"]);
  for (const [kv, body, status, error] of cases) {
    const r = await tap(kv, body); assert.deepEqual([r.status, r.body.error, kv.puts.length], [status, error, 0], error); assert.ok(r.body.hint);
  }
});

test("the route asks for the owner first", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), at = src.indexOf('parts[2] === "tap"');
  const block = src.slice(at, at + 420);
  assert.ok(at > 0 && block.indexOf("requireOwner(tbody)") > 0 && block.indexOf("requireOwner(tbody)") < block.indexOf("handleAgentTap("));
});
