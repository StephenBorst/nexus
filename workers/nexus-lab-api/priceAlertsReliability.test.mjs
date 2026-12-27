// Price alerts when something goes wrong: two runs at once, a price chopping round the level, storage that doesn't answer, a market
// Orderly removed, Telegram down. No real network. Run: node --test workers/nexus-lab-api/priceAlertsReliability.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { labSaveMessage } from "../../app/lib/labAuth.mjs";
import { handlePriceAlerts } from "./routes-pricealerts.mjs";
import * as watch from "./priceWatch.mjs";
import * as bars from "./alertBars.mjs";
import { appendNotification } from "./shared.mjs";
import { inboxRows } from "../../app/lib/inbox.mjs";
import { NexusLock } from "./lock.mjs";

const { runPriceWatch, PRICE_INDEX_KEY, PRICE_CURSOR_KEY, priceFiredKey, priceListKey } = watch;
const alice = privateKeyToAccount("0x" + "a1".repeat(32)), A = alice.address.toLowerCase(), B = "0x" + "b".repeat(40);
const MIN = 60_000, T0 = Date.parse("2026-12-27T04:00:10Z"), M0 = Math.floor(T0 / MIN) * MIN;
const labAuth = async () => { const ts = Date.now(); return { ts, sig: await alice.signMessage({ message: labSaveMessage(alice.address, ts) }) }; };

/** Storage that can be told to fail: `down` = keys whose next reads throw, `downPut` = the same for writes. */
function kv(seed = {}) {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const o = { m, down: {}, downPut: {},
    async get(k) { if (o.down[k] > 0) { o.down[k]--; throw new Error("KV get failed: 500"); } return m.has(k) ? m.get(k) : null; },
    async put(k, v) { if (o.downPut[k] > 0) { o.downPut[k]--; throw new Error("KV put failed: 429"); } m.set(k, String(v)); },
    async delete(k) { m.delete(k); }, read: (k) => JSON.parse(m.get(k) ?? "null") };
  return o;
}
/** The deployed lock itself, one request at a time per key, as a Durable Object runs it. */
function locks() {
  const by = new Map();
  return { idFromName: (k) => k, get: (k) => {
    if (!by.has(k)) { const s = new Map(); by.set(k, { q: Promise.resolve(), o: new NexusLock({ storage: { get: async (x) => s.get(x), put: async (x, v) => void s.set(x, v), delete: async (x) => void s.delete(x) } }) }); }
    const e = by.get(k);
    return { fetch: (url) => (e.q = e.q.then(() => e.o.fetch(new Request(url)))) };
  } };
}
const alert = (id, over = {}) => ({ id, coin: "BTC", level: 60000, dir: "above", setAt: T0, setMark: 58000, channels: { phone: true, telegram: true }, ...over });
const env = (over = {}, lists = { [A]: [alert("a1")] }) => ({
  LAB_STORE: kv({ [PRICE_INDEX_KEY]: Object.keys(lists), ...Object.fromEntries(Object.entries(lists).map(([w, l]) => [priceListKey(w), l])) }), NEXUS_LOCK: locks(), ...over });
const crossed = [{ t: M0 + 3 * MIN, h: 60100, l: 58000, c: 60050 }], quiet = [{ t: M0 + 3 * MIN, h: 59000, l: 58000, c: 58500 }];
const opts = (n, getBars, over = {}) => ({ now: T0 + n * 5 * MIN, getBars, getGone: async () => new Set(), mapOpts: { gapMs: 0 }, sleep: async () => {}, ...over });
const collect = (reply = { telegram: "sent" }) => { const sent = []; const f = async (w, n, o) => { sent.push({ w, n, o }); return typeof reply === "function" ? reply(sent.length) : reply; }; f.sent = sent; return f; };

// ── Fires once ──

