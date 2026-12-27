// What exec does when Orderly is full (429) or away (orderlyLine.mjs). Pure. On the deployed worker: liveExecution.test.mjs 1n.
import test from "node:test";
import assert from "node:assert/strict";
import { isExit, LIMIT_BUDGET_MS, LIMIT_TRIES, LIMIT_WAIT_MAX_MS, OUT_AFTER, OUT_SAY_MS, RETRY_MIN, isOpening, limitWaitMs, newSky, outAfterPass, readStatus, saysMissing, stillAway } from "./orderlyLine.mjs";
import { UNCLEAR, UNSEEN_MS, CLAIM_TTL_MS, letGo, sendOrder } from "./liveOrder.mjs";

const MIN = 60_000;

test("the wait: never under what Orderly asked for, doubled each time, spread out, and never endless", () => {
  for (const rnd of [0, 0.5, 0.999]) {
    const at = (hit, after) => limitWaitMs(hit, after, () => rnd);
    assert.ok(at(1, 2) >= 2000 && at(1, 2) <= 3000); assert.ok(at(1) >= 1000 && at(1) <= 1500); assert.ok(at(2) >= 2000 && at(2) <= 3000);
    assert.ok(at(50) <= LIMIT_WAIT_MAX_MS * 1.5); assert.equal(at(1, 60), null, "a minute is not waited out in the minute");
    for (const odd of ["", "soon", null, undefined, -3, 0]) assert.ok(at(1, odd) >= 1000, String(odd));
  }
  assert.notEqual(limitWaitMs(1, null, () => 0.1), limitWaitMs(1, null, () => 0.9), "two agents don't come back in the same instant");
});

test("a full key: exits and reads try again a few times, nothing that opens a trade is sent until it answers", () => {
  const line = newSky().line("a"), full = (o = {}) => line.full({ sends: 1, opening: false, now: 0, random: () => 0, ...o });
  assert.equal(line.open("POST", "/v1/order", {}, 0), true); assert.equal(full(), 1000); assert.equal(line.open("POST", "/v1/order", {}, 0), false);
  assert.equal(line.open("POST", "/v1/order", { reduce_only: true }, 0), true); assert.equal(line.open("GET", "/v1/position/PERP_ETH_USDC", null, 0), true); assert.equal(line.open("POST", "/v1/algo/order", {}, 0), true);
  assert.equal(full({ sends: LIMIT_TRIES }), null); assert.equal(full({ opening: true }), null);
  line.answered(); assert.equal(line.open("POST", "/v1/order", {}, 0), true);
  let waited = 0; for (let i = 0; i < 200; i++) waited += full() ?? 0; assert.ok(waited <= LIMIT_BUDGET_MS, `${waited} ms`);
  line.answered(); full({ retryAfter: 30, now: 0 }); line.hits = 0; assert.equal(line.open("POST", "/v1/client/leverage", {}, 29_000), false); assert.equal(line.open("POST", "/v1/client/leverage", {}, 31_000), true);
  const other = newSky().line("b"); assert.equal(other.open("POST", "/v1/order", {}, 0), true);
});
test("which requests open something", () => {
  for (const [m, p, b] of [["POST", "/v1/order", {}], ["POST", "/v1/order", { reduce_only: false }], ["POST", "/v1/client/leverage", {}], ["GET", "/v1/orderbook/PERP_ETH_USDC?max_level=20", null]]) assert.equal(isOpening(m, p, b), true, p);
  for (const [m, p, b] of [["POST", "/v1/order", { reduce_only: true }], ["DELETE", "/v1/order?order_id=1", null], ["POST", "/v1/algo/order", {}], ["GET", "/v1/orders?page=1", null], ["GET", "/v1/client/order/nx1", null]]) assert.equal(isOpening(m, p, b), false, p);
});

