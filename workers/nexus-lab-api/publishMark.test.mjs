// Run: node --test workers/nexus-lab-api/publishMark.test.mjs
// The publish price: one Orderly read per market, never throws, never touches the real network here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPublishMark, marksForPublishes, MAX_MARKS_PER_SAVE } from "./publishMark.mjs";
import { sealTheses } from "./callLock.mjs";
import { gradeCall, entryFill } from "./logic.mjs";
import { callRR, callInvalidReason } from "../../app/lib/callMath.mjs";

const quiet = { error() {}, log() {} };
const noSleep = async () => {};
const fakeFetch = (handler) => {
  const urls = [];
  const f = async (url) => { urls.push(url); return handler(url); };
  f.urls = urls;
  return f;
};
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("readPublishMark: Orderly's mark for the call's market, from any symbol shape", async () => {
  const f = fakeFetch(() => jsonRes({ success: true, data: { symbol: "PERP_BTC_USDC", mark_price: 63712.4 } }));
  const m = await readPublishMark("btc", { fetchImpl: f, now: () => 1234, sleep: noSleep, log: quiet });
  assert.deepEqual(m, { px: 63712.4, at: 1234, src: "orderly-mark" });
  assert.equal(f.urls[0], "https://api-evm.orderly.org/v1/public/futures/PERP_BTC_USDC");
});

test("readPublishMark: a challenge page, a 429, an error or a missing price is null, never a throw", async () => {
  const cases = [
    () => new Response("<html>challenge</html>", { status: 403 }),
    () => new Response("{}", { status: 429 }),
    () => { throw new Error("offline"); },
    () => jsonRes({ success: true, data: { mark_price: 0 } }),
    () => jsonRes({ success: true, data: {} }),
    () => jsonRes({ success: false, message: "no symbol" }, 400),
  ];
  for (const h of cases) {
    assert.equal(await readPublishMark("ETH", { fetchImpl: fakeFetch(h), sleep: noSleep, log: quiet }), null);
  }
  assert.equal(await readPublishMark("", { fetchImpl: fakeFetch(() => jsonRes({})) }), null, "no market, no read");
});

test("marksForPublishes: one read per market, only for the ids being published, capped per save", async () => {
  const asked = [];
  const read = async (perp) => { asked.push(perp); return { px: 10, at: 5, src: "orderly-mark" }; };
  const incoming = [
    { id: "a", symbol: "BTC" }, { id: "b", symbol: "PERP_BTC_USDC" }, { id: "c", symbol: "ETH" },
    { id: "skip", symbol: "SOL" },                 // not being published in this save
  ];
  const out = await marksForPublishes(incoming, ["a", "b", "c"], read);
  assert.deepEqual(asked, ["PERP_BTC_USDC", "PERP_ETH_USDC"]);
  assert.deepEqual(Object.keys(out).sort(), ["a", "b", "c"]);
  assert.equal(out.a.px, 10);

  asked.length = 0;
  const many = Array.from({ length: MAX_MARKS_PER_SAVE + 2 }, (_, i) => ({ id: `x${i}`, symbol: `C${i}` }));
  const capped = await marksForPublishes(many, many.map((t) => t.id), read);
  assert.equal(asked.length, MAX_MARKS_PER_SAVE);
  assert.equal(Object.values(capped).filter(Boolean).length, MAX_MARKS_PER_SAVE);
  assert.equal(Object.values(capped).filter((m) => m === null).length, 2, "the rest say their market wasn't read");

  assert.deepEqual(await marksForPublishes(incoming, ["a"], async () => null), { a: null }, "a failed read is said");
  assert.deepEqual(await marksForPublishes(incoming, ["a"], undefined), {}, "no reader: no reads");
});