test("two runs at the same moment send one alert, not two", async () => {
  const e = env(), notify = collect();
  await Promise.all([1, 2].map(() => runPriceWatch(e, notify, opts(1, async () => { await new Promise((r) => setTimeout(r, 15)); return crossed; }))));
  assert.equal(notify.sent.length, 1);
});

test("a run that can't see the last run's stamp yet (storage is up to a minute behind) doesn't send it again", async () => {
  const e = env(), notify = collect();
  await runPriceWatch(e, notify, opts(1, async () => crossed));
  e.LAB_STORE.m.delete(priceFiredKey(A)); // what a stale read looks like
  await runPriceWatch(e, notify, opts(1, async () => crossed));
  assert.equal(notify.sent.length, 1);
});

test("a price chopping across the level for hours fires once", async () => {
  const e = env(), notify = collect();
  for (let n = 1; n <= 30; n++) await runPriceWatch(e, notify, opts(n, async (_c, from, to) => {
    const out = []; for (let t = Math.ceil(from / MIN) * MIN; t <= to; t += MIN) out.push({ t, h: t % (2 * MIN) ? 60200 : 59900, l: 59800, c: 60000 }); return out;
  }));
  assert.equal(notify.sent.length, 1);
});

test("fired stamps that can't be read are not 'never fired': nothing is sent again and the stamps are kept", async () => {
  const e = env({ NEXUS_LOCK: undefined }), notify = collect(), K = priceFiredKey(A);
  await runPriceWatch(e, notify, opts(1, async () => crossed));
  const stored = e.LAB_STORE.m.get(K);
  e.LAB_STORE.down[K] = 2; // the read and its retry
  await runPriceWatch(e, notify, opts(2, async () => [{ ...crossed[0], t: M0 + 8 * MIN }]));
  assert.equal(notify.sent.length, 1);
  assert.equal(e.LAB_STORE.m.get(K), stored);
});

// ── Never lost in silence ──

test("a list that can't be read keeps the clock where it was, so the cross is found on the next run; other people's alerts still go", async () => {
  const e = env({}, { [A]: [alert("a1")], [B]: [alert("b1")] }), notify = collect();
  e.LAB_STORE.m.set(PRICE_CURSOR_KEY, String(T0));
  e.LAB_STORE.down[priceListKey(A)] = 2;
  // Bars as Orderly serves them: only what was asked for.
  const get = async (_c, from, to) => [...crossed, { t: M0 + 40 * MIN, h: 58500, l: 58000, c: 58200 }, { t: M0 + 39 * MIN, h: 58500, l: 58000, c: 58200 }].filter((b) => b.t >= from && b.t <= to);
  await runPriceWatch(e, notify, opts(1, get));
  assert.deepEqual(notify.sent.map((s) => s.w), [B]);
  await runPriceWatch(e, notify, opts(8, get));
  assert.deepEqual(notify.sent.map((s) => s.w), [B, A]);
});

test("every coin with an alert is checked, however many there are", async () => {
  const coins = Array.from({ length: 60 }, (_, i) => `C${i}`), e = env({}, { [A]: coins.slice(0, 20), [B]: coins.slice(20, 40), ["0x" + "c".repeat(40)]: coins.slice(40) });
  for (const w of e.LAB_STORE.read(PRICE_INDEX_KEY)) e.LAB_STORE.m.set(priceListKey(w), JSON.stringify(e.LAB_STORE.read(priceListKey(w)).map((c) => alert(c, { coin: c }))));
  const notify = collect(), asked = new Set();
  await runPriceWatch(e, notify, opts(1, async (c) => { asked.add(c); return crossed; }));
  assert.equal(asked.size, 60);
  assert.equal(notify.sent.length, 60);
});

const post = async (e, path, body, deps) => handlePriceAlerts(["alerts", "price", A, ...(path ? [path] : [])],
  new Request(`https://og.test/alerts/price/${A}/${path}`, { method: "POST", body: JSON.stringify({ labAuth: await labAuth(), ...body }) }), e, { readMark: async () => 58000, goneMarkets: async () => new Set(), ...deps });