test("away = several in a row with no answer, from any key; one answer ends it", () => {
  const sky = newSky(), a = sky.line("a"), b = sky.line("b"); sky.begin();
  for (let i = 1; i < OUT_AFTER; i++) (i % 2 ? a : b).failed(); assert.equal(sky.out, false); b.failed(); assert.equal(sky.out, true); a.answered(); assert.equal(sky.out, false);
  a.failed(); a.full({ sends: 1, now: 0 }); assert.equal(sky.row, 0, "a 429 is an answer");
  sky.begin({ away: true, maint: true }); assert.deepEqual([sky.out, sky.maint, sky.oks, sky.fails], [true, true, 0, 0]);
});
test("its status page: only a clear \"working normally\" is up", () => {
  assert.deepEqual(readStatus({ success: true, data: { status: 0 } }), { up: true, maint: false }); assert.deepEqual(readStatus({ success: true, data: { status: 2 } }), { up: false, maint: true });
  for (const odd of [null, undefined, {}, { success: true }, { success: true, data: { status: null } }, { success: true, data: { status: "" } }, { success: false, data: { status: 0 } }]) assert.deepEqual(readStatus(odd), { up: false, maint: false }, JSON.stringify(odd));
});
test("still away? Its own word for maintenance; without a readable page, asked again every few minutes", () => {
  const rec = { since: 0 }, no = { up: false, maint: false };
  assert.equal(stillAway(null, null, 0), false); assert.equal(stillAway(rec, { up: true, maint: false }, MIN), false);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((m) => stillAway(rec, no, m * MIN + 7000)), [true, true, true, true, false, true]); assert.equal(RETRY_MIN, 5);
  for (let m = 1; m < 30; m++) assert.equal(stillAway(rec, { up: false, maint: true }, m * MIN), true);
});
test("the outage note: written when a pass gets no answer at all, said once after five minutes, gone with the first answer", () => {
  assert.deepEqual(outAfterPass(null, { oks: 3, fails: 2 }, null, 0), {}); assert.deepEqual(outAfterPass(null, { oks: 0, fails: 0 }, null, 0), {}, "nobody asked anything");
  let rec = outAfterPass(null, { oks: 0, fails: 1 }, null, 0).put; const told = [];
  for (let m = 1; m <= 120; m++) { const r = outAfterPass(rec, { oks: 0, fails: 2 }, { up: false, maint: m > 2 }, m * MIN); if (r.put) rec = r.put; if (r.say) told.push([m, r.say]); assert.equal(r.del, undefined); }
  assert.equal(told.length, 1); assert.equal(told[0][0], OUT_SAY_MS / MIN); assert.match(told[0][1], /maintenance/);
  const back = outAfterPass(rec, { oks: 1, fails: 0 }, { up: true }, 121 * MIN); assert.equal(back.del, true); assert.match(back.say, /answers again/); assert.match(back.say, /121 minutes/);
  assert.equal(outAfterPass({ since: 0 }, { oks: 1, fails: 0 }, { up: true }, 2 * MIN).say, undefined, "never said it was away: nothing to take back");
  assert.equal(outAfterPass({ since: 0 }, { oks: 0, fails: 1 }, { up: true }, 2 * MIN).del, undefined, "its page says fine and it still doesn't answer");
});

test("\"no such order\" is told apart from Orderly's own faults, which use the same code", () => {
  assert.equal(saysMissing({ success: false, code: -1006, message: "Data not found." }), true); assert.equal(saysMissing({ success: false, code: -1000, message: "The data does not exist." }), true);
  for (const odd of [{ success: false, code: -1000, message: "An unknown error occurred" }, { success: false, code: -1003, message: "not found" }, { success: true, code: -1006 }, null, "gone"]) assert.equal(saysMissing(odd), false, JSON.stringify(odd));
});

