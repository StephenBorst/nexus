// Run: node --test workers/nexus-lab-api/labStats.test.mjs
// POST /lab/:address/stats end to end through handleLab, with REAL wallet signatures (secp256k1 via viem), a real stored
// v2 key (sealed, as the trading routes read it), a fake KV and a fake Orderly (no network).
// The rules under test: the caller proves the wallet BEFORE anything about its key is looked up (no oracle); a wallet with
// no key gets 409, not zeros; the stats are computed here from position_history; a refused Orderly read is a 502, never
// an empty book.
import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import * as ed from "@noble/ed25519";
import bs58 from "bs58";
import { handleLab } from "./routes-lab.mjs";
import { statsResult } from "./labStats.mjs";
import { labStatsMessage, LAB_STATS_MAX_AGE_MS, LAB_STATS_PATH } from "../../app/lib/labStats.mjs";
import { newKeyMaterial, addKeyMessage, keyRecord, V2_KEY } from "./v2Keys.mjs";
import { aesGcmEncrypt } from "./seedVault.mjs";

const T0 = 1_790_000_000_000;
const DAY = 86400000;
const now = () => T0 + 60_000;
const alice = privateKeyToAccount("0x" + "a1".repeat(32));
const mallory = privateKeyToAccount("0x" + "b2".repeat(32));
const A = alice.address.toLowerCase();
const M = mallory.address.toLowerCase();
const ENC = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const log = [];
  return {
    m, log,
    async get(k) { log.push(["get", k]); return m.has(k) ? m.get(k) : null; },
    async put(k, v) { log.push(["put", k]); m.set(k, v); },
    async delete(k) { log.push(["delete", k]); m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; },
  };
}
const envOn = () => ({ LAB_STORE: kv(), NEXUS_AGENT: kv(), AGENT_ENC_KEY: ENC, AUTH_V2_KEYS: "true" });
async function storeKey(env, at = T0, wallet = A) {
  const mat = await newKeyMaterial();
  const rec = keyRecord({ sealed: await aesGcmEncrypt(mat.secret, ENC), accountId: "0xacc", message: addKeyMessage({ orderlyKey: mat.orderlyKey, now: at }), now: at });
  await env.NEXUS_AGENT.put(V2_KEY(wallet), JSON.stringify(rec));
  env.NEXUS_AGENT.log.length = 0;
  return mat;
}
// The owner's stats signature: personal_sign over labStatsMessage.
const statsAuth = async (account, forAddress = account.address, ts = T0) => ({ ts, sig: await account.signMessage({ message: labStatsMessage(forAddress, ts) }) });

function fakeOrderly(answer, { status = 200, raw } = {}) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers || {} });
    return new Response(raw !== undefined ? raw : JSON.stringify(answer), { status });
  };
  return { f, calls };
}
const req = (method, path, body) => new Request(`https://og.test${path}`, {
  method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});
const parts = (path) => path.split("/").filter(Boolean);
const stats = (env, address, body, fetchImpl) => handleLab(parts(`/lab/${address}/stats`), req("POST", `/lab/${address}/stats`, body), env, { now, readMark: async () => null, fetchImpl });

const ROWS = [
  { position_status: "closed", realized_pnl: 10 },
  { position_status: "closed", realized_pnl: "-5" },
  { position_status: "closed", realized_pnl: 3 },
  { position_status: "open", realized_pnl: 999 },
];
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

test("a good signature returns the computed stats, read at Orderly with the stored key", async () => {
  const env = envOn();
  const mat = await storeKey(env);
  const o = fakeOrderly({ success: true, data: { rows: ROWS } });
  const res = await stats(env, A, { statsAuth: await statsAuth(alice) }, o.f);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.finished, 3, "the open row is not a finished trade");
  assert.equal(body.totalPnl, 8);
  assert.ok(Math.abs(body.winRate - (2 / 3) * 100) < 1e-9);
  // exactly one read, same endpoint and limit as the page
  assert.equal(o.calls.length, 1);
  assert.equal(o.calls[0].url, `https://api-evm.orderly.org${LAB_STATS_PATH}`);
  assert.equal(LAB_STATS_PATH, "/v1/position_history?limit=500");
  // signed as the wallet's registered key, and the signature verifies against it
  const h = o.calls[0].headers;
  assert.equal(h["orderly-key"], mat.orderlyKey);
  assert.equal(h["orderly-account-id"], "0xacc");
  const msg = new TextEncoder().encode(`${h["orderly-timestamp"]}GET${LAB_STATS_PATH}`);
  assert.equal(await ed.verifyAsync(unb64url(h["orderly-signature"]), msg, bs58.decode(mat.orderlyKey.slice(8))), true);
  // nothing stored: not the signature, not a stats cache
  assert.deepEqual(env.LAB_STORE.log.filter((e) => e[0] === "put"), []);
  assert.deepEqual(env.NEXUS_AGENT.log.filter((e) => e[0] === "put"), []);
});

test("an array `data` (not { rows }) is read the same way; no trades is 0 finished, not an error", async () => {
  const env = envOn();
  await storeKey(env);
  const arr = await (await stats(env, A, { statsAuth: await statsAuth(alice) }, fakeOrderly({ success: true, data: ROWS }).f)).json();
  assert.deepEqual([arr.finished, arr.totalPnl], [3, 8]);
  const none = await (await stats(env, A, { statsAuth: await statsAuth(alice) }, fakeOrderly({ success: true, data: { rows: [] } }).f)).json();
  assert.deepEqual([none.ok, none.finished, none.winRate, none.totalPnl], [true, 0, 0, 0]);
});