test("adding an alert never writes over a list that couldn't be read: yours, or the list of everyone with alerts", async () => {
  for (const key of [priceListKey(A), priceFiredKey(A), PRICE_INDEX_KEY]) {
    const e = env({}, { [B]: [alert("b1")], [A]: [alert("a1"), alert("a2")] });
    if (key === PRICE_INDEX_KEY) e.LAB_STORE.m.set(key, JSON.stringify([B])); // A isn't on it yet
    const before = new Map(e.LAB_STORE.m);
    e.LAB_STORE.down[key] = 2;
    const r = await post(e, "add", { coin: "BTC", level: 61000 });
    assert.equal(r.status, 503, key);
    assert.match((await r.json()).hint, /Nothing changed/);
    assert.deepEqual(e.LAB_STORE.m, before, key);
  }
  const e = env(); e.LAB_STORE.down[priceListKey(A)] = 2;
  assert.equal((await post(e, "", {})).status, 503, "an unread list is never shown as 'no alerts'");
});

test("an alert nobody would check is never saved as 'Set'", async () => {
  // Full: 500 wallets, each still waiting on an alert.
  const lists = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ["0x" + (i + 1).toString(16).padStart(40, "0"), [alert(`x${i}`)]]));
  const full = env({}, lists), r = await post(full, "add", { coin: "BTC", level: 61000 });
  assert.equal(r.status, 409);
  assert.match((await r.json()).hint, /[Nn]othing was set/);
  assert.equal(full.LAB_STORE.m.has(priceListKey(A)), false);
  // One of them has nothing waiting any more: that place is free.
  full.LAB_STORE.m.set(priceFiredKey(Object.keys(lists)[7]), JSON.stringify({ x7: { at: T0, px: 60100 } }));
  assert.equal((await post(full, "add", { coin: "BTC", level: 61000 })).status, 200);
  assert.equal(full.LAB_STORE.read(PRICE_INDEX_KEY).length, 500);
  // The index refuses the write: the alert must not be left in the list.
  const e = env({}, {}); e.LAB_STORE.downPut[PRICE_INDEX_KEY] = 9;
  assert.equal((await post(e, "add", { coin: "BTC", level: 61000 })).status, 503);
  assert.equal(e.LAB_STORE.m.has(priceListKey(A)), false);
});

test("two alerts that fire together for one person are spaced, and one the list refused is sent on the next run", async () => {
  const e = env({}, { [A]: [alert("a1"), alert("a2", { level: 60050 })] }), waits = [], K = `notif:${A}`;
  const notify = (w, n, o) => appendNotification(e, w, n, o);
  e.LAB_STORE.downPut[K] = 1;
  await runPriceWatch(e, notify, opts(1, async () => crossed, { sleep: async (ms) => { waits.push(ms); } }));
  assert.deepEqual(e.LAB_STORE.read(K).map((n) => n.alertId), ["a2"]);
  assert.ok(waits.some((ms) => ms >= 1000), "storage takes one write a second to one key");
  await runPriceWatch(e, notify, opts(2, async () => quiet));
  await runPriceWatch(e, notify, opts(3, async () => quiet));
  assert.deepEqual(e.LAB_STORE.read(K).map((n) => n.alertId).sort(), ["a1", "a2"], "each once");
});

test("a stamp that couldn't be saved sends nothing, and the alert still goes once later", async () => {
  const e = env(), notify = collect();
  e.LAB_STORE.downPut[priceFiredKey(A)] = 2; // the write and its retry
  assert.equal((await runPriceWatch(e, notify, opts(1, async () => crossed))).held, 1);
  assert.equal(notify.sent.length, 0);
  assert.equal(e.LAB_STORE.m.has(PRICE_CURSOR_KEY), false);
  e.NEXUS_LOCK = locks(); // ten minutes on, the claim has run out
  for (const n of [3, 4]) await runPriceWatch(e, notify, opts(n, async () => crossed));
  assert.equal(notify.sent.length, 1);
});

