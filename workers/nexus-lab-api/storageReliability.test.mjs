// Saved calls, watchlists, caller records and Telegram links when storage doesn't answer, two writers meet, or a list is long.
// Every test here is a way something saved could be lost or skipped in silence. No real network.
// Run: node --test workers/nexus-lab-api/storageReliability.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { labSaveMessage } from "../../app/lib/labAuth.mjs";
import { NexusLock } from "./lock.mjs";
import { REGISTRY_KEY } from "./callLock.mjs";
import { handleLab } from "./routes-lab.mjs";
import { handleThesisRegistration } from "./routes-thesisreg.mjs";
import { encodeRegisterThesis, THESIS_REGISTRY } from "./thesisRegister.mjs";
import { handleCallStatus } from "./routes-callstatus.mjs";
import { handleSmart, sweepTrackedXray } from "./routes-smart.mjs";
import { sweepHlTapes } from "./routes-hltape.mjs";
import { runWalletWatch, CURSOR_KEY } from "./walletWatch.mjs";
import { handleTelegram, secureTelegramWebhook, webhookSecret } from "./routes-telegram.mjs";
import { deliverSignals } from "./signal-delivery.mjs";
import { runRegWatch, REGWATCH_KEY } from "./regWatch.mjs";
import { listAllKeys } from "./kvList.mjs";
import { resolveDuplicates } from "./callDedupe.mjs";
import { snapshotStances } from "./grading.mjs";
import { makeMinuteCandles, M1_KEY, dayOf } from "./minuteCandles.mjs";
import { makeGradeCandles } from "./gradeCandles.mjs";

const alice = privateKeyToAccount("0x" + "a1".repeat(32)), A = alice.address.toLowerCase();
const B = "0x" + "b".repeat(40), HOUR = 3600_000;
const labAuth = async () => { const ts = Date.now(); return { ts, sig: await alice.signMessage({ message: labSaveMessage(alice.address, ts) }) }; };