test("sealTheses keeps a mark only if it was read around the publish, and only on a first publish", () => {
  const now = 1_790_000_000_000;
  const call = (id) => ({ id, symbol: "BTC", direction: "LONG", entryPrice: 100, stopLoss: 95, takeProfit1: 110, isPublic: true });
  const sealed = sealTheses({
    prev: [], incoming: [call("fresh"), call("old")], registry: null, now,
    publishMarks: { fresh: { px: 100.1, at: now - 1000 }, old: { px: 99, at: now - 10 * 60_000 } },
  });
  assert.equal(sealed.registry.calls.fresh.publishMark.px, 100.1);
  assert.equal(sealed.registry.calls.old.publishMark, undefined, "a 10-minute-old price isn't the market at the post");
  // A later save, with a new mark offered: the first one stands.
  const again = sealTheses({
    prev: sealed.theses, incoming: sealed.theses, registry: sealed.registry, now: now + 3600e3,
    publishMarks: { fresh: { px: 120, at: now + 3600e3 } },
  });
  assert.equal(again.theses.find((t) => t.id === "fresh").publishMark.px, 100.1);
});

test("readPublishMark: the last trade rides along when it's fresh; too far from the mark = no one price", async () => {
  const now = 1_798_800_000_000, sec = now / 1000;
  const read = (close, age, hist) => readPublishMark("ETH", { now: () => now, sleep: noSleep, log: quiet, fetchImpl: fakeFetch((url) => (url.includes("/tv/history")
    ? (hist ? hist() : jsonRes({ s: "ok", t: [sec - 600, sec - age], c: [1, close] })) : jsonRes({ success: true, data: { mark_price: 100 } }))) });
  assert.deepEqual(await read(100.1, 60), { px: 100, at: now, src: "orderly-mark", last: 100.1 });
  assert.deepEqual(await read(100.1, 500), { px: 100, at: now, src: "orderly-mark" }, "an old bar says nothing about now");
  assert.equal(await read(101, 60), null);
  assert.deepEqual(await read(0, 0, () => jsonRes({ s: "no_data" })), { px: 100, at: now, src: "orderly-mark" });
  assert.deepEqual(await read(0, 0, () => jsonRes({}, 429)), { px: 100, at: now, src: "orderly-mark" }, "the mark alone still counts");
});

const NOW = Date.UTC(2027, 0, 5, 6, 0, 30);
const post = (t, mark) => sealTheses({ prev: [], incoming: [{ id: "c", symbol: "ETH", isPublic: true, ...t }], registry: null, now: NOW, publishMarks: { c: mark && { at: NOW, src: "orderly-mark", ...mark } } });
// 1-minute bars from the minute of the post: price never moves off `px`.
const tape = (px, n = 60, s = Math.floor(NOW / 60000) * 60) => ({ step: 60, t: Array.from({ length: n }, (_, i) => s + 60 * i), h: Array(n).fill(px), l: Array(n).fill(px), c: Array(n).fill(px) });

test("the stored entry of a call at the market is its fill, and everything derived from it follows", () => {
  const s = post({ direction: "LONG", entryPrice: 99.8, stopLoss: 98, takeProfit1: 103.4, riskReward: 2 }, { px: 100 });
  const [c] = s.theses;
  assert.deepEqual([c.entryPrice, c.publishMark.stated, c.stopLoss, c.takeProfit1, c.riskReward, callRR(c)], [100, 99.8, 98, 103.4, 1.7, 1.7]);
  assert.equal(entryFill(c, tape(100)).atPost, true);
  const cd = tape(100); cd.h[5] = 103.5;
  assert.deepEqual([gradeCall(c, cd).outcome, gradeCall(c, cd).r], ["WIN", 1.7]);
  // Frozen: a later save can't move it, nor the price that was typed.
  const again = sealTheses({ prev: s.theses, incoming: [{ ...c, entryPrice: 99.8, publishMark: { px: 99.8, at: NOW } }], registry: s.registry, now: NOW + 60_000 });
  assert.deepEqual(again.theses[0], c);
});

