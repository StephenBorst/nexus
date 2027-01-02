// Run: node --test workers/nexus-lab-api/callFields.test.mjs
// What a stored call may hold (callFields.mjs), end to end: a save can't store a key or a stray field, and /feed, GET /lab/:address and the
// call route can't show one even when an old stored row has it. Made-up keys only. No network: the KV is an in-memory map.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { privateKeyToAccount } from "viem/accounts";
import { handleLab, handleProfile } from "./routes-lab.mjs";
import { handleFeed, FEED_FIRST_KEY } from "./routes-feed.mjs";
import { FEED_CHANGED_KEY, FEED_FULL_KEY } from "./feedCache.mjs";
import { CALL_FIELDS, cleanCall, cleanNotes, cleanLabRecord } from "./callFields.mjs";
import { prepareSeal } from "./labWrite.mjs";
import { SERVER_FIELDS, sealTheses } from "./callLock.mjs";
import { GRADE_V } from "./grading.mjs";
import { houseCallFromSignal, catalystToThesis, catalystHouseCall } from "./logic.mjs";
import { thesisFromRegistration } from "./thesisRegister.mjs";
import { labSaveMessage } from "../../app/lib/labAuth.mjs";
import { sealedCall } from "../../app/lib/sealedFire.mjs";
import { readHouseCall } from "../../app/lib/readHouseCall.mjs";
import { ticketCall } from "../../app/lib/bracketTicket.mjs";
import { importedCall } from "../../app/lib/xCallImport.mjs";

// The one thing node can't load is the card renderer's wasm, which nothing here draws with (as in liveStart.test.mjs).
registerHooks({ resolve: (s, c, next) => (s.endsWith(".wasm") ? { url: "stub:wasm", shortCircuit: true } : next(s, c)), load: (u, c, next) => (u === "stub:wasm" ? { format: "module", source: "export default {}", shortCircuit: true } : next(u, c)) });
const { default: worker } = await import("./index.js");
globalThis.fetch = async (u) => { throw new Error(`outside request ${u}`); };

