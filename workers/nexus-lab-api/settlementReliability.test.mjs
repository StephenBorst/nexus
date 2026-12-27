// Settling published calls when something goes wrong: two runs at once, storage that doesn't answer, more open coins than one run can
// read, a market Orderly removed, and a settler that has stopped. No real network.
// Run: node --test workers/nexus-lab-api/settlementReliability.test.mjs
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NexusLock } from "./lock.mjs";
import { gradePublicTheses, computeCallerStats, writePassFields, GRADE_FIELDS, GRADE_V } from "./grading.mjs";
import { runMinuteGrades } from "./minuteGrader.mjs";
import { indexPublishedCalls, indexKey, listMinuteIndex } from "./minuteIndex.mjs";
import { M1_KEY, dayOf } from "./minuteCandles.mjs";
import { handleOgThesis } from "./routes-ogthesis.mjs";
import { handleVerify } from "./routes-verify.mjs";
import { RESOLVED_FEED_KEY } from "./resolutions.mjs";
import * as beats from "./jobBeats.mjs";
import { fillEventMessage, callStatusRow } from "./callStatus.mjs";
import { callInvalidReason, expiredLabel } from "../../app/lib/callMath.mjs";
import { callPageMeta } from "../../app/lib/callPageMeta.mjs";
import { originalState } from "../../app/lib/copyMatch.mjs";
import { myCallRows } from "../../app/lib/wire.mjs";
import { _pinMinuteGradeFrom } from "../../app/lib/minuteGrade.mjs";

const settlement = await import("./settlement.mjs").catch(() => ({}));
// The hourly job. Before settlement.mjs it was these two calls, so the same tests ran against that code first (and failed there).
const runSettlement = settlement.runSettlement ?? (async (env) => { await gradePublicTheses(env); await runMinuteGrades(env, { full: true }); });
const settleItems = settlement.settleItems ?? (() => []);

const M = 60, H = 3600, W = "0x" + "cd".repeat(20), W2 = "0x" + "ef".repeat(20);
const HOURLY = Infinity, MINUTE = Date.UTC(2026, 0, 1);
beforeEach(() => _pinMinuteGradeFrom(HOURLY));

/** Storage that can be told to fail, and (like KV) refuses a second write of one key within a second when `strict` is on. */
function kv(seed = {}) {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])), meta = new Map(), at = new Map();
  const o = { m, meta, down: {}, downPut: {}, onGet: null, strict: false, puts: [],
    async get(k) { if (o.down[k] > 0) { o.down[k]--; throw new Error("KV get failed: 500"); } const v = m.has(k) ? m.get(k) : null; if (o.onGet) await o.onGet(k); return v; },
    async put(k, v, opt) {
      if (o.downPut[k] > 0) { o.downPut[k]--; throw new Error("KV put failed: 500"); }
      if (o.strict && Date.now() - (at.get(k) ?? 0) < 1000) throw new Error("KV PUT failed: 429 Too Many Requests");
      at.set(k, Date.now()); o.puts.push(k); m.set(k, String(v)); if (opt?.metadata) meta.set(k, opt.metadata); },
    async delete(k) { m.delete(k); meta.delete(k); },
    async list({ prefix, cursor }) {
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), from = Number(cursor || 0), end = from + 1000;
      return { keys: all.slice(from, end).map((name) => ({ name, metadata: meta.get(name) })), list_complete: end >= all.length, ...(end < all.length ? { cursor: String(end) } : {}) };
    },
    read: (k) => JSON.parse(m.get(k) ?? "null") };
  return o;
}
function locks() {
  const by = new Map();
  return { idFromName: (k) => k, get: (k) => {
    if (!by.has(k)) { const s = new Map(); by.set(k, { q: Promise.resolve(), o: new NexusLock({ storage: { get: async (x) => s.get(x), put: async (x, v) => void s.set(x, v), delete: async (x) => void s.delete(x) } }) }); }
    const e = by.get(k);
    return { fetch: (url) => (e.q = e.q.then(() => e.o.fetch(new Request(url)))) };
  } };
}
/** Every 10 min of the test's day passes at once: the lock's short "already announced" claims have all run out. */
const later = (env) => { env.NEXUS_LOCK = locks(); };
const quiet = async (fn) => { const e = console.error, l = console.log; console.error = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.log = l; } };
const posted = Math.floor((Date.now() / 1000 - 3 * 86400) / H) * H;
const call = (id, over = {}) => ({ id, symbol: "ETH", direction: "LONG", entryPrice: 2500, stopLoss: 2400, takeProfit1: 2700, isPublic: true, status: "ACTIVE", createdAt: posted * 1000, publishMark: { px: 2500, at: posted * 1000 }, ...over });
const flat = () => ({ h: 2520, l: 2480, c: 2500 }), wins = (t) => (t > posted + 5 * H ? { h: 2750, l: 2600, c: 2720 } : flat());
/** Orderly's price history: px(t, symbol) → a bar, null = no bar there, "invalid" = no such market. Counts its calls. */
function withOrderly(px, fn, step = H) {
  const real = globalThis.fetch, urls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url)), q = u.searchParams, sym = q.get("symbol"); urls.push(String(url));
    if (u.host !== "api-evm.orderly.org") return { ok: true, status: 200, json: async () => ({ ok: true }) };
    if (px(0, sym) === "invalid") { const b = { success: false, code: -1005, message: "invalid symbol" }; return { status: 200, ok: true, headers: new Headers(), json: async () => b, text: async () => JSON.stringify(b) }; }
    const from = Number(q.get("from")), to = Number(q.get("to")), t = [];
    for (let x = Math.ceil(from / step) * step; x <= to; x += step) if (px(x, sym)) t.push(x);
    const b = t.map((x) => px(x, sym)), body = t.length ? { s: "ok", t, o: b.map((x) => x.c), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c) } : { s: "no_data" };
    return { status: 200, ok: true, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) };
  };
  return Promise.resolve().then(() => fn(urls)).finally(() => { globalThis.fetch = real; });
}
const envWith = (records, over = {}) => ({ LAB_STORE: kv(Object.fromEntries(Object.entries(records).map(([w, theses]) => [`lab:${w}`, { theses, notes: {} }]))), NEXUS_AGENT: kv(), NEXUS_LOCK: locks(), ...over });
const theses = (env, w = W) => env.LAB_STORE.read(`lab:${w}`).theses;
const notes = (env, w = W) => env.LAB_STORE.read(`notif:${w}`) || [];
const feed = (env) => env.LAB_STORE.read(RESOLVED_FEED_KEY) || [];