test("the lock can't be reached: the run stops before anything is sent, and the next one catches up", async () => {
  const e = env(), notify = collect(), real = e.NEXUS_LOCK;
  e.NEXUS_LOCK = { idFromName: (k) => k, get: () => ({ fetch: async () => { throw new Error("down"); } }) };
  await assert.rejects(runPriceWatch(e, notify, opts(1, async () => crossed)));
  assert.equal(notify.sent.length, 0);
  e.NEXUS_LOCK = real;
  await runPriceWatch(e, notify, opts(2, async () => crossed));
  assert.equal(notify.sent.length, 1);
});

// ── A market Orderly removed ──

const LISTED = ["PERP_BTC_USDC", "PERP_ETH_USDC", ...Array.from({ length: 60 }, (_, i) => `PERP_X${i}_USDC`)].map((symbol) => ({ symbol }));
const orderly = ({ info = { success: true, data: { rows: LISTED } }, market = { success: true, timestamp: 1 } } = {}) => async (url) => {
  const r = url.includes("/public/info") ? info : market; if (r instanceof Error) throw r; return r;
};

test("gone = Orderly's own answer for the market AND the whole market list without it; anything else is not", async () => {
  const gone = async (o, coin = "WLD") => [...await bars.goneMarkets([coin], { get: orderly(o) })];
  assert.deepEqual(await gone({}), ["WLD"], "read live 2026-12-27: { success: true, timestamp } and no data");
  assert.deepEqual(await gone({ market: { success: false, code: -1005, message: "invalid symbol PERP_WLD_USDC" } }), ["WLD"]);
  assert.deepEqual(await gone({}, "BTC"), [], "still listed");
  const no = [{ info: new Error("429") }, { market: new Error("timeout") }, { info: { success: true, data: { rows: LISTED.slice(0, 10) } } }, { info: { success: false, code: -1003 } },
    { market: { success: false, code: -1003, message: "rate limit" } }, { market: { success: true, data: { mark_price: 1 } } }, { market: null }];
  for (const o of no) assert.deepEqual(await gone(o), [], JSON.stringify(o));
});

test("an alert on a market Orderly removed ends by itself, is said once in plain words, and stops holding everyone's clock", async () => {
  const wld = alert("w1", { coin: "WLD", level: 0.8123, setMark: 0.7 }), e = env({}, { [A]: [wld, alert("a1")], [B]: [alert("b1")] }), notify = collect();
  const get = async (c) => (c === "WLD" ? [] : quiet), over = { getGone: async (coins) => new Set(coins.filter((c) => c === "WLD")) };
  await runPriceWatch(e, notify, opts(1, get, over));
  await runPriceWatch(e, notify, opts(2, get, over));
  assert.equal(notify.sent.length, 0, "not on a short look");
  assert.equal(e.LAB_STORE.m.has(PRICE_CURSOR_KEY), false);
  await runPriceWatch(e, notify, opts(3, get, over));
  await runPriceWatch(e, notify, opts(4, get, over));
  assert.equal(notify.sent.length, 1);
  const { w, n } = notify.sent[0];
  assert.equal(w, A);
  assert.equal(n.message, "Orderly no longer lists WLD, so your alert at $0.8123 is switched off. It didn’t fire.");
  assert.equal(Number(e.LAB_STORE.m.get(PRICE_CURSOR_KEY)), T0 + 20 * MIN, "the clock moves again");
  const [row] = inboxRows([n], A);
  assert.equal(row.share, null, "nothing fired: no share card");
  assert.ok(row.unread);
  // It no longer sits in the list as waiting, and no longer takes one of the 20.
  assert.deepEqual((await (await post(e, "", {})).json()).alerts.map((a) => a.id), ["a1"]);
  assert.equal((await post(e, "add", { coin: "BTC", level: 61000 })).status, 200);
  assert.deepEqual(e.LAB_STORE.read(priceListKey(A)).map((a) => a.coin), ["BTC", "BTC"]);
});