test("an entry at the market, a worse one and a resting order publish exactly as typed", () => {
  for (const [direction, entryPrice, stopLoss, takeProfit1] of [["LONG", 100, 98, 103], ["LONG", 100.2, 98, 103], ["SHORT", 99.8, 102, 97], ["LONG", 95, 90, 99], ["SHORT", 104, 106, 101], ["LONG", 104, 102, 110]]) {
    const [c] = post({ direction, entryPrice, stopLoss, takeProfit1, riskReward: 1.5 }, { px: 100, last: 100 }).theses;
    assert.deepEqual([c.isPublic, c.entryPrice, c.riskReward, "stated" in c.publishMark], [true, entryPrice, 1.5, false], `${direction} ${entryPrice}`);
  }
});

test("a target the market has already reached is refused, saved as private, and the reason is said", () => {
  for (const t of [{ direction: "LONG", entryPrice: 99.75, stopLoss: 99.7, takeProfit1: 99.95 }, { direction: "SHORT", entryPrice: 100.25, stopLoss: 100.3, takeProfit1: 100.05 },
    { direction: "LONG", entryPrice: 99.75, stopLoss: 99, takeProfit1: 99.9, takeProfit2: 105, exitPlan: "SPLIT_50" }, { direction: "LONG", entryPrice: 99.75, stopLoss: 99, takeProfit1: 99.9, exitPlan: "SPLIT_50_BE" }]) {
    const s = post(t, { px: 100 });
    assert.deepEqual(s.refused, [{ id: "c", reason: "the target is already at or past the market price" }]);
    assert.deepEqual([s.theses[0].isPublic, s.theses[0].entryPrice, s.registry.order.length], [false, t.entryPrice, 0]);
  }
  assert.equal(post({ direction: "LONG", entryPrice: 99.9, stopLoss: 99, takeProfit1: 100.05 }, { px: 100, last: 100.1 }).refused.length, 1, "the last trade counts too");
});

test("a market that couldn't be read: the call is published, and waits for a later minute to trade its entry", () => {
  const [c] = post({ direction: "LONG", entryPrice: 99.95, stopLoss: 99.9, takeProfit1: 99.98 }, null).theses;
  assert.deepEqual([c.isPublic, c.markUnread, c.publishMark], [true, true, undefined]);
  const cd = tape(100); cd.l[0] = 99.95;                       // the posting minute had already traded it
  assert.equal(gradeCall(c, cd).awaitingEntry, true);
  cd.l[7] = 99.94;
  assert.equal(entryFill(c, cd).fillIdx, 7);
  const [own] = sealTheses({ prev: [], incoming: [{ id: "c", symbol: "ETH", isPublic: true, direction: "LONG", entryPrice: 100, stopLoss: 99, takeProfit1: 102, markUnread: true }], registry: null, now: NOW }).theses;
  assert.equal(own.markUnread, undefined, "only the server says so");
});

test("2,000 random posts: while price stands still nothing at the market wins, and no fill beats the market", () => {
  let x = 20270101; const rnd = () => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return x / 2 ** 32; };
  let live = 0, refused = 0;
  for (let i = 0; i < 2000; i++) {
    const long = rnd() < 0.5, d = long ? 1 : -1, px = 100, last = 100 * (1 + (rnd() - 0.5) * 0.005);
    const entryPrice = 100 * (1 + (rnd() - 0.5) * 0.0059), stopLoss = entryPrice * (1 - d * (0.0001 + rnd() * 0.004)), takeProfit1 = entryPrice * (1 + d * (0.0001 + rnd() * 0.006));
    const typed = { direction: long ? "LONG" : "SHORT", entryPrice, stopLoss, takeProfit1, ...(rnd() < 0.3 ? { exitPlan: "SPLIT_50_BE" } : {}) };
    const s = post(typed, { px, last }), c = s.theses[0];
    if (!c.isPublic) { refused++; continue; }
    live++;
    assert.equal(callInvalidReason(c), null);
    assert.ok(d * (c.entryPrice - last) >= 0 && d * (c.entryPrice - px) >= 0 && d * (c.entryPrice - entryPrice) >= 0);
    assert.equal(entryFill(c, tape(last)).atPost, true);
    assert.notEqual(gradeCall(c, tape(last)).outcome, "WIN", JSON.stringify([typed, last]));
  }
  assert.ok(live > 500 && refused > 200, `${live} live, ${refused} refused`);
});
