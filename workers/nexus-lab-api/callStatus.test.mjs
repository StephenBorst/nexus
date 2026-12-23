// Run: node --test workers/nexus-lab-api/callStatus.test.mjs
// GET /theses/status rows and the fill / TP1 alerts the hourly pass sends.
import test from "node:test";
import assert from "node:assert/strict";
import { callState, callStatusRow, fillEvents, fillEventMessage } from "./callStatus.mjs";
import { handleCallStatus, _resetMarkCache } from "./routes-callstatus.mjs";
import { topicForType } from "./push.mjs";

const T0 = 1_790_000_000_000;
const call = (over = {}) => ({
  id: "c1", symbol: "PERP_BTC_USDC", direction: "LONG", entryPrice: 100, stopLoss: 98, takeProfit1: 103, takeProfit2: 108,
  isPublic: true, status: "ACTIVE", createdAt: T0, ...over,
});

test("callState: the grader's stamps decide; a split with its TP1 half closed is RUNNER", () => {
  assert.equal(callState(call({ gradedOutcome: "WIN" })), "WIN");
  assert.equal(callState(call({ fillState: "WORKING" })), "WORKING");
  assert.equal(callState(call({ fillState: "OPEN" })), "OPEN");
  assert.equal(callState(call({ fillState: "OPEN", tp1HitAt: T0 + 3600e3 })), "RUNNER");
  assert.equal(callState(call()), "UNCHECKED");
  assert.equal(callState(call({ publishMark: { px: 100.1 } })), "OPEN", "posted at the market: filled by the price check's own rule");
});

test("callState: a call the grader can never grade reads INVALID, not OPEN (a split with TP2 short of TP1)", () => {
  const bad = call({ exitPlan: "SPLIT_50", takeProfit2: 102, fillState: "OPEN", publishMark: { px: 100 } });
  assert.equal(callState(bad), "INVALID");
  const row = callStatusRow(bad, 101);
  assert.equal(row.invalidReason, "split exit with TP2 not beyond TP1");
  assert.equal(row.live, null, "no move in R on a call that will never be settled");
  assert.equal(row.plannedR.tp2, null);
  assert.equal(callState(call({ stopLoss: 101 })), "INVALID");
  assert.equal(callStatusRow(call({ stopLoss: 101 }), 100).invalidReason, "stop or target on the wrong side of entry");
  assert.equal(callState(call({ takeProfit2: 103 })), "UNCHECKED", "a TP2 alone declares nothing");
  assert.equal("invalidReason" in callStatusRow(call({ fillState: "OPEN" }), 101), false);
  // Engine B's v2.1 shape (TP2 = TP1 under a split) is a single-target call since 2026-10-23.
  const equal = call({ exitPlan: "SPLIT_50", takeProfit2: 103, fillState: "OPEN", publishMark: { px: 100 } });
  assert.equal(callState(equal), "OPEN");
  assert.equal(callStatusRow(equal, 101).plannedR.tp2, null, "no runner: it is one target");
});

test("callStatusRow: where the call started rides along (the bracket ticket's time-stop reminder reads it)", () => {
  assert.equal(callStatusRow(call({ startedFrom: "bracket-ticket", timeStopH: 168 }), null).startedFrom, "bracket-ticket");
  assert.equal(callStatusRow(call({ startedFrom: "bracket-ticket", timeStopH: 168 }), null).timeStopH, 168);
  assert.equal(callStatusRow(call(), null).startedFrom, null);
});

test("callStatusRow: a graded call carries the hour it closed", () => {
  const r = callStatusRow(call({ gradedOutcome: "LOSS", gradedR: -1, gradedAt: T0 + 9, exitedAt: T0 + 7200e3 }), null);
  assert.deepEqual(r.graded, { outcome: "LOSS", r: -1, at: T0 + 9, exitedAt: T0 + 7200e3 });
  assert.equal(callStatusRow(call({ gradedOutcome: "WIN", gradedR: 1.5 }), null).graded.exitedAt, null, "not stamped yet");
});

test("GET /theses/status/:wallet: an invalid call is listed and counted, and alone reads no marks", async () => {
  _resetMarkCache();
  const env = { LAB_STORE: kv({ [`lab:${W}`]: { theses: [call({ id: "bad", exitPlan: "SPLIT_50", takeProfit2: 102 })] } }) };
  const n = { n: 0 };
  const res = await handleCallStatus(["theses", "status", W], get(`/theses/status/${W}`), env, { fetchImpl: futures({ PERP_BTC_USDC: 101 }, n), now: () => T0 });
  const body = await res.json();
  assert.deepEqual([body.calls[0].state, body.counts.invalid, n.n], ["INVALID", 1, 0]);
});