test("Orderly having a bad minute never ends an alert: one good answer, or a gap, starts the count again", async () => {
  const seen = (pattern, step = 1) => async () => {
    const e = env({}, { [A]: [alert("w1", { coin: "WLD" })] }), notify = collect();
    for (let i = 0; i < pattern.length; i++) await runPriceWatch(e, notify, opts(1 + i * step, async () => (pattern[i] === "b" ? quiet : []), { getGone: async (c) => new Set(pattern[i] === "g" ? c : []) }));
    return notify.sent.length;
  };
  assert.equal(await seen("ggg")(), 1);
  for (const p of ["gg.gg", "ggbgg", ".......", "g.g.g.g"]) assert.equal(await seen(p)(), 0, p);
  assert.equal(await seen("ggg", 4)(), 0, "looks 20 minutes apart aren't one unbroken stretch");
});

test("an alert can't be set on a market Orderly doesn't list, and says so instead of 'try again'", async () => {
  const e = env({}, {}), gone = { readMark: async () => null, goneMarkets: async (c) => new Set(c) };
  const r = await post(e, "add", { coin: "wld", level: 1 }, gone), j = await r.json();
  assert.deepEqual([r.status, j.error], [400, "not_listed"]);
  assert.match(j.hint, /Orderly doesn’t list a WLD market/);
  assert.equal((await (await post(e, "add", { coin: "BTC", level: 1 }, { readMark: async () => null })).json()).error, "no_mark", "a price that only failed to load is still 'try again'");
});

// ── Telegram ──

/** Telegram's API: each call takes the next reply. A number = that status; "net" = no answer. */
function telegram(replies, run) {
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).startsWith("https://api.telegram.org/"), String(url));
    calls.push(JSON.parse(init.body));
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r === "net") throw new Error(`fetch failed: ${url}`);
    const [status, extra] = Array.isArray(r) ? r : [r];
    return Response.json({ ok: status === 200, ...(extra || {}) }, { status });
  };
  return run(calls).finally(() => { globalThis.fetch = real; });
}
const tgEnv = (over) => { const e = env({ TELEGRAM_TOKEN: "123:SECRET", ...over }); e.LAB_STORE.m.set(`tg:chat:${A}`, "777"); return e; };
const deliver = (e) => (w, n, o) => appendNotification(e, w, n, { telegramTries: 3, sleep: async () => {}, ...o });

test("Telegram busy or down for a moment: the message still goes, once", async () => {
  for (const first of [[429, { parameters: { retry_after: 1 } }], 502, 500, "net"]) await telegram([first, 200], async (calls) => {
    const e = tgEnv();
    await runPriceWatch(e, deliver(e), opts(1, async () => crossed));
    await runPriceWatch(e, deliver(e), opts(2, async () => crossed));
    assert.equal(calls.length, 2, JSON.stringify(first));
    assert.match(calls[1].text, /BTC moved above \$60,000/);
    assert.equal(e.LAB_STORE.read(`notif:${A}`).length, 1);
  });
});

test("Telegram down for longer: only the Telegram message is tried again on later runs, for an hour, then dropped", async () => {
  await telegram([502, 502, 502, 502, 502, 502, 200], async (calls) => {
    const e = tgEnv();
    for (let n = 1; n <= 4; n++) await runPriceWatch(e, deliver(e), opts(n, async () => crossed));
    assert.equal(calls.length, 7, "3 tries, 3 tries, then through; nothing after");
    assert.equal(e.LAB_STORE.read(`notif:${A}`).length, 1, "the in-app row once");
  });
  await telegram([502], async (calls) => {
    const e = tgEnv();
    for (let n = 1; n <= 30; n++) await runPriceWatch(e, deliver(e), opts(n, async () => crossed));
    assert.ok(calls.length >= 30 && calls.length <= 42, String(calls.length));
    const stamp = e.LAB_STORE.read(priceFiredKey(A)).a1;
    assert.deepEqual(stamp, { at: crossed[0].t, px: 60100 }, "dropped, and still fired");
  });
});