// ── A call settles once ──

test("two hourly runs at the same moment: one result, one alert, one line in the feed", async () => {
  const env = envWith({ [W]: [call("c1")] }, { TELEGRAM_TOKEN: "t" });
  env.NEXUS_AGENT.m.set(`tg:chat:${W}`, "5");
  env.LAB_STORE.onGet = async () => { await new Promise((r) => setTimeout(r, 1)); };
  await withOrderly(wins, async (urls) => {
    await quiet(() => Promise.all([gradePublicTheses(env), gradePublicTheses(env)]));
    assert.equal(urls.filter((u) => u.includes("/sendMessage")).length, 1, "one Telegram message");
  });
  assert.equal(theses(env)[0].gradedOutcome, "WIN");
  assert.equal(notes(env).filter((n) => n.type === "call_resolved").length, 1);
  assert.equal(feed(env).length, 1);
});

test("a later run that reads a copy from before the result doesn't announce it again", async () => {
  const env = envWith({ [W]: [call("c1")] }), before = env.LAB_STORE.m.get(`lab:${W}`);
  await withOrderly(wins, async () => {
    await quiet(() => gradePublicTheses(env));
    env.LAB_STORE.m.set(`lab:${W}`, before); // an edge still serving the old copy
    later(env);
    await quiet(() => gradePublicTheses(env));
  });
  assert.equal(notes(env).filter((n) => n.type === "call_resolved").length, 1);
  assert.equal(feed(env).length, 1);
});

test("a result already saved is never rewritten by a run that worked from an older copy", async () => {
  const done = call("c1", { gradedOutcome: "WIN", gradedR: 2, gradeV: GRADE_V, gradedAt: 111, exitedAt: 100, status: "HIT_TP" });
  for (const stale of [call("c1", { fillState: "OPEN", filledAt: 5 }), call("c1", { gradedOutcome: "LOSS", gradedR: -1, gradeV: GRADE_V, gradedAt: 222, status: "STOPPED_OUT" })]) {
    const env = envWith({ [W]: [done] });
    await writePassFields(env, `lab:${W}`, { theses: [stale] }, () => GRADE_FIELDS);
    const c = theses(env)[0];
    assert.deepEqual([c.gradedOutcome, c.gradedR, c.gradedAt, c.status], ["WIN", 2, 111, "HIT_TP"]);
  }
});