test("callStatusRow: distances from the mark in % and R; an open call carries its move in R", () => {
  const r = callStatusRow(call({ fillState: "OPEN", filledAt: T0, exitPlan: "SPLIT_50" }), 101);
  assert.equal(r.state, "OPEN");
  assert.deepEqual(r.plannedR, { tp1: 1.5, tp2: 4 });
  assert.equal(r.live.moveR, 0.5);
  assert.deepEqual(r.live.levels.tp1, { price: 103, pct: 1.98, r: 1 });
  assert.deepEqual(r.live.levels.stop, { price: 98, pct: -2.97, r: 1.5 });
  assert.equal(r.live.levels.tp2.r, 3.5);
  const short = callStatusRow(call({ direction: "SHORT", stopLoss: 102, takeProfit1: 97, takeProfit2: 0, fillState: "OPEN" }), 99);
  assert.equal(short.live.moveR, 0.5, "signed in the trade's direction");
  assert.equal(short.takeProfit2, null);
  assert.equal("tp2" in short.live.levels, false);
});

test("callStatusRow: a resting order shows whether price has been through the entry since the post", () => {
  const bid = call({ entryPrice: 95, stopLoss: 93, takeProfit1: 98, fillState: "WORKING", publishMark: { px: 100 } });
  assert.equal(callStatusRow(bid, 99).live.crossedEntrySincePost, false);
  assert.equal(callStatusRow(bid, 94.5).live.crossedEntrySincePost, true);
  assert.equal(callStatusRow(bid, 99).live.moveR, undefined, "no position, no move");
  assert.equal(callStatusRow({ ...bid, publishMark: undefined }, 99).live.crossedEntrySincePost, null, "no mark at the post: can't say");
});

test("callStatusRow: graded calls and calls without a mark carry no live block", () => {
  const g = callStatusRow(call({ gradedOutcome: "LOSS", gradedR: -1, gradedAt: T0 + 5 }), 101);
  assert.deepEqual(g.graded, { outcome: "LOSS", r: -1, at: T0 + 5, exitedAt: null });
  assert.equal(g.live, null);
  assert.equal(callStatusRow(call({ fillState: "OPEN" }), null).live, null);
});

test("fillEvents: a resting order that traded later, and a split's first half; nothing else", () => {
  const filled = call({ fillState: "OPEN", filledAt: T0 + 3 * 3600e3 });
  assert.deepEqual(fillEvents({ fillState: "WORKING" }, filled), ["FILL"]);
  assert.deepEqual(fillEvents({}, filled), ["FILL"], "filled before the first stamp: still news");
  assert.deepEqual(fillEvents({}, call({ fillState: "OPEN", filledAt: T0 - 500 })), [], "filled at the post: live from the start");
  assert.deepEqual(fillEvents({ fillState: "OPEN" }, filled), [], "already open");
  assert.deepEqual(fillEvents({ fillState: "OPEN" }, { ...filled, tp1HitAt: T0 + 9 }), ["TP1"]);
  assert.deepEqual(fillEvents({ fillState: "OPEN", tp1HitAt: T0 + 9 }, { ...filled, tp1HitAt: T0 + 9 }), []);
  assert.deepEqual(fillEvents({ fillState: "WORKING" }, call()), [], "resolved in the same pass: the resolution says it");
});

test("fillEventMessage: plain words, the levels that matter next; both types are phone-pushed as calls", () => {
  const f = fillEventMessage(call(), "FILL");
  assert.equal(f.type, "call_fill");
  assert.equal(f.message, "BTC LONG filled at 100 · the call is live and settled from here · stop 98, TP1 103");
  const t1 = fillEventMessage(call({ exitPlan: "SPLIT_50" }), "TP1");
  assert.equal(t1.type, "call_tp1");
  assert.equal(t1.message, "BTC LONG reached TP1 103 · half closed +0.75R · runner open to 108, stop 98");
  assert.equal(topicForType("call_fill"), "calls");
  assert.equal(topicForType("call_tp1"), "calls");
});

// ── the route ──────────────────────────────────────────────────────────────────
const W = "0x" + "ab".repeat(20);
const kv = (init) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); } };
};
let ip = 0;
const get = (path) => new Request(`https://og.test${path}`, { headers: { "cf-connecting-ip": `10.1.0.${++ip}` } });
const futures = (marks, counter) => async (url) => {
  counter.n++;
  assert.equal(String(url), "https://api-evm.orderly.org/v1/public/futures");
  return { status: 200, ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => ({ data: { rows: Object.entries(marks).map(([symbol, mark_price]) => ({ symbol, mark_price })) } }), text: async () => JSON.stringify({ data: { rows: Object.entries(marks).map(([symbol, mark_price]) => ({ symbol, mark_price })) } }) };
};