/** Storage that can be told to fail: `down[key]` / `downPut[key]` = how many of its next reads / writes throw. Pages like KV: 1000 keys. */
function kv(seed = {}) {
  const m = new Map(Object.entries(seed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])), meta = new Map();
  const o = { m, meta, down: {}, downPut: {}, onGet: null,
    async get(k) { if (o.down[k] > 0) { o.down[k]--; throw new Error("KV get failed: 500"); } const v = m.has(k) ? m.get(k) : null; if (o.onGet) await o.onGet(k); return v; },
    async put(k, v, opt) { if (o.downPut[k] > 0) { o.downPut[k]--; throw new Error("KV put failed: 429"); } m.set(k, String(v)); if (opt?.metadata) meta.set(k, opt.metadata); },
    async delete(k) { m.delete(k); meta.delete(k); },
    async list({ prefix, cursor }) {
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), at = Number(cursor || 0), end = at + 1000;
      return { keys: all.slice(at, end).map((name) => ({ name, metadata: meta.get(name) })), list_complete: end >= all.length, ...(end < all.length ? { cursor: String(end) } : {}) };
    },
    read: (k) => JSON.parse(m.get(k) ?? "null") };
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
let ip = 0;
const req = (method, path, body, headers = {}) => new Request(`https://og.test${path}`, { method, headers: { "Content-Type": "application/json", "cf-connecting-ip": `10.9.0.${++ip % 250}`, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const out = async (res) => ({ status: res.status, body: await res.json().catch(() => null) });
/** What a worker does with a route that throws: a 500. */
const answer = async (f) => { try { return await out(await f()); } catch (e) { return { status: 500, body: { error: String(e?.message || e) } }; } };
const quiet = async (fn) => { const e = console.error, l = console.log; console.error = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.log = l; } };

const NOW = Date.now();
const call = (id, over = {}) => ({ id, symbol: "BTC", direction: "LONG", entryPrice: 60000, stopLoss: 59000, takeProfit1: 62000, isPublic: true, createdAt: NOW - 5 * HOUR, status: "ACTIVE", ...over });
const priv = (id) => call(id, { isPublic: false, notes: "my own notes" });
const put = async (env, body, addr = A) => answer(async () => handleLab(["lab", addr], req("PUT", `/lab/${addr}`, { notes: {}, ...body, labAuth: await labAuth() }), env, { readMark: async () => null }));

// ── Calls from an on-chain registration ──

const T0 = 1_790_000_000_000, W = "0x" + "ab".repeat(20), TX = "0x" + "7".repeat(64);
const regCall = { walletAddress: W, bankrApiKey: "bk", symbol: "BTC", direction: "LONG", entryPrice: 84150, stopLoss: 83300, takeProfit1: 85425, notes: "breakout" };
function chain({ onReceipt } = {}) {
  const word = "0x" + "0".repeat(24) + W.slice(2);
  return async (method) => {
    if (method === "eth_getTransactionReceipt") { if (onReceipt) await onReceipt(); return { status: "0x1", blockNumber: "0x10", logs: [{ address: THESIS_REGISTRY, topics: ["0x" + "1".repeat(64), "0x" + "0".repeat(62) + "64", word] }] }; }
    if (method === "eth_getTransactionByHash") return { input: encodeRegisterThesis(regCall) };
    if (method === "eth_getBlockByNumber") return { timestamp: "0x" + Math.floor(T0 / 1000).toString(16) };
    return "0x" + "0".repeat(63) + "1";
  };
}
const index = (env, rpc = chain()) => answer(() => handleThesisRegistration(["theses", "index"], req("POST", "/theses/index", { walletAddress: W, txHash: TX }), env, { rpc, readMark: async () => null, now: () => T0 + 60_000, sleep: async () => {} }));
const saved = { theses: [priv("mine-1"), priv("mine-2")], notes: { BTC: "keep me" } };

test("a call registered on-chain while the wallet's record can't be read: refused, and the saved calls and notes stay", async () => {
  const env = { LAB_STORE: kv({ [`lab:${W}`]: saved }) };
  env.LAB_STORE.down[`lab:${W}`] = 2; // the read and its retry
  const r = await index(env);
  assert.deepEqual(env.LAB_STORE.read(`lab:${W}`).theses.map((t) => t.id).sort(), ["mine-1", "mine-2"], "nothing of theirs is lost");
  assert.deepEqual(env.LAB_STORE.read(`lab:${W}`).notes, { BTC: "keep me" });
  assert.equal(r.status, 503, "a retry fixes it, so it says so");
  assert.equal((await index(env)).status, 200, "and the retry writes the call");
  assert.equal(env.LAB_STORE.read(`lab:${W}`).theses.length, 3);
});

test("a call the owner saves while the chain is being read is still there afterwards", async () => {
  const env = { LAB_STORE: kv({ [`lab:${W}`]: saved }), NEXUS_LOCK: locks() };
  const r = await index(env, chain({ onReceipt: async () => { await env.LAB_STORE.put(`lab:${W}`, JSON.stringify({ theses: [priv("just-saved"), ...saved.theses], notes: saved.notes })); } }));
  assert.equal(r.status, 200);
  const ids = env.LAB_STORE.read(`lab:${W}`).theses.map((t) => t.id);
  assert.ok(ids.includes("just-saved"), `kept: ${ids}`);
  assert.equal(ids.length, 4);
});

test("a registration whose 'already sent' note can't be read is not sent (and paid for) again", async () => {
  const env = { LAB_STORE: kv(), NEXUS_LOCK: locks() };
  let sent = 0;
  const send = () => answer(() => handleThesisRegistration(["proxy", "thesis-register"], req("POST", "/proxy/thesis-register", regCall), env, {
    rpc: chain(), readMark: async () => null, now: () => T0 + 60_000, sleep: async () => {}, fetchImpl: async () => { sent++; return { status: 200, json: async () => ({ success: true, status: "queued" }) }; } }));
  await send();
  assert.equal(sent, 1);
  const pending = [...env.LAB_STORE.m.keys()].find((k) => k.startsWith("thesisreg:pending:"));
  env.LAB_STORE.down[pending] = 2;
  const again = await send();
  assert.equal(sent, 1, "one transaction");
  assert.equal(again.status, 503);
});

// ── The owner's own save ──

const seedCaller = (over = {}) => {
  const t = call("c1", { publishedAt: NOW - 5 * HOUR, publishMark: { px: 60000, at: NOW - 5 * HOUR }, ...over });
  const { status: _s, publishMark, publishedAt, ...frozen } = t;
  return { [`lab:${A}`]: { theses: [t], notes: {} }, [REGISTRY_KEY(A)]: { v: 1, calls: { c1: { frozen, publishedAt, publishMark } }, order: ["c1"] } };
};

test("a published-calls register that doesn't parse is never rebuilt over: the save is refused and it stays as it was", async () => {
  const env = { LAB_STORE: kv(seedCaller()), NEXUS_LOCK: locks() };
  env.LAB_STORE.m.set(REGISTRY_KEY(A), '{"v":1,"calls":{"c1":{"fro');
  const r = await quiet(() => put(env, { theses: [call("c1"), priv("p1")] }));
  assert.equal(env.LAB_STORE.m.get(REGISTRY_KEY(A)), '{"v":1,"calls":{"c1":{"fro');
  assert.equal(r.status, 503);
});

test("a result written while the owner's save is on its way isn't lost", async () => {
  const env = { LAB_STORE: kv(seedCaller()), NEXUS_LOCK: locks() };
  let once = false;
  // The checker's stamp lands right after the save has read the record.
  env.LAB_STORE.onGet = async (k) => { if (k === REGISTRY_KEY(A) && !once) { once = true; const d = env.LAB_STORE.read(`lab:${A}`); Object.assign(d.theses[0], { gradedOutcome: "WIN", gradedR: 2, gradeV: 3, gradedAt: 5, status: "HIT_TP" }); env.LAB_STORE.m.set(`lab:${A}`, JSON.stringify(d)); } };
  assert.equal((await put(env, { theses: [call("c1"), priv("p1")] })).status, 200);
  const c1 = env.LAB_STORE.read(`lab:${A}`).theses.find((t) => t.id === "c1");
  assert.deepEqual([c1.gradedOutcome, c1.gradedR], ["WIN", 2]);
});

test("a save that fails tells nobody: no autocopy stamp and no 'someone copied your call'", async () => {
  const env = { LAB_STORE: kv({ [`lab:${B}`]: { theses: [call("orig")] } }), NEXUS_AGENT: kv(), NEXUS_LOCK: locks() };
  env.LAB_STORE.downPut[`lab:${A}`] = 5;
  const r = await quiet(() => put(env, { theses: [call("new1")], copiedFromWallet: B, copiedThesisId: "orig", copiedThesisSymbol: "BTC" }));
  assert.ok(r.status >= 500);
  assert.equal(env.NEXUS_AGENT.m.has(`caller:latest:${A}`), false, "followers' agents must not copy a call that isn't saved");
  assert.equal(env.LAB_STORE.m.has(`notif:${B}`), false);
  assert.equal(env.LAB_STORE.read(`lab:${B}`).theses[0].copyCount, undefined);
});

test("two copies of one call at the same moment count as two", async () => {
  const bob = privateKeyToAccount("0x" + "b2".repeat(32));
  const env = { LAB_STORE: kv({ [`lab:${B}`]: { theses: [call("orig")] } }), NEXUS_LOCK: locks() };
  env.LAB_STORE.onGet = async (k) => { if (k === `lab:${B}`) await new Promise((r) => setTimeout(r, 5)); };
  await Promise.all([alice, bob].map(async (acc) => { const ts = Date.now(), a = acc.address.toLowerCase();
    const sig = await acc.signMessage({ message: labSaveMessage(acc.address, ts) });
    await handleLab(["lab", a], req("PUT", `/lab/${a}`, { theses: [priv(`copy-${a.slice(2, 6)}`)], notes: {}, copiedFromWallet: B, copiedThesisId: "orig", copiedThesisSymbol: "BTC", labAuth: { ts, sig } }), env, { readMark: async () => null }); }));
  assert.equal(env.LAB_STORE.read(`lab:${B}`).theses[0].copyCount, 2);
});

test("marking a copied call can't undo a save that lands in between", async () => {
  const id = "nexus-1", owner = "0x" + "0".repeat(39) + "1";
  const env = { HOUSE_CALLER_ADDRESS: owner, CALL_DEDUPE_LIVE: "true", NEXUS_LOCK: locks(), LAB_STORE: kv({ [`lab:${owner}`]: { theses: [call(id)] }, [`lab:${A}`]: { theses: [call(id)], notes: {} } }) };
  let n = 0, saving = null;
  // The owner of the copy saves a private call just as the job has read their record for the second time.
  env.LAB_STORE.onGet = async (k) => { if (k === `lab:${A}` && ++n === 2) { saving = put(env, { theses: [call(id), priv("p1")] }); await new Promise((r) => setTimeout(r, 60)); } };
  await resolveDuplicates(env);
  assert.equal((await saving).status, 200);
  const theses = env.LAB_STORE.read(`lab:${A}`).theses;
  assert.ok(theses.some((t) => t.id === "p1"), "the save");
  assert.equal(theses.find((t) => t.id === id).duplicateOf, owner, "and the mark");
});

test("a wallet whose record can't be read isn't told it has no calls", async () => {
  const env = { LAB_STORE: kv(seedCaller()) };
  env.LAB_STORE.down[`lab:${A}`] = 2;
  const r = await answer(() => handleCallStatus(["theses", "status", A], req("GET", `/theses/status/${A}`), env, { fetchImpl: async () => { throw new Error("offline"); }, sleep: async () => {} }));
  assert.equal(r.status, 503);
});

test("crowd history that doesn't parse is left alone, and one coin's bad history doesn't stop the others", async () => {
  const day = Date.now() - HOUR, two = (s) => [call(`a-${s}`, { symbol: s, createdAt: day }), call(`b-${s}`, { symbol: s, createdAt: day })];
  const env = { LAB_STORE: kv({ [`lab:${A}`]: { theses: [...two("BTC").slice(0, 1), ...two("ETH").slice(0, 1)] }, [`lab:${B}`]: { theses: [...two("BTC").slice(1), ...two("ETH").slice(1)] }, "stance:hist:BTC": '[{"t":1,"si' }) };
  const real = globalThis.fetch; globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ s: "no_data" }), text: async () => '{"s":"no_data"}' });
  try { await quiet(() => snapshotStances(env)); } finally { globalThis.fetch = real; }
  assert.equal(env.LAB_STORE.m.get("stance:hist:BTC"), '[{"t":1,"si', "never replaced by one new row");
  assert.equal((env.LAB_STORE.read("stance:hist:ETH") || []).length, 1);
});