const LEAK = "MADE-UP-KEY-VALUE";
const T0 = 1_790_000_000_000, now = () => T0 + 60_000;
const alice = privateKeyToAccount("0x" + "a1".repeat(32)), A = alice.address.toLowerCase();
const auth = async () => ({ ts: T0, sig: await alice.signMessage({ message: labSaveMessage(alice.address, T0) }) });
const SECRETS = { bankrApiKey: LEAK, apiKey: LEAK, secret: LEAK, token: LEAK, privateKey: LEAK, BANKR_API_KEY: LEAK, mnemonic: LEAK, labAuth: { sig: LEAK }, anythingElse: LEAK };
const call = (o = {}) => ({ id: "c1", symbol: "BTC", direction: "LONG", entryPrice: 100, stopLoss: 95, takeProfit1: 110, takeProfit2: 0, notes: "my reason", status: "ACTIVE", actualPnl: null, isPublic: true, createdAt: T0, ...o });
// As an old row really is stored: settled, with a key on the call and inside everything nested.
const dirty = (o = {}) => call({ ...SECRETS, gradedOutcome: "WIN", gradedR: 2, gradedAt: T0, gradeV: GRADE_V, planFlags: ["LATE_ENTRY", { bankrApiKey: LEAK }],
  publishMark: { px: 100, at: T0, bankrApiKey: LEAK }, publishLens: { at: T0, smartSide: "LONG", stretched: false, regime: { trend: "UP", secret: LEAK }, token: LEAK },
  baseRateAtEntry: { samples: 8, apiKey: LEAK }, updates: [{ at: T0, kind: "NOTE", note: "still in", bankrApiKey: LEAK }], chartUrls: ["https://x.test/a.png", { secret: LEAK }],
  catalyst: { bankrApiKey: LEAK }, ...o });

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m,
    async get(k, type) { const v = m.has(k) ? m.get(k) : null; return v != null && type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); }, async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; } };
}
const envWith = (lab = {}, agent = {}) => ({ LAB_STORE: kv(lab), NEXUS_AGENT: kv(agent) });
const req = (method, path, body) => new Request(`https://og.nexustradinglabs.com${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const parts = (path) => path.split("?")[0].split("/").filter(Boolean);
const lab = (env, method, path, body) => handleLab(parts(path), req(method, path, body), env, { now, readMark: async () => null });
const all = (env) => JSON.stringify([...env.LAB_STORE.m, ...env.NEXUS_AGENT.m]);
const clean = (text, where) => { assert.ok(!text.includes(LEAK), `${where}: a made-up key got through`); for (const k of Object.keys(SECRETS)) assert.ok(!text.includes(`"${k}"`), `${where}: field ${k}`); };

test("PUT /lab: a key or an unknown field is never stored, on the call, inside it, beside it or in the journal", async () => {
  const env = envWith();
  const body = { theses: [dirty({ gradedOutcome: undefined }), dirty({ id: "p1", isPublic: false }), call({ id: "h1", isPublic: false, holdersOnly: true, ...SECRETS })],
    notes: { "2026-9-27": "a journal line", bankrApiKey: LEAK, "2026-9-28": { bankrApiKey: LEAK } }, ...SECRETS, labAuth: await auth() };
  const res = await lab(env, "PUT", `/lab/${A}`, body);
  assert.equal(res.status, 200);
  const reply = await res.text();
  clean(reply, "the answer");
  clean(all(env), "every stored key (record, frozen copy, index, notes)");
  const rec = JSON.parse(env.LAB_STORE.m.get(`lab:${A}`)), reg = JSON.parse(env.LAB_STORE.m.get(`callreg:${A}`));
  assert.deepEqual(Object.keys(rec).sort(), ["notes", "theses"]);
  assert.deepEqual(rec.notes, { "2026-9-27": "a journal line" });
  assert.deepEqual(rec.theses.map((t) => t.id), ["c1", "p1", "h1"], "the calls themselves are saved");
  const t = rec.theses[0];
  assert.deepEqual([t.entryPrice, t.stopLoss, t.takeProfit1, t.notes, t.isPublic], [100, 95, 110, "my reason", true]);
  assert.deepEqual(rec.theses[1].baseRateAtEntry, { samples: 8 }, "a nested field keeps what it may hold");
  assert.deepEqual(rec.theses[1].chartUrls, ["https://x.test/a.png"]);
  assert.deepEqual(rec.theses[1].updates, [{ at: T0, kind: "NOTE", note: "still in" }]);
  assert.ok(reg.calls.c1.frozen.entryPrice === 100);
});

test("an old record with a key in both copies: the next save writes a clean record and keeps every call and result", async () => {
  const frozen = { ...dirty() }; for (const k of ["gradedOutcome", "gradedR", "gradedAt", "gradeV", "planFlags", "publishMark", "publishLens", "updates", "status", "isPublic"]) delete frozen[k];
  const env = envWith({ [`lab:${A}`]: { theses: [dirty()], notes: {}, bankrApiKey: LEAK }, [`callreg:${A}`]: { v: 1, calls: { c1: { frozen, publishedAt: T0 } }, order: ["c1"] } });
  const res = await lab(env, "PUT", `/lab/${A}`, { theses: [call({ id: "n1", isPublic: false })], notes: {}, labAuth: await auth() });
  assert.equal(res.status, 200);
  clean(await res.text(), "the answer");
  clean(env.LAB_STORE.m.get(`lab:${A}`), "the record");
  const c1 = JSON.parse(env.LAB_STORE.m.get(`lab:${A}`)).theses.find((t) => t.id === "c1");
  assert.deepEqual([c1.entryPrice, c1.gradedOutcome, c1.gradedR, c1.status, c1.updates.length], [100, "WIN", 2, "HIT_TP", 1]);
});

test("a first registry built from an old record, by a save or by a delete, doesn't copy the key into it", async () => {
  for (const act of ["PUT", "DELETE"]) {
    const env = envWith({ [`lab:${A}`]: { theses: [dirty(), dirty({ id: "p1", isPublic: false })], notes: {} } });
    const res = act === "PUT" ? await lab(env, "PUT", `/lab/${A}`, { theses: [], notes: {}, labAuth: await auth() }) : await lab(env, "DELETE", `/lab/${A}/thesis/p1`, { labAuth: await auth() });
    assert.equal(res.status, 200, act);
    assert.ok(JSON.parse(env.LAB_STORE.m.get(`callreg:${A}`)).calls.c1, act);
    clean(all(env), act);
  }
});

test("our own callers go through the same list (add: true), and so does what the record already held", async () => {
  const env = envWith({ [`lab:${A}`]: { theses: [dirty({ id: "old" })], notes: {}, bankrApiKey: LEAK } });
  const prep = await prepareSeal(env, A, [dirty({ id: "old" })], [call({ ...SECRETS })], now(), { add: true });
  await prep.commit({ theses: [], ...SECRETS });
  clean(all(env), "stored");
  assert.deepEqual(JSON.parse(env.LAB_STORE.m.get(`lab:${A}`)).theses.map((t) => t.id).sort(), ["c1", "old"]);
});

const legacy = () => envWith(
  { [`lab:${A}`]: { theses: [dirty(), dirty({ id: "priv", isPublic: false })], notes: { bankrApiKey: LEAK }, bankrApiKey: LEAK }, [`profile:${A}`]: { pfp: null, displayName: "Alice", bankrApiKey: LEAK },
    "resolved:feed": [{ kind: "RESOLUTION", wallet: A, thesisId: "c1", symbol: "BTC", direction: "LONG", outcome: "WIN", r: 2, message: "BTC LONG hit target", createdAt: T0, ...SECRETS }] },
  { [`agent:feed:${A}`]: [{ id: "agent_1", symbol: "PERP_BTC_USDC", direction: "LONG", entryPrice: 1, strategy: "DAY", exitPrice: 2, closedAt: T0, isPublic: true, createdAt: T0, ...SECRETS }] });

test("/feed (whole and first page) never shows a stored key, and still shows the calls", async () => {
  const env = legacy();
  // a first page kept from before this rule is not served
  env.LAB_STORE.m.set("feed:first:v1", JSON.stringify({ v: 1, builtAt: now(), feed: [dirty()], records: {}, total: 1 }));
  for (const path of ["/feed", "/feed?page=first"]) {
    const res = await handleFeed(["feed"], req("GET", path), env, { now });
    assert.equal(res.status, 200);
    const text = await res.text();
    clean(text, path);
    const c1 = JSON.parse(text).feed.find((t) => t.id === "c1");
    assert.deepEqual([c1.wallet, c1.displayName, c1.entryPrice, c1.gradedOutcome, c1.notes], [A, "Alice", 100, "WIN", "my reason"], path);
    assert.deepEqual(c1.publishLens, { at: T0, smartSide: "LONG", stretched: false, regime: { trend: "UP" } });
    const bot = JSON.parse(text).feed.find((t) => t.agent);
    assert.deepEqual([bot.strategy, bot.exitPrice, bot.closedAt], ["DAY", 2, T0]);
  }
  const rows = (await (await handleFeed(["feed"], req("GET", "/feed"), env, { now })).json()).feed;
  assert.equal(rows.find((t) => t.resolution).message, "BTC LONG hit target");
  assert.notEqual(FEED_FIRST_KEY, "feed:first:v1");
  clean(env.LAB_STORE.m.get(FEED_FIRST_KEY), "the stored first page");
});

test("the whole feed's stored copy (feedCache.mjs) holds no stored key, and neither does what a visitor gets from it", async () => {
  const env = legacy(), ask = async () => (await handleFeed(["feed"], req("GET", "/feed"), env, { now })).text();
  const built = await ask(), copy = env.LAB_STORE.m.get(FEED_FULL_KEY);
  assert.equal(JSON.parse(copy).feed.length, 3, "the copy was stored: a call, a bot's trade, a result");
  clean(copy, "the stored whole feed");
  env.LAB_STORE.m.delete(`lab:${A}`); // so the next answer can only be the copy
  const served = await ask();
  assert.equal(served, built);
  clean(served, "the whole feed, from its copy");
});

test("a save that only drops a stray field is stored clean and is no public change; a new call is one", async () => {
  const env = legacy();
  const save = async (incoming) => { const stored = JSON.parse(env.LAB_STORE.m.get(`lab:${A}`)).theses; const p = await prepareSeal(env, A, stored, incoming, now(), { add: true }); await p.commit({ theses: [], notes: {} }); };
  await save([]); // the wallet's first registry: its publish stamps are a public change of their own
  const rec = JSON.parse(env.LAB_STORE.m.get(`lab:${A}`));
  env.LAB_STORE.m.set(`lab:${A}`, JSON.stringify({ ...rec, theses: rec.theses.map((t) => ({ ...t, ...SECRETS })) })); env.LAB_STORE.m.delete(FEED_CHANGED_KEY);
  await save([]);
  clean(env.LAB_STORE.m.get(`lab:${A}`), "the stored record");
  assert.ok(!env.LAB_STORE.m.has(FEED_CHANGED_KEY), "the feed never showed those fields");
  await save([call({ id: "c2" })]);
  assert.ok(env.LAB_STORE.m.has(FEED_CHANGED_KEY));
});

test("GET /lab/:address never shows a stored key; nor does the owner's own read, or the profile", async () => {
  const env = legacy();
  const pub = await (await lab(env, "GET", `/lab/${A}`)).text();
  clean(pub, "public view");
  assert.deepEqual(JSON.parse(pub).theses.map((t) => t.id), ["c1"]);
  const own = await (await lab(env, "POST", `/lab/${A}/read`, { labAuth: await auth() })).text();
  clean(own, "owner read");
  assert.deepEqual(JSON.parse(own).theses.map((t) => t.id), ["c1", "priv"]);
  const prof = await (await handleProfile(["profile", A], req("GET", `/profile/${A}`), env, { now })).text();
  assert.deepEqual(JSON.parse(prof), { pfp: null, displayName: "Alice" });
});

test("GET /thesis/:wallet/:id never shows a stored key (through the worker itself)", async () => {
  const env = legacy();
  const res = await worker.fetch(req("GET", `/thesis/${A}/c1`), env, { waitUntil() {}, passThroughOnException() {} });
  assert.equal(res.status, 200);
  const text = await res.text();
  clean(text, "the call");
  const { thesis } = JSON.parse(text);
  assert.deepEqual([thesis.id, thesis.wallet, thesis.displayName, thesis.gradedOutcome, thesis.gradedR], ["c1", A, "Alice", "WIN", 2]);
  assert.equal((await worker.fetch(req("GET", `/thesis/${A}/priv`), env, { waitUntil() {}, passThroughOnException() {} })).status, 404);
});

test("the list keeps every field our own code writes", () => {
  for (const k of SERVER_FIELDS) assert.ok(Object.hasOwn(CALL_FIELDS, k), `server field ${k}`);
  const P = { side: "LONG", markPx: 100, atrFrac: 0.01, now: T0 };
  const impact = { market: "PERP_BTC_USDC", coin: "BTC", direction: "LONG", rationale: "why" };
  const built = {
    house: houseCallFromSignal({ coin: "BTC", direction: "LONG", markPrice: 100, fundingAnnualPct: 20 }, T0),
    catalyst: catalystHouseCall(impact, { thesis: catalystToThesis(impact, { markPrice: 100, atrFrac: 0.01, verdict: "FADE", createdAt: T0, question: "q", category: "RATES" }), now: T0 }),
    sealed: sealedCall({ read: { name: "house-1", label: "House signal", fingerprint: "ab".repeat(32) }, coin: "BTC", fireAt: T0, ...P }),
    read: readHouseCall({ axis: "some_read", coin: "BTC", eventT: T0, reads: { some_read: "A read" }, ...P }),
    ticket: ticketCall({ symbol: "PERP_BTC_USDC", side: "LONG", entry: 100, stop: 95, target: 107.5, qty: 1, leverage: 2, now: T0 }).call,
    fromX: importedCall({ coin: "BTC", side: "LONG", entry: 100, stop: 95, target: 110 }, { url: "https://x.com/a/status/1600000000000000000" }, T0),
    onChain: thesisFromRegistration({ call: { ...call(), notes: "n #TIMESTOP_24H #FILL_12H" }, onChainId: "7" }, { txHash: "0x" + "1".repeat(64), blockTimeMs: T0 }),
  };
  for (const [name, t] of Object.entries(built)) { assert.ok(t, name); assert.deepEqual(cleanCall(t), JSON.parse(JSON.stringify(t)), name); }
});

test("the list keeps every field the app's own types name (ThesisTrade, FeedThesis)", () => {
  const readOnly = new Set(["wallet", "agent", "sourceVerified"]); // put on the row by /feed, never stored
  for (const [file, from] of [["app/pages/lab/types.ts", "export interface ThesisTrade {"], ["app/pages/feed/index.tsx", "type FeedThesis = {"]]) {
    const src = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"), at = src.indexOf(from);
    assert.ok(at > 0, file);
    const block = src.slice(at + from.length, src.indexOf("\n}", at)).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{[^{}]*\}/g, "x");
    const names = [...block.matchAll(/(?:^|;)\s*(\w+)\??:/gm)].map((m) => m[1]);
    assert.ok(names.length > 30, `${file}: ${names.length} fields read`);
    for (const k of names) assert.ok(Object.hasOwn(CALL_FIELDS, k) || readOnly.has(k), `${file}: ${k} would be silently dropped`);
  }
});

test("odd shapes: never throw, never let an object through a plain field", () => {
  assert.deepEqual(cleanCall({ id: "a", notes: { x: 1 }, symbol: ["BTC"], entryPrice: 1 }), { id: "a", entryPrice: 1 });
  assert.deepEqual(cleanCall(JSON.parse('{"id":"a","__proto__":{"x":1},"constructor":"c","toString":"t"}')), { id: "a" });
  for (const v of [null, undefined, 3, "x"]) assert.equal(cleanCall(v), v);
  assert.deepEqual(cleanCall({ updates: [null, 3, { kind: "NOTE" }], publishMark: null, publishLens: 4 }), { updates: [{ kind: "NOTE" }], publishMark: null });
  for (const v of [null, [], "x", undefined]) assert.deepEqual(cleanNotes(v), {});
  assert.deepEqual(cleanLabRecord(null), { theses: [], notes: {} });
  const c = cleanCall(call()); // cleaning twice changes nothing, so a saved call never drifts
  assert.deepEqual(cleanCall(c), c);
  const sealed = sealTheses({ prev: [], incoming: [c], registry: null, now: T0 }).theses[0];
  assert.deepEqual(cleanCall(sealed), sealed, "a published call comes through whole");
});