test("GET /theses/status/:wallet: public open calls with live marks, recent grades, nothing private", async () => {
  _resetMarkCache();
  const env = { LAB_STORE: kv({ [`lab:${W}`]: { theses: [
    call({ id: "work", symbol: "ETH", entryPrice: 2400, stopLoss: 2350, takeProfit1: 2500, takeProfit2: 0, fillState: "WORKING", createdAt: T0 + 2 }),
    call({ id: "open", fillState: "OPEN", filledAt: T0, createdAt: T0 + 1 }),
    call({ id: "won", gradedOutcome: "WIN", gradedR: 1.5, gradedAt: T0 + 9 }),
    call({ id: "priv", isPublic: false }),
    call({ id: "hold", holdersOnly: true }),
    call({ id: "dup", duplicateOf: "0x" + "cd".repeat(20) }),
  ] } }) };
  const n = { n: 0 };
  const deps = { fetchImpl: futures({ PERP_BTC_USDC: 101, PERP_ETH_USDC: 2538 }, n), now: () => T0 + 60_000 };
  const res = await handleCallStatus(["theses", "status", W.toUpperCase().replace("0X", "0x")], get(`/theses/status/${W}`), env, deps);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(body.calls.map((c) => c.id), ["work", "open"], "newest first; private, holders-only and copies left out");
  assert.deepEqual(body.recent.map((c) => c.id), ["won"]);
  assert.deepEqual(body.counts, { working: 1, open: 1, runner: 0, unchecked: 0, invalid: 0, recentGraded: 1 });
  assert.equal(body.calls[0].live.mark, 2538, "bare symbols map to the Orderly market");
  assert.equal(body.calls[1].live.moveR, 0.5);
  await handleCallStatus(["theses", "status", W], get(`/theses/status/${W}`), env, deps);
  assert.equal(n.n, 1, "one all-markets read, reused within 20 s");
});

test("GET /theses/status/:wallet: a bad address is refused; Orderly down still answers, without live blocks", async () => {
  _resetMarkCache();
  const env = { LAB_STORE: kv({ [`lab:${W}`]: { theses: [call({ fillState: "OPEN" })] } }) };
  const bad = await handleCallStatus(["theses", "status", "nope"], get("/theses/status/nope"), env, {});
  assert.equal(bad.status, 400);
  const down = await handleCallStatus(["theses", "status", W], get(`/theses/status/${W}`), env, { fetchImpl: async () => { throw new Error("down"); }, now: () => T0, sleep: async () => {} });
  const body = await down.json();
  assert.equal(body.marksAvailable, false);
  assert.equal(body.calls[0].live, null);
  assert.equal(body.calls[0].state, "OPEN");
  assert.equal(await handleCallStatus(["theses", "leaderboard"], get("/theses/leaderboard"), env, {}), null);
});

test("GET /theses/status/:wallet: a failed refresh reuses marks ≤2 min old, flagged; older marks are dropped", async () => {
  _resetMarkCache();
  const env = { LAB_STORE: kv({ [`lab:${W}`]: { theses: [call({ fillState: "OPEN" })] } }) };
  const n = { n: 0 };
  let up = true;
  const ok = futures({ PERP_BTC_USDC: 101 }, n);
  const fetchImpl = async (url) => { if (!up) throw new Error("down"); return ok(url); };
  let t = T0;
  const deps = { fetchImpl, now: () => t, sleep: async () => {} };
  const read = async () => (await handleCallStatus(["theses", "status", W], get(`/theses/status/${W}`), env, deps)).json();
  const fresh = await read();
  assert.deepEqual([fresh.marksAvailable, fresh.marksStale, fresh.markAgeSec], [true, false, 0]);
  up = false;
  t = T0 + 60_000;
  const stale = await read();
  assert.deepEqual([stale.marksAvailable, stale.marksStale, stale.markAgeSec], [true, true, 60], "the last read, said to be old");
  assert.equal(stale.calls[0].live.mark, 101);
  t = T0 + 5 * 60_000;
  const gone = await read();
  assert.deepEqual([gone.marksAvailable, gone.marksStale, gone.markAt, gone.markAgeSec], [false, false, null, null], "a 5-minute-old mark is not served");
  assert.equal(gone.calls[0].live, null);
});

test("GET /theses/status/:wallet: expired orders listed apart (not a grade), and the +0.5R stamp rides on the row", async () => {
  _resetMarkCache();
  const env = { LAB_STORE: kv({ [`lab:${W}`]: { theses: [
    call({ id: "half", fillState: "OPEN", filledAt: T0, halfRAt: T0 + 5, createdAt: T0 + 1 }),
    call({ id: "exp", fillState: "EXPIRED", status: "EXPIRED", expiredAt: T0 + 7, expiredReason: "WINDOW", fillWithinH: 4, createdAt: T0 }),
  ] } }) };
  const body = await (await handleCallStatus(["theses", "status", W], get(`/theses/status/${W}`), env, { fetchImpl: futures({ PERP_BTC_USDC: 101 }, { n: 0 }), now: () => T0 + 60_000 })).json();
  assert.deepEqual(body.calls.map((c) => c.id), ["half"], "an expired order is not open");
  assert.equal(body.calls[0].halfRAt, T0 + 5);
  assert.equal(body.calls[0].expiredAt, undefined);
  assert.deepEqual(body.expired.map((c) => [c.id, c.expiredAt, c.expiredReason, c.fillWithinH, c.graded]), [["exp", T0 + 7, "WINDOW", 4, null]]);
  assert.deepEqual(body.recent, [], "never counted as a grade");
});