test("a caller's list of copiers that can't be read isn't replaced by the one person who just changed theirs", async () => {
  const { applyCopiersDiff } = await import("./copiers.mjs");
  const env = { NEXUS_AGENT: kv({ [`copy:copiers:${B}`]: ["0x1", "0x2", "0x3"] }) };
  env.NEXUS_AGENT.down[`copy:copiers:${B}`] = 2;
  await applyCopiersDiff(env, A, [B], []).catch(() => {});
  assert.deepEqual(env.NEXUS_AGENT.read(`copy:copiers:${B}`), ["0x1", "0x2", "0x3"]);
  await applyCopiersDiff(env, A, [B], []);
  assert.deepEqual(env.NEXUS_AGENT.read(`copy:copiers:${B}`), ["0x1", "0x2", "0x3", A]);
});

// ── The price record results are checked against ──

test("a day of recorded minutes that can't be read is never replaced by a shorter one", async () => {
  const D0 = Math.floor(Date.UTC(2026, 11, 20) / 1000), SYM = "PERP_BTC_USDC", t = Array.from({ length: 600 }, (_, i) => D0 + i * 60), px = t.map(() => 100);
  const store = kv({ [M1_KEY(SYM, dayOf(D0))]: { v: 1, sym: SYM, day: dayOf(D0), from: D0, to: D0 + 600 * 60, t, o: px, h: px, l: px, c: px } });
  store.down[M1_KEY(SYM, dayOf(D0))] = 2;
  const mc = makeMinuteCandles({ LAB_STORE: store }, { nowMs: () => (D0 + 601 * 60) * 1000, fetchJson: async (u) => { const q = new URL(u).searchParams, x = []; for (let s = Number(q.get("from")); s < Number(q.get("to")); s += 60) x.push(s); const p = x.map(() => 101); return { s: "ok", t: x, o: p, h: p, l: p, c: p }; } });
  await quiet(() => mc.ensure(SYM, D0 + 590 * 60));
  await mc.flush();
  assert.equal(store.read(M1_KEY(SYM, dayOf(D0))).t.length, 600, "the settled calls it proves can still be checked");
});