test("the caller's record counts the call once after two runs and a stale read", async () => {
  const env = envWith({ [W]: [call("c1")] });
  await withOrderly(wins, async () => {
    await quiet(() => Promise.all([gradePublicTheses(env), gradePublicTheses(env)]));
    const s = await quiet(() => computeCallerStats(env));
    assert.deepEqual([s[W].calls, s[W].wins, s[W].rSum], [1, 1, 2]);
  });
});

// ── Storage that doesn't answer ──

test("a record that can't be re-read before saving a result is left alone, never replaced by the older copy", async () => {
  const env = envWith({ [W]: [call("c1"), call("new", { isPublic: false })] });
  env.LAB_STORE.down[`lab:${W}`] = 2;
  await writePassFields(env, `lab:${W}`, { theses: [call("c1", { gradedOutcome: "WIN", gradedR: 2, gradeV: GRADE_V })] }, () => GRADE_FIELDS).catch(() => {});
  assert.deepEqual(theses(env).map((t) => t.id), ["c1", "new"], "the call saved in between is still there");
});

test("one wallet that can't be read, and one odd entry, don't stop everyone after them from being settled", async () => {
  const first = "0x" + "0".repeat(40), odd = "0x" + "1".repeat(40);
  const env = envWith({ [first]: [call("a")], [odd]: [null, call("b", { isPublic: false })], [W]: [call("c1")] });
  env.LAB_STORE.down[`lab:${first}`] = 2;
  await withOrderly(wins, () => quiet(() => gradePublicTheses(env).catch(() => {})));
  assert.equal(theses(env)[0].gradedOutcome, "WIN");
});

test("one wallet whose result can't be saved doesn't stop the wallets after it", async () => {
  const first = "0x" + "0".repeat(40), env = envWith({ [first]: [call("a")], [W]: [call("c1")] });
  env.LAB_STORE.downPut[`lab:${first}`] = 9;
  await withOrderly(wins, () => quiet(() => gradePublicTheses(env).catch(() => {})));
  assert.equal(theses(env)[0].gradedOutcome, "WIN");
  assert.equal(notes(env, first).length, 0, "nothing announced for a result that isn't saved");
});

test("two calls of one wallet settling in the same run both reach the alerts and the feed", async () => {
  const env = envWith({ [W]: [call("c1"), call("c2", { takeProfit1: 2650 })] });
  env.LAB_STORE.strict = true; // KV takes one write a second per key
  await withOrderly(wins, () => quiet(() => gradePublicTheses(env)));
  assert.equal(notes(env).filter((n) => n.type === "call_resolved").length, 2);
  assert.deepEqual(feed(env).map((f) => f.thesisId).sort(), ["c1", "c2"]);
});

// ── The minute check ──

const T0 = Math.floor(Date.UTC(2026, 11, 20, 10) / 1000);
const mcall = (id, over = {}) => call(id, { createdAt: (T0 + 30) * 1000, publishMark: { px: 2500, at: T0 * 1000 }, ...over });
async function minuteEnv(records) { _pinMinuteGradeFrom(MINUTE); const env = envWith(records); for (const [w, list] of Object.entries(records)) await indexPublishedCalls(env.LAB_STORE, w, list); return env; }
const minuteRun = (env, min, px = flat, o = {}) => { _pinMinuteGradeFrom(MINUTE); return withOrderly(px, () => quiet(() => runMinuteGrades(env, { nowMs: () => (T0 + min * M) * 1000, mapOpts: { gapMs: 0 }, ...o })), M); };

test("a record that can't be read for a minute doesn't take its open calls off the watch list", async () => {
  const env = await minuteEnv({ [W]: [mcall("c1")] });
  env.LAB_STORE.down[`lab:${W}`] = 2;
  await minuteRun(env, 5);
  assert.ok(env.LAB_STORE.m.has(indexKey(W, "c1")), "still watched");
});

test("a call posted a minute ago, not yet in the copy this run read, stays on the watch list", async () => {
  const env = await minuteEnv({ [W]: [mcall("c1")] });
  env.LAB_STORE.m.set(`lab:${W}`, JSON.stringify({ theses: [], notes: {} }));
  await minuteRun(env, 2);
  assert.ok(env.LAB_STORE.m.has(indexKey(W, "c1")));
});

test("one wallet's failed save doesn't throw away the minutes read for every other coin", async () => {
  const env = await minuteEnv({ [W]: [mcall("c1")], [W2]: [mcall("b1", { symbol: "BTC" })] });
  env.LAB_STORE.downPut[`lab:${W}`] = 9;
  await minuteRun(env, 5);
  assert.ok(env.LAB_STORE.m.has(M1_KEY("PERP_BTC_USDC", dayOf(T0))));
});