test("not linked, blocked, or switched off: no retry, no error, and the alert is in the list", async () => {
  await telegram([200], async (calls) => {
    const e = tgEnv(); e.LAB_STORE.m.delete(`tg:chat:${A}`);
    assert.equal((await runPriceWatch(e, deliver(e), opts(1, async () => crossed))).fired, 1);
    assert.equal(calls.length, 0);
    assert.equal(e.LAB_STORE.read(`notif:${A}`).length, 1);
    assert.deepEqual(e.LAB_STORE.read(priceFiredKey(A)).a1, { at: crossed[0].t, px: 60100 });
  });
  for (const no of [403, 400]) await telegram([no], async (calls) => {
    const e = tgEnv();
    for (let n = 1; n <= 3; n++) await runPriceWatch(e, deliver(e), opts(n, async () => crossed));
    assert.equal(calls.length, 1, `${no} is a refusal, not a hiccup`);
    assert.equal(e.LAB_STORE.read(`notif:${A}`).length, 1);
  });
  await telegram([502], async (calls) => {
    const e = tgEnv(); e.LAB_STORE.m.set(priceListKey(A), JSON.stringify([alert("a1", { channels: { phone: true, telegram: false } })]));
    await runPriceWatch(e, deliver(e), opts(1, async () => crossed));
    assert.equal(calls.length, 0);
  });
});

test("Telegram down for everyone: the run stops knocking after three people and the rest wait for the next one", async () => {
  const lists = Object.fromEntries(Array.from({ length: 12 }, (_, i) => ["0x" + (i + 1).toString(16).padStart(40, "0"), [alert(`x${i}`)]]));
  const e = env({ TELEGRAM_TOKEN: "123:SECRET" }, lists);
  for (const w of Object.keys(lists)) e.LAB_STORE.m.set(`tg:chat:${w}`, "7");
  await telegram([502], async (calls) => { await runPriceWatch(e, deliver(e), opts(1, async () => crossed)); assert.equal(calls.length, 9); });
  await telegram([200], async (calls) => { await runPriceWatch(e, deliver(e), opts(2, async () => crossed)); assert.equal(calls.length, 12); });
  for (const w of Object.keys(lists)) assert.equal(e.LAB_STORE.read(`notif:${w}`).length, 1);
});

test("the bot's token never reaches a log line", async () => {
  const lines = [], real = console.error; console.error = (...a) => lines.push(a.map(String).join(" "));
  try { await telegram(["net"], async () => { const e = tgEnv(); await runPriceWatch(e, deliver(e), opts(1, async () => crossed)); }); } finally { console.error = real; }
  assert.ok(lines.length > 0, "a failed send is logged");
  assert.ok(lines.every((l) => !l.includes("SECRET")), lines.join("\n"));
});

test("other notifications keep one Telegram try, so a page never waits on it", async () => {
  await telegram([502], async (calls) => {
    const e = tgEnv(), r = await appendNotification(e, A, { id: "c1", type: "comment", message: "kai commented" });
    assert.equal(calls.length, 1);
    assert.equal(r.telegram, "retry");
  });
});

test("a price-alert check that stops running reaches the owner, and the cron asks for the three tries", async () => {
  const { alertJobs, BEAT_PREFIX, JOBS } = await import("./jobBeats.mjs");
  assert.ok(BEAT_PREFIX && JOBS.some((j) => j.id === "palerts"));
  assert.equal(alertJobs({ palerts: T0 }, T0 + 31 * MIN).find((j) => j.id === "palerts").late, true);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), block = src.slice(src.indexOf("await runPriceWatch("), src.indexOf("[price-watch] failed"));
  assert.match(block, /telegramTries: 3/);
  assert.match(block, /if \(!r\.skipped\) await stampJob\(env, "palerts"\)/);
});