test("a bad signature is refused: missing, malformed, garbage, expired, from the future", async () => {
  const env = envOn();
  await storeKey(env);
  const o = fakeOrderly({ success: true, data: { rows: ROWS } });
  const cases = [
    [{}, "missing"],
    [{ statsAuth: { ts: T0, sig: "not-hex" } }, "malformed"],
    [{ statsAuth: { ts: T0, sig: "0x" + "00".repeat(65) } }, "wrong_signer"],
    [{ statsAuth: { ts: T0, sig: "0x1234" } }, "wrong_signer"],
    [{ statsAuth: await statsAuth(alice, A, T0 - LAB_STATS_MAX_AGE_MS - 120_000) }, "expired"],
    [{ statsAuth: await statsAuth(alice, A, now() + 10 * 60_000) }, "future"],
  ];
  for (const [body, reason] of cases) {
    const res = await stats(env, A, body, o.f);
    assert.equal(res.status, 401, reason);
    const j = await res.json();
    assert.equal(j.error, "sign_to_read_stats");
    assert.equal(j.reason, reason);
  }
  assert.equal(o.calls.length, 0, "Orderly was never asked");
  assert.deepEqual(env.NEXUS_AGENT.log.filter((e) => e[0] === "get"), [], "the key was never even looked up");
});

test("a signature from the wrong wallet is refused: another wallet's own message, or a message naming this wallet signed by someone else", async () => {
  const env = envOn();
  await storeKey(env);
  const o = fakeOrderly({ success: true, data: { rows: ROWS } });
  // mallory signs the message for HER address and posts it to alice's URL
  const own = await stats(env, A, { statsAuth: await statsAuth(mallory) }, o.f);
  assert.equal(own.status, 401);
  assert.equal((await own.json()).reason, "wrong_signer");
  // mallory signs the message naming ALICE: it recovers to mallory, not alice
  const forAlice = await stats(env, A, { statsAuth: await statsAuth(mallory, alice.address) }, o.f);
  assert.equal(forAlice.status, 401);
  assert.equal((await forAlice.json()).reason, "wrong_signer");
  // alice's valid signature posted to mallory's URL doesn't read mallory's stats either
  await storeKey(env, T0, M);
  const toM = await stats(env, M, { statsAuth: await statsAuth(alice) }, o.f);
  assert.equal(toM.status, 401);
  assert.equal(o.calls.length, 0);
});

test("no oracle: without a valid signature a wallet with a key and a wallet without one answer the same (401, never 409)", async () => {
  const withKey = envOn();
  await storeKey(withKey);
  const without = envOn();
  const a = await stats(withKey, A, {}, fakeOrderly({}).f);
  const b = await stats(without, A, {}, fakeOrderly({}).f);
  assert.deepEqual([a.status, b.status], [401, 401]);
  assert.deepEqual(await a.json(), await b.json());
  assert.deepEqual(without.NEXUS_AGENT.log.filter((e) => e[0] === "get"), []);
});

test("a wallet with no v2 key gets 409 key_required (after proving it owns the wallet), and Orderly is never called", async () => {
  const env = envOn();
  const o = fakeOrderly({ success: true, data: { rows: ROWS } });
  const res = await stats(env, A, { statsAuth: await statsAuth(alice) }, o.f);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, "key_required");
  assert.equal(o.calls.length, 0);
});

test("an expired v2 key gets 409 key_expired", async () => {
  const env = envOn();
  await storeKey(env, T0 - 31 * DAY);
  const res = await stats(env, A, { statsAuth: await statsAuth(alice) }, fakeOrderly({}).f);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, "key_expired");
});

test("a refused or unreadable Orderly answer is a 502 naming it, never an empty book", async () => {
  const env = envOn();
  await storeKey(env);
  const auth = { statsAuth: await statsAuth(alice) };
  const refused = await stats(env, A, auth, fakeOrderly({ success: false, code: -1002, message: "invalid key" }).f);
  assert.equal(refused.status, 502);
  const rj = await refused.json();
  assert.deepEqual([rj.ok, rj.error, rj.code], [false, "orderly_error", -1002]);
  assert.equal("finished" in rj, false, "no zero stats to mistake for an empty account");
  const challenge = await stats(env, A, auth, fakeOrderly(null, { raw: "<html>blocked</html>", status: 403 }).f);
  assert.equal(challenge.status, 502);
  assert.equal((await challenge.json()).error, "orderly_error");
  const noRows = statsResult({ success: true, data: {} });
  assert.equal(noRows.status, 502);
});

test("not an EVM address: 400 evm_only; AUTH_V2_KEYS off: 400 v2_keys_off (after the signature)", async () => {
  const env = envOn();
  const sol = await stats(env, "4T2xEqLuNZHmSEyAyeqauj8wFnDhto42z8TrQiq27BFm".toLowerCase(), { statsAuth: await statsAuth(alice) }, fakeOrderly({}).f);
  assert.equal(sol.status, 400);
  assert.equal((await sol.json()).error, "evm_only");
  const off = { ...envOn(), AUTH_V2_KEYS: undefined };
  await storeKey(off);
  const res = await stats(off, A, { statsAuth: await statsAuth(alice) }, fakeOrderly({}).f);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "v2_keys_off");
});

test("the route takes no session and no labAuth: a Lab signature is not a stats signature", async () => {
  const env = envOn();
  await storeKey(env);
  const { labSaveMessage } = await import("../../app/lib/labAuth.mjs");
  const labAuth = { ts: T0, sig: await alice.signMessage({ message: labSaveMessage(alice.address, T0) }) };
  const res = await stats(env, A, { labAuth, statsAuth: labAuth }, fakeOrderly({}).f);
  assert.equal(res.status, 401, "the Lab message doesn't name this read");
  assert.equal((await res.json()).reason, "wrong_signer");
});