test("with more open coins than one run can read, every coin is still checked within a few minutes", async () => {
  const coins = Array.from({ length: 60 }, (_, i) => `AA${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
  const env = await minuteEnv({ [W]: coins.map((c, i) => mcall(`c${i}`, { symbol: c })) });
  for (const min of [5, 6, 7]) await minuteRun(env, min);
  const never = theses(env).filter((t) => !t.fillState).map((t) => t.symbol);
  assert.deepEqual(never, [], `${never.length} coins never looked at`);
});

test("a watch list longer than fifty pages is read to its end", async () => {
  const page = (i) => ({ keys: [{ name: indexKey(W, `c${i}`), metadata: {} }], list_complete: i === 59, cursor: String(i + 1) });
  const got = await listMinuteIndex({ list: async ({ cursor }) => page(Number(cursor || 0)) });
  assert.equal(got.length, 60);
});

// ── A market Orderly removed ──

const listOf = (...without) => ({ success: true, data: { rows: ["BTC", "ETH", "WLD", ...Array.from({ length: 60 }, (_, i) => `X${i}`)].filter((c) => !without.includes(c)).map((c) => ({ symbol: `PERP_${c}_USDC` })) } });
/** Orderly's two answers about a market: the whole list, and the market's own address. `mode` = gone | listed | down. */
const orderlySays = (mode, coin = "WLD", own = { success: true, timestamp: 1 }) => async (url) => {
  if (mode === "down") throw new Error("429");
  if (String(url).endsWith("/v1/public/info")) return mode === "gone" ? listOf(coin) : listOf();
  return mode === "gone" ? own : { success: true, data: { mark_price: 1 } };
};
const wld = (over = {}) => call("w1", { symbol: "WLD", entryPrice: 1, stopLoss: 0.9, takeProfit1: 1.2, publishMark: { px: 1, at: posted * 1000 }, ...over });
const dead = posted + 48 * H;
const wldTape = (t, sym) => (sym === "PERP_WLD_USDC" && t >= dead ? null : { h: 1.02, l: 0.98, c: 1 });
const settle = (env, hour, px, get) => withOrderly(px, () => quiet(() => runSettlement(env, { get, now: () => Date.now() + hour * 3600_000, sleep: async () => {} })));

test("a call on a market Orderly removed is closed as void: not a win, not a loss, said in words, told once", async () => {
  const env = envWith({ [W]: [wld()] });
  for (let h = 0; h < 5; h++) { await settle(env, h, wldTape, orderlySays("gone")); later(env); }
  const c = theses(env)[0];
  assert.deepEqual([c.status, c.fillState, c.expiredReason, c.gradedOutcome], ["EXPIRED", "EXPIRED", "NO_MARKET", undefined]);
  assert.equal(notes(env).filter((n) => n.type === "call_expired").length, 1);
  assert.match(notes(env).find((n) => n.type === "call_expired").message, /WLD LONG .*void.*Orderly.*no longer.*not a win, not a loss/i);
  await withOrderly(wldTape, async () => assert.equal((await quiet(() => computeCallerStats(env)))[W], undefined, "in nobody's record"));
});

test("a minute-checked call on a removed market is closed the same way", async () => {
  const at = Math.floor((Date.now() / 1000 - 6 * H) / H) * H;
  const c = wld({ createdAt: at * 1000 + 30_000, publishMark: { px: 1, at: at * 1000 } }), env = envWith({ [W]: [c] });
  _pinMinuteGradeFrom(MINUTE); await indexPublishedCalls(env.LAB_STORE, W, [c]);
  for (let h = 0; h < 5; h++) { await withOrderly(wldTape, () => quiet(() => runSettlement(env, { get: orderlySays("gone"), now: () => Date.now() + h * 3600_000, sleep: async () => {} })), M); later(env); }
  assert.deepEqual([theses(env)[0].status, theses(env)[0].expiredReason], ["EXPIRED", "NO_MARKET"]);
  assert.equal(env.LAB_STORE.m.has(indexKey(W, "w1")), false, "off the watch list");
});

test("a target or stop that traded before the market was removed still decides the call", async () => {
  const env = envWith({ [W]: [wld()] });
  const px = (t, s) => (s === "PERP_WLD_USDC" && t >= dead ? null : t === posted + 10 * H ? { h: 1.25, l: 1, c: 1.2 } : { h: 1.02, l: 0.98, c: 1 });
  for (let h = 0; h < 5; h++) await settle(env, h, px, orderlySays("gone"));
  assert.deepEqual([theses(env)[0].gradedOutcome, theses(env)[0].status], ["WIN", "HIT_TP"]);
});

test("Orderly not answering, one odd reply, or a market that is still listed never voids a call", async () => {
  for (const seq of [["down", "down", "down", "down", "down"], ["gone", "listed", "gone", "listed", "gone"], ["listed", "listed", "listed", "listed", "listed"], ["gone", "down", "down", "down", "down"]]) {
    const env = envWith({ [W]: [wld()] });
    for (let h = 0; h < seq.length; h++) await settle(env, h, wldTape, orderlySays(seq[h]));
    assert.notEqual(theses(env)[0].status, "EXPIRED", seq.join(" → "));
  }
  // The market's own address says it's gone but the full list still has it (or is cut short): one witness isn't two.
  const env = envWith({ [W]: [wld()] });
  for (let h = 0; h < 5; h++) await settle(env, h, wldTape, async (u) => (String(u).endsWith("/info") ? { success: true, data: { rows: [{ symbol: "PERP_BTC_USDC" }] } } : { success: true, timestamp: 1 }));
  assert.notEqual(theses(env)[0].status, "EXPIRED");
});

test("a call on a symbol Orderly never had is void after a day of it, not open for good", async () => {
  const env = envWith({ [W]: [call("e1", { symbol: "EURUSD", entryPrice: 1.1, stopLoss: 1.2, takeProfit1: 1, direction: "SHORT", publishMark: undefined })] });
  const no = orderlySays("gone", "EUR", { success: false, code: -1005, message: "invalid symbol" }), px = (t, s) => (s === "PERP_EUR_USDC" ? "invalid" : flat());
  for (let h = 0; h < 5; h++) await settle(env, h, px, no);
  assert.notEqual(theses(env)[0].status, "EXPIRED", "not within hours: its prices may only be late");
  for (let h = 5; h < 28; h++) await settle(env, h, px, no);
  assert.deepEqual([theses(env)[0].status, theses(env)[0].expiredReason], ["EXPIRED", "NO_MARKET"]);
});

test("the void rule on its own: prices that stop short of the removal wait a day, and a decided or unsettleable call is never void", async () => {
  const { voidGrade } = await import("./marketGone.mjs");
  const SYM = "PERP_WLD_USDC", since = 1e12, day = 24 * 3600_000, gone = new Map([[SYM, since]]), open = { outcome: "PENDING" }, at = (ms) => ({ to: (since + ms) / 1000 });
  const v = (t, cd, g, now, map = gone) => voidGrade(t, cd, g, map, now)?.expiredReason ?? null;
  assert.equal(v(wld(), at(1000), open, since + 3 * 3600_000), "NO_MARKET", "prices reach the removal: void once it is confirmed");
  assert.equal(v(wld(), at(-1000), open, since + 3 * 3600_000), null, "they stop short of it: not yet");
  assert.equal(v(wld(), at(-1000), open, since + day), "NO_MARKET");
  for (const outcome of ["WIN", "LOSS", "EXPIRED", "INVALID"]) assert.equal(v(wld(), at(1000), { outcome }, since + 9 * day), null, outcome);
  assert.equal(v(wld({ gradedOutcome: "WIN" }), at(1000), open, since + 9 * day), null);
  assert.equal(v(wld({ stopLoss: 2 }), at(1000), open, since + 9 * day), null, "levels that can't be settled already say so");
  assert.equal(v(wld(), at(1000), open, since + 9 * day, null), null, "what we know couldn't be read: nothing is void");
  assert.equal(v(wld(), at(1000), open, since + 9 * day, new Map()), null);
});

test("every place that names a closed call has words for a void one", () => {
  const t = wld({ fillState: "EXPIRED", status: "EXPIRED", expiredReason: "NO_MARKET", expiredAt: Date.now() - 1000 });
  assert.match(expiredLabel(t), /VOID · market removed/);
  assert.match(fillEventMessage(t, "EXPIRED").message, /void/);
  assert.doesNotMatch(fillEventMessage(t, "EXPIRED").message, /undefined|didn't reach/);
  assert.match(originalState(t).line, /void/i);
  assert.doesNotMatch(originalState(t).line, /never reached/);
  const meta = callPageMeta(t, { wallet: W, id: "w1" });
  assert.match(meta.result, /^void: market removed$/);
  assert.match(meta.description, /Not a win, not a loss/);
  assert.match(callPageMeta({ ...t, expiredReason: "TIME", fillWithinH: 12 }, { wallet: W, id: "w1" }).result, /^expired: not filled in 12h$/);
  const row = myCallRows({ wallet: W, calls: [], recent: [], expired: [callStatusRow(t, null)] }, Date.now()).find((r) => /expired/.test(r.id));
  assert.match(`${row.title} ${row.detail}`, /void/i);
  assert.doesNotMatch(`${row.detail} ${row.graded}`, /didn't reach|never filled/);
  assert.equal(callInvalidReason(t) || null, null);
});

test("a void call's page, share card and check link never show it as open", async () => {
  const env = envWith({ [W]: [wld({ fillState: "EXPIRED", status: "EXPIRED", expiredReason: "NO_MARKET", expiredAt: 5, gradeV: GRADE_V })] });
  const og = await handleOgThesis(["og", "thesis", W, "w1"], new Request("https://og.test/x"), env, { getCandles: async () => null });
  assert.match(await og.text(), /NOT COUNTED/);
  const v = await (await handleVerify(["verify", W, "w1"], new Request("https://og.test/x"), env, { getCandles: async () => null })).json();
  assert.equal(v.closed.reason, "NO_MARKET");
  assert.ok(/if \(!isSettled\(thesis\)\)/.test(readFileSync(new URL("./index.js", import.meta.url), "utf8")), "the call page keeps the stored close");
});

// ── The owner hears when settling stops ──

const job = () => beats.JOBS.find((j) => j.id === "settle");
test("a settler that has stopped raises an alert within three hours, and one that is on time doesn't", () => {
  assert.ok(job(), "nothing watches it today");
  assert.equal(job().alert, true);
  assert.ok(job().maxMin > 60 && job().maxMin <= 180);
  const now = Date.now(), late = (min) => beats.alertJobs({ settle: now - min * 60_000 }, now).find((j) => j.id === "settle").late;
  assert.deepEqual([late(61), late(181)], [false, true]);
});

test("the settler only counts as having run when it finished: not when it was skipped, and not when storage was down", async () => {
  const env = envWith({ [W]: [call("c1")], [W2]: [call("c2")] }), stamp = () => env.NEXUS_AGENT.m.get("ops:labapi:beat:settle") ?? null;
  env.LAB_STORE.list = async () => { throw new Error("KV list failed: 500"); };
  await settle(env, 0, flat, orderlySays("listed")).catch(() => {});
  assert.equal(stamp(), null, "the list of wallets didn't load");
  const ok = envWith({ [W]: [call("c1")], [W2]: [call("c2")] });
  ok.LAB_STORE.down[`lab:${W}`] = 99; ok.LAB_STORE.down[`lab:${W2}`] = 99;
  await settle(ok, 0, flat, orderlySays("listed"));
  assert.equal(ok.NEXUS_AGENT.m.has("ops:labapi:beat:settle"), false, "no wallet could be read");
  ok.LAB_STORE.down = {};
  await settle(ok, 1, flat, orderlySays("listed"));
  assert.equal(ok.NEXUS_AGENT.m.has("ops:labapi:beat:settle"), true);
});

test("a call that still can't be checked after six hours is named to the owner by itself, while the rest settle", async () => {
  const env = envWith({ [W]: [call("c1"), call("z1", { symbol: "ZZZ" })] }), px = (t, s) => (s === "PERP_ZZZ_USDC" ? "invalid" : flat());
  const items = async () => settleItems(env.LAB_STORE.read(settlement.SETTLE_LAST_KEY));
  await settle(env, 0, px, orderlySays("listed"));
  assert.deepEqual(await items(), []);
  await settle(env, 7, px, orderlySays("listed"));
  const [it] = await items();
  assert.match(it.text, /ZZZ/);
  assert.equal((await items()).length, 1);
  assert.equal(env.NEXUS_AGENT.m.has("ops:labapi:beat:settle"), true, "one stuck coin isn't a stopped settler");
});

test("the hourly job runs the settler, the digest names what is stuck, and a skipped minute run isn't stamped", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), dig = readFileSync(new URL("./opsDigest.mjs", import.meta.url), "utf8");
  assert.ok(/await runSettlement\(env/.test(src), "the cron");
  assert.ok(/settleItems\(/.test(dig), "the digest");
  assert.ok(/if \(!r\.skipped && [^\n]*await stampJob\(env, "m1"\)/.test(src), "the minute stamp");
});