// ── One order, whatever Orderly answers (liveOrder.mjs) ──
const ioOf = (over = {}) => { const sent = []; return { sent, list: async () => ({ success: true, data: { rows: [] } }), get: async () => null, cancel: async () => null, sleep: async () => {}, post: async (b) => { sent.push(b); return { success: true, data: { order_id: 7 } }; }, ...over }; };
const FILLED = { order_id: 7, client_order_id: "nx1", status: "FILLED", total_executed_quantity: 1, average_executed_price: 2000 };
test("its own page finds an order the list doesn't show; another order's row is never taken for it", async () => {
  assert.equal((await sendOrder({ cid: "nx1", lookOnly: true, io: ioOf({ find: async () => ({ order: FILLED }), get: async () => ({ success: true, data: FILLED }) }) })).state, "filled");
  const other = await sendOrder({ cid: "nx1", lookOnly: true, io: ioOf({ find: async () => ({ order: { ...FILLED, client_order_id: "nx2" } }) }) }); assert.deepEqual([other.state, other.sure], ["absent", false]);
  assert.equal((await sendOrder({ cid: "nx1", lookOnly: true, io: ioOf({ find: async () => ({ missing: true }) }) })).sure, true);
  assert.equal((await sendOrder({ cid: "nx1", lookOnly: true, io: ioOf({ find: async () => ({ missing: true }), list: async () => { throw new Error("down"); } }) })).state, "unread", "one source alone is not a no");
});
test("an order that may have gone out is not sent again until it is sure, or ten minutes have passed", async () => {
  const at = Date.now(), again = async (ago, sure) => { const io = ioOf({ find: async () => (sure ? { missing: true } : null) }); const r = await sendOrder({ cid: "nx1", body: {}, sentAt: at - ago, io }); return [r.state === "unknown" && !io.sent.length ? "held" : "sent", io.sent.length]; };
  assert.deepEqual(await again(MIN, true), ["held", 0]); assert.equal((await again(UNSEEN_MS + 1000, true))[1], 1); assert.deepEqual(await again(UNSEEN_MS + 1000, false), ["held", 0]); assert.equal((await again(CLAIM_TTL_MS + 1000, false))[1], 1);
  assert.equal(letGo(0, true, UNSEEN_MS), true); assert.equal(letGo(0, false, UNSEEN_MS), false);
});
test("\"try again\", \"duplicate\" and \"unknown error\" are not a no; a real refusal is", async () => {
  for (const code of UNCLEAR) assert.equal((await sendOrder({ cid: "nx1", body: {}, io: ioOf({ post: async () => ({ success: false, code, message: "x" }) }) })).state, "unknown", String(code));
  for (const code of [-1101, -1105, -1003, -1002]) assert.equal((await sendOrder({ cid: "nx1", body: {}, io: ioOf({ post: async () => ({ success: false, code, message: "x" }) }) })).state, "refused", String(code));
});

test("a KILL on this key: nothing opens and no stop goes on, only the exit waits, and the KILL's own close waits longest", async () => {
  const line = newSky().line("k"), full = (o) => line.full({ sends: 1, opening: false, exit: false, now: 0, random: () => 0, ...o }), EXIT = { exit: true }, CLOSE = ["POST", "/v1/order", { reduce_only: true }];
  assert.equal(await line.killed(), false); let asked = 0; line.watch(async () => ++asked > 1);
  assert.equal(await line.killed(), false); full(); full(); assert.equal(await line.killed(), true); assert.equal(await line.killed(), true); assert.equal(asked, 2, "asked no more once it is known");
  assert.equal(line.open("POST", "/v1/algo/order", {}, 0), false); assert.equal(line.open("POST", "/v1/order", {}, 0), false); assert.equal(line.open(...CLOSE, 0), true); assert.equal(line.open("GET", "/v1/algo/orders", null, 0), true); assert.equal(line.open("DELETE", "/v1/algo/order?order_id=1", null, 0), true);
  assert.equal(full(), null, "a read nobody needs any more"); assert.ok(full(EXIT) > 0); assert.equal(full({ ...EXIT, retryAfter: "8" }), null, "too long for an ordinary exit");
  line.startKill(); assert.equal(line.waited, 0); assert.equal(full(EXIT), 1000, "short waits first again"); assert.equal(full({ ...EXIT, retryAfter: "8" }), 8000); assert.equal(full({ ...EXIT, retryAfter: "21" }), null); assert.equal(full({ ...EXIT, sends: 8 }), null);
  line.watch(null); assert.equal(line.kill, null); assert.equal(line.rush, false);
  for (const [m, p, b, is] of [[...CLOSE, true], ["POST", "/v1/order", {}, false], ["DELETE", "/v1/order?order_id=1", null, true], ["GET", "/v1/client/order/nx1", null, true], ["GET", "/v1/orders?symbol=x", null, true], ["GET", "/v1/position/x", null, false], ["GET", "/v1/orderbook/x", null, false], ["POST", "/v1/algo/order", { reduce_only: true }, false]]) assert.equal(isExit(m, p, b), is, `${m} ${p}`);
});