test("an hourly price store that can't be read is left alone", async () => {
  const nowS = Math.floor(Date.UTC(2026, 11, 20) / 1000), t = Array.from({ length: 900 }, (_, i) => nowS - (900 - i) * 3600), px = t.map(() => 100), KEY = "tvhist:v2:PERP_BTC_USDC";
  const store = kv({ [KEY]: { v: 2, from: t[0], to: nowS, fetchedAt: 0, t, h: px, l: px, c: px } });
  store.down[KEY] = 2;
  const gc = makeGradeCandles({ LAB_STORE: store }, { nowMs: () => nowS * 1000, fetchJson: async () => ({ s: "ok", t: [nowS - 3600], h: [1], l: [1], c: [1] }) });
  await quiet(() => gc.ensureAll({ PERP_BTC_USDC: nowS - 5 * 3600 }));
  await gc.flush();
  assert.equal(store.read(KEY).t.length, 900);
});

// ── Long lists ──

test("a list that is longer than the reader can page through says so, instead of quietly dropping the newest", async () => {
  const store = kv(Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`x:${String(i).padStart(5, "0")}`, "1"])));
  assert.equal((await listAllKeys(store, "x:")).length, 2500);
  await assert.rejects(() => listAllKeys(store, "x:", { maxPages: 2 }), /x:/);
});

test("market signals reach every Telegram chat that asked, past the first thousand", async () => {
  const env = { LAB_STORE: kv(), TELEGRAM_TOKEN: "t", NEXUS_AGENT: kv(Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`signals:sub:${1000 + i}`, "1"]))) };
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (url) => { if (String(url).includes("/sendMessage")) { n++; return { ok: true, status: 200, json: async () => ({ ok: true }) }; } return { ok: true, status: 200, headers: new Headers(), text: async () => "{}", json: async () => ({}) }; };
  try { await quiet(() => deliverSignals(env, { bell: async () => ({ list: [{ id: "r1", kind: "READ", ts: 1, title: "t", detail: "d", path: "/proof" }] }) })); } finally { globalThis.fetch = real; }
  assert.equal(n, 1100);
});

// ── Watchlists ──

const secured = async () => ({ walletSig: await alice.signMessage({ message: "nexus-trading-key-v1" }) });
const saveWatch = async (env, body) => answer(async () => handleSmart(["smart", "watchlist"], req("POST", "/smart/watchlist", { ...body, ...(await secured()) }), env, {}));
const STAR = "0x" + "c".repeat(40), move = (ts, over = {}) => ({ addr: STAR, sym: "ETH", side: "SHORT", type: "OPEN", price: 1836.5, szUsd: 42000, ts, ...over });
const watchEnv = (n, over = {}) => { const who = Array.from({ length: n }, (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"));
  return { who, env: { NEXUS_LOCK: locks(), LAB_STORE: kv({ "sm:ord:events": [move(20)], [CURSOR_KEY]: "10", "sm:wl:index": who.slice(-500), ...Object.fromEntries(who.map((w) => [`sm:wl:${w}`, [STAR]])), ...over }) } }; };
const heard = () => { const got = []; const f = async (w, n) => { got.push({ w, n }); }; f.got = got; return f; };
const hist = { readHist: async () => [] };

test("a watchlist save with no list in it is refused, never read as 'clear my list'", async () => {
  const env = { LAB_STORE: kv({ [`sm:wl:${A}`]: [STAR] }) };
  for (const body of [{}, { watch: null }, { watch: "0xabc" }]) {
    const r = await saveWatch(env, body);
    assert.deepEqual(env.LAB_STORE.read(`sm:wl:${A}`), [STAR]);
    assert.equal(r.status, 400);
  }
  assert.equal((await saveWatch(env, { watch: [] })).status, 200, "an empty list is still a real choice");
  assert.deepEqual(env.LAB_STORE.read(`sm:wl:${A}`), []);
});

test("everyone who starred a wallet hears about its move, however many people have a list", async () => {
  const { env, who } = watchEnv(1203), notify = heard();
  await runWalletWatch(env, notify, hist);
  assert.equal(notify.got.length, who.length);
});

test("a watchlist that can't be read: the move waits for the next run instead of being skipped for good", async () => {
  const { env, who } = watchEnv(3), notify = heard();
  env.LAB_STORE.down[`sm:wl:${who[1]}`] = 2;
  await quiet(() => runWalletWatch(env, notify, hist).catch(() => {}));
  await runWalletWatch(env, notify, hist);
  assert.deepEqual(notify.got.map((x) => x.w).sort(), who, "all three, once each");
});

test("a 'where was I' mark that can't be read is not a first run: the moves since aren't skipped", async () => {
  const { env, who } = watchEnv(2), notify = heard();
  env.LAB_STORE.down[CURSOR_KEY] = 2;
  await quiet(() => runWalletWatch(env, notify, hist).catch(() => {}));
  await runWalletWatch(env, notify, hist);
  assert.deepEqual(notify.got.map((x) => x.w).sort(), who);
});

test("a feed of moves that can't be read on the very first run doesn't replay old moves later", async () => {
  const { env } = watchEnv(2), notify = heard();
  env.LAB_STORE.m.delete(CURSOR_KEY);
  env.LAB_STORE.down["sm:ord:events"] = 2;
  for (let i = 0; i < 3; i++) await quiet(() => runWalletWatch(env, notify, hist).catch(() => {}));
  assert.equal(notify.got.length, 0, "a first run only marks where it starts");
});

test("two runs at once send each move once", async () => {
  const { env } = watchEnv(3), notify = heard();
  env.LAB_STORE.onGet = async () => { await new Promise((r) => setTimeout(r, 1)); };
  await Promise.all([1, 2].map(() => runWalletWatch(env, notify, hist)));
  assert.equal(notify.got.length, 3);
});

test("the wallet sweeps read past the first thousand lists, skip one that doesn't answer, and never take a person's own address for a starred wallet", async () => {
  const people = Array.from({ length: 1100 }, (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"));
  const seed = { "sm:wl:index": people.slice(-3), ...Object.fromEntries(people.map((w) => [`sm:wl:${w}`, []])) };
  seed[`sm:wl:${people.at(-1)}`] = [STAR];
  const run = async (sweep) => { const env = { LAB_STORE: kv(seed) }; env.LAB_STORE.down[`sm:wl:${people[0]}`] = 2; return quiet(() => sweep(env)); };
  const hl = await run((env) => sweepHlTapes(env, { hlInfo: async () => [] }));
  assert.equal(hl.watched, 1, "one wallet is starred");
  const seen = [];
  await run((env) => sweepTrackedXray(env, { sleep: async () => {}, warm: async () => { throw new Error("no board"); }, hlSync: async () => ({ synced: false }), readTapeFn: async () => null, aggregate: async (a) => { seen.push(a); return { ok: false }; } }));
  assert.deepEqual([...new Set(seen)], [STAR]);
});

// ── Telegram ──

const tgEnv = () => ({ LAB_STORE: kv(), NEXUS_AGENT: kv(), TELEGRAM_TOKEN: "123:abc" });
function telegram() { const said = [], api = []; return { said, api, fetch: async (url, init) => { const m = String(url).split("/").pop(), b = init?.body ? JSON.parse(init.body) : null; api.push(m); if (m === "sendMessage") said.push(b.text);
  return { ok: true, status: 200, json: async () => (m === "getWebhookInfo" ? { ok: true, result: { url: "https://og.nexustradinglabs.com/tg/webhook" } } : { ok: true, result: true }) }; } }; }
const hook = (env, tg, text, headers) => answer(() => handleTelegram(["tg", "webhook"], req("POST", "/tg/webhook", { message: { chat: { id: 555 }, text } }, headers), env, { fetch: tg.fetch }));
const CODE = "A".repeat(22);

test("a link code that can't be read right now: 'try again', and the same code still works", async () => {
  const env = tgEnv(), tg = telegram();
  env.NEXUS_AGENT.m.set(`tg:linkcode:${CODE}`, JSON.stringify({ wallet: A, at: 1 }));
  env.NEXUS_AGENT.down[`tg:linkcode:${CODE}`] = 2;
  await hook(env, tg, `/start ${CODE}`);
  assert.doesNotMatch(tg.said.at(-1) ?? "", /wasn't found/);
  assert.match(tg.said.at(-1) ?? "", /again/i);
  await hook(env, tg, `/start ${CODE}`);
  assert.equal(env.NEXUS_AGENT.m.get(`tg:chat:${A}`), "555");
});

test("a link whose save fails keeps its code, so tapping again links the chat", async () => {
  const env = tgEnv(), tg = telegram();
  env.NEXUS_AGENT.m.set(`tg:linkcode:${CODE}`, JSON.stringify({ wallet: A, at: 1 }));
  env.NEXUS_AGENT.downPut[`tg:chat:${A}`] = 1;
  await quiet(() => hook(env, tg, `/start ${CODE}`));
  assert.ok(!tg.said.some((s) => /^Linked/.test(s)), "never 'Linked' for a link that wasn't saved");
  await hook(env, tg, `/start ${CODE}`);
  assert.equal(env.NEXUS_AGENT.m.get(`tg:chat:${A}`), "555");
});

test("once Telegram's secret is on, a failed read of our own note doesn't let a forged message in", async () => {
  const env = tgEnv(), tg = telegram();
  await secureTelegramWebhook(env, { fetch: tg.fetch });
  env.NEXUS_AGENT.down["tg:webhook:state"] = 2;
  const forged = await hook(env, tg, "/signals on");
  assert.equal(env.NEXUS_AGENT.m.has("signals:sub:555"), false);
  assert.ok(forged.status >= 400);
  const real = await hook(env, tg, "/signals on", { "X-Telegram-Bot-Api-Secret-Token": await webhookSecret(env) });
  assert.equal(real.status, 200);
});

test("a failed read of that note doesn't switch the secret off", async () => {
  const env = tgEnv(), tg = telegram();
  await secureTelegramWebhook(env, { fetch: tg.fetch });
  const before = env.NEXUS_AGENT.m.get("tg:webhook:state");
  env.NEXUS_AGENT.down["tg:webhook:state"] = 2;
  await quiet(() => secureTelegramWebhook(env, { fetch: async () => { throw new Error("telegram down"); } }).catch(() => {}));
  assert.equal(env.NEXUS_AGENT.m.get("tg:webhook:state"), before);
});

// ── The on-chain watchdog's own notes ──

test("the on-chain watchdog's list of calls still to add survives a failed read", async () => {
  const state = { scannedTo: 1000, chunk: 5000, open: { [TX]: { wallet: W, block: 1, seenAt: Date.now(), tries: 0 } }, done: ["0xold"], alerts: ["kept"], scanFails: 0, lastReadAt: 1, late: [] };
  const env = { LAB_STORE: kv({ [REGWATCH_KEY]: state }) };
  env.LAB_STORE.down[REGWATCH_KEY] = 2;
  await runRegWatch(env, { logsRpc: async (m) => (m === "eth_blockNumber" ? "0x400" : []), index: async () => ({ status: 202, body: {} }), send: async () => false, scanOpts: { sleep: async () => {} } }).catch(() => {});
  const after = env.LAB_STORE.read(REGWATCH_KEY);
  assert.ok(after.open[TX], "the call is still on the list");
  assert.deepEqual(after.done, ["0xold"]);
});
