// auth v2 PR 4c: the old signature's block fails closed and can't be walked around; a live agent on the old
// key blocks retiring it even when flat; a Lab wallet retires it without signing the old message again; KILL
// and DEACTIVATE take a session even with sessions switched off. Real signatures, fake Orderly, no network.
// Run: node --test workers/nexus-lab-api/v1Retire4c.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { handleKey } from "./routes-key.mjs";
import { V1_OFF, v1KeyInUse, v1RetiredRefusal, retireV1Key } from "./v1Retire.mjs";
import { revokedTradingRefusal, TRADING_MESSAGE } from "./revokedTrading.mjs";
import { agentOwnerRefusal, isStopRequest } from "./agentAuth.mjs";
import { buildChallenge, orderlyAccountId } from "./logic.mjs";
import { recoverEthAddress } from "./shared.mjs";
import { NexusLock } from "./lock.mjs";
import { newTradingSession } from "../../app/lib/tradingSession.mjs";

const T0 = 1_790_000_000_000;
const alice = privateKeyToAccount("0x" + "a1".repeat(32));
const mallory = privateKeyToAccount("0x" + "b2".repeat(32));
const A = alice.address.toLowerCase();
const ACCT = orderlyAccountId(A, "nexus_trading");
const OLD = "ed25519:OldKeyPublicString1111111111111111";
const ENC = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
let seq = 0;
const rnd = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7 + seq++) & 255);

function kv(init = {}, { failOn = null, failTimes = Infinity } = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  let left = failTimes;
  return {
    m,
    async get(k) { if (failOn && k.startsWith(failOn) && left-- > 0) throw new Error("kv down"); return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); },
  };
}
const v1Sig = (acct = alice) => acct.signMessage({ message: TRADING_MESSAGE });
const gate = (parts, body, k, method = "POST") => v1RetiredRefusal({ method, parts, body, kv: k, recover: recoverEthAddress });

// ── item 4: the block ────────────────────────────────────────────────────────────────────────────────
test("the flag can't be read: the old signature is refused (503), after ONE retry", async () => {
  const walletSig = await v1Sig();
  const r = await gate(["trade"], { walletSig, walletAddress: A }, kv({}, { failOn: "v1off:" }));
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "v1_state_unread");
  assert.ok(!JSON.stringify(r.body).includes(walletSig.slice(2, 20)), "the signature isn't echoed");
  // One hiccup is retried, and the real answer is used both ways.
  assert.equal((await gate(["trade"], { walletSig }, kv({ [V1_OFF(A)]: "{}" }, { failOn: "v1off:", failTimes: 1 }))).status, 401);
  assert.equal(await gate(["trade"], { walletSig }, kv({}, { failOn: "v1off:", failTimes: 1 })), null);
  assert.equal((await gate(["proxy", "bankr-register"], { walletAddress: A }, kv({}, { failOn: "v1off:" }))).status, 503);
});

test("a session never waits on that read", async () => {
  const down = kv({}, { failOn: "v1off:" });
  assert.equal(await gate(["agent", A, "kill"], { session: { session: "x" } }, down), null);
  assert.equal(await gate(["trade"], { walletAddress: A, session: { session: "x" } }, down), null);
});

test("no way around the block: a trailing character, `sig` on /balance and /positions, `wallet`", async () => {
  const s = await v1Sig();
  const k = kv({ [V1_OFF(A)]: "{}" });
  for (const walletSig of [s, s.slice(2), s + "a", s + "zz", "0x" + s.slice(2).toUpperCase()]) {
    assert.equal((await gate(["trade"], { walletSig, walletAddress: alice.address }, k))?.status, 401, walletSig.slice(-4));
  }
  for (const p of ["balance", "positions"]) {
    assert.equal((await gate([p], { sig: s, walletAddress: A }, k))?.status, 401, `${p} sig`);
    assert.equal((await gate([p], { sig: s + "a", wallet: ` ${alice.address} ` }, k))?.status, 401, `${p} sig + wallet`);
  }
});

test("the leaked-wallet list has no such way around either; withdrawals and reads stay open to it", async () => {
  const s = await v1Sig(), revoked = new Set([A]);
  const g = (parts, body) => revokedTradingRefusal({ method: "POST", parts, body, revoked, recover: recoverEthAddress });
  assert.equal(g(["trade"], { walletSig: s + "a", walletAddress: A })?.status, 403);
  assert.equal(g(["balance"], { sig: s + "a", walletAddress: A }), null);
  assert.equal(g(["withdraw", "submit"], { walletSig: s, walletAddress: A }), null);
  assert.equal(g(["trade"], { walletSig: s + "a", walletAddress: mallory.address }), null);
});

test("other wallets and other messages are untouched", async () => {
  const k = kv({ [V1_OFF(A)]: "{}" });
  assert.equal(await gate(["trade"], { walletSig: await v1Sig(mallory), walletAddress: mallory.address }, k), null);
  // The Arena operator join carries `walletSig` over its OWN message beside `wallet`.
  assert.equal(await gate(["arena", "operators", "join"], { wallet: A, walletSig: await alice.signMessage({ message: "join" }) }, k), null);
  // `sig` anywhere else is some other route's own proof.
  assert.equal(await gate(["feed", "holders"], { address: A, sig: await alice.signMessage({ message: "x" }) }, k), null);
});

// ── item 5: is the old key in use? ───────────────────────────────────────────────────────────────────
const V1KEY = { tradingKey: "v1:sealed", enc: "v1" };
test("a live agent on the old key blocks retiring, even with nothing open", async () => {
  const live = (mode, state = { active: true }, key = V1KEY) => v1KeyInUse(kv({ [`agent:key:${A}`]: key, [`agent:state:${A}`]: state, [`agent:config:${A}`]: { mode } }), A);
  assert.equal((await live("AUTONOMOUS")).error, "v1_agent_live");
  assert.equal((await live("ASSISTED")).error, "v1_agent_live");
  assert.equal(await live("PAPER"), null);
  assert.equal(await live("AUTONOMOUS", { active: false }), null);
  assert.equal(await live("AUTONOMOUS", { active: true }, { v: 2, ref: "v2key" }), null, "a pointer trades on the new key");
});

test("any unread or corrupt record = not free", async () => {
  for (const p of ["agent:key:", "agent:state:", "agent:config:", "twap:key:", "twap:"]) {
    assert.equal((await v1KeyInUse(kv({}, { failOn: p }), A))?.error, "v1_use_unread", p);
  }
  assert.equal((await v1KeyInUse(kv({ [`agent:state:${A}`]: "{broken" }), A)).error, "v1_use_unread");
});

test("the Bankr retire obeys it too: nothing signed, removed or flagged", async () => {
  const k = kv({ [`agent:key:${A}`]: V1KEY, [`agent:state:${A}`]: { active: true }, [`agent:config:${A}`]: { mode: "AUTONOMOUS" } });
  const never = async () => { throw new Error("must not be called"); };
  const r = await retireV1Key({ kv: k, wallet: A, bankrApiKey: "bk", bankrBase: "https://x", recover: recoverEthAddress, now: T0, fetchImpl: never, lookup: never, remove: never });
  assert.equal(r.status, "skipped_in_use");
  assert.equal(k.m.has(V1_OFF(A)), false);
});

// ── item 6: Lab retirement ───────────────────────────────────────────────────────────────────────────
function orderly({ refuse = false, lookupDown = false } = {}) {
  const keys = new Set(), calls = [];
  return {
    keys, calls,
    fetchImpl: async (url, init = {}) => {
      const u = new URL(url); calls.push(u.pathname);
      assert.equal(u.host, "api-evm.orderly.org", "no Bankr call: nothing signs the old message");
      const ok = (data) => new Response(JSON.stringify({ success: true, data })), no = () => new Response(JSON.stringify({ success: false, code: -1 }));
      if (u.pathname === "/v1/orderly_key") { keys.add(JSON.parse(init.body).orderlyKey); return ok({}); }
      if (u.pathname === "/v1/get_orderly_key") { if (lookupDown) throw new Error("down"); return keys.has(u.searchParams.get("orderly_key")) ? ok({ key_status: "ACTIVE" }) : no(); }
      if (u.pathname === "/v1/client/remove_orderly_key") { if (refuse) return no(); keys.delete(JSON.parse(init.body).orderly_key); return ok({}); }
      throw new Error("unexpected " + url);
    },
  };
}
function lockNs() {
  const objs = new Map();
  return { idFromName: (n) => n, get(id) {
    if (!objs.has(id)) {
      const st = new Map();
      const o = new NexusLock({ storage: { get: async (k) => st.get(k), put: async (k, v) => { st.set(k, v); }, delete: async (k) => { st.delete(k); } } });
      objs.set(id, { fetch: (u) => o.fetch(new Request(u)) });
    }
    return objs.get(id);
  } };
}
const envOf = (agent = kv(), lab = kv(), extra = {}) => ({ NEXUS_AGENT: agent, LAB_STORE: lab, AGENT_ENC_KEY: ENC, AUTH_V2_KEYS: "true", NEXUS_LOCK: lockNs(), ...extra });
const call = async (env, o, method, path, body) => {
  const r = await handleKey(path.split("/").filter(Boolean), new Request("https://og.test" + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { now: () => T0, fetchImpl: o.fetchImpl, randomBytes: rnd });
  return { status: r.status, body: await r.json() };
};
async function session(acct = alice) {
  const s = newTradingSession({ address: acct.address, now: T0, randomBytes: rnd });
  return { session: s.session, issued: s.issued, expires: s.expires, sig: await acct.signMessage({ message: s.message }) };
}
async function challenge(env, action, acct = alice) {
  const nonce = `n${seq++}`, rec = { action, wallet: A, nonce, amount: null, expires: T0 + 120000 };
  await env.NEXUS_AGENT.put(`auth:nonce:${nonce}`, JSON.stringify(rec));
  return { nonce, v2Sig: await acct.signMessage({ message: buildChallenge(rec) }) };
}
const retire = async (env, o) => call(env, o, "POST", "/v2/key/retire-old", { wallet: A, session: await session(), ...(await challenge(env, "key.retire-old")) });
async function register(env, o) {
  const sess = await session();
  const b = (await call(env, o, "POST", "/v2/key/begin", { wallet: A, session: sess })).body;
  const { EIP712Domain, ...types } = b.typedData.types;
  const eip712Sig = await alice.signTypedData({ domain: b.typedData.domain, types, primaryType: b.typedData.primaryType, message: b.typedData.message });
  return call(env, o, "POST", "/v2/key/complete", { wallet: A, session: sess, pendingId: b.pendingId, eip712Sig, ...(await challenge(env, "key.register")) });
}
const off = (env) => env.NEXUS_AGENT.m.has(V1_OFF(A));

test("registering a trading key switches the old signature off when no old key is on record", async () => {
  const env = envOf(), o = orderly();
  const r = await register(env, o);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.oldSignature, { status: "no_old_key", off: true });
  assert.equal(off(env), true);
  assert.equal((await gate(["trade"], { walletSig: await v1Sig() }, env.NEXUS_AGENT)).status, 401);
  assert.deepEqual((await call(env, o, "GET", `/v2/key/${A}`)).body.oldSignature, { off: true, keyOnRecord: false });
});

test("a wallet with an old key on record is left alone by registration, then retired by its own tap", async () => {
  const env = envOf(kv(), kv({ [`user:${A}`]: { accountId: ACCT, orderlyKey: OLD } })), o = orderly();
  o.keys.add(OLD);
  const r = await register(env, o);
  assert.deepEqual(r.body.oldSignature, { status: "has_old_key", off: false });
  assert.equal(off(env), false);
  assert.equal(o.keys.has(OLD), true, "Bankr chat trading still works");
  assert.deepEqual((await call(env, o, "GET", `/v2/key/${A}`)).body.oldSignature, { off: false, keyOnRecord: true });
  const t = await retire(env, o);
  assert.deepEqual([t.status, t.body], [200, { ok: true, status: "removed" }]);
  assert.equal(o.keys.has(OLD), false);
  assert.equal(off(env), true);
  assert.equal(o.keys.has(r.body.orderlyKey), true, "the trading key stays");
  assert.deepEqual((await retire(env, o)).body, { ok: true, status: "already_off" });
});

test("registration still succeeds when the old record can't be read, and nothing is flagged", async () => {
  const env = envOf(kv(), kv({}, { failOn: "user:" })), o = orderly();
  const r = await register(env, o);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.oldSignature, { status: "unread", off: false });
  assert.equal(off(env), false);
  assert.deepEqual((await call(env, o, "GET", `/v2/key/${A}`)).body.oldSignature, { off: false, keyOnRecord: null });
});

test("retire needs the wallet's session AND its own confirmation", async () => {
  const env = envOf(), o = orderly();
  const go = (b) => call(env, o, "POST", "/v2/key/retire-old", { wallet: A, ...b });
  assert.equal((await go({ walletSig: await v1Sig() })).body.error, "session_required", "the old signature can't retire itself");
  assert.equal((await go({ session: await session(mallory), ...(await challenge(env, "key.retire-old")) })).status, 401);
  assert.equal((await go({ session: await session() })).body.error, "challenge_required");
  assert.equal((await go({ session: await session(), ...(await challenge(env, "key.remove")) })).body.error, "challenge_failed");
  assert.equal((await go({ session: await session(), ...(await challenge(env, "key.retire-old", mallory)) })).status, 401);
  assert.equal(off(env), false);
  const once = await challenge(env, "key.retire-old"), session1 = await session();
  assert.equal((await go({ session: session1, ...once })).status, 200);
  assert.equal((await go({ session: session1, ...once })).status, 401, "one use");
});

test("every failure leaves the old signature on, and says why", async () => {
  const user = () => kv({ [`user:${A}`]: { accountId: ACCT, orderlyKey: OLD } });
  const cases = [
    ["key_required", 409, envOf(kv(), user()), orderly(), false],
    ["still_active", 502, envOf(kv(), user()), orderly({ refuse: true }), true],
    ["lookup_failed", 502, envOf(kv(), user()), orderly({ lookupDown: true }), true],
    ["unread", 503, envOf(kv(), kv({}, { failOn: "user:" })), orderly(), false],
    ["unread", 503, envOf(kv({}, { failOn: "v1off:" }), user()), orderly(), false],
    ["v1_agent_live", 409, envOf(kv({ [`agent:key:${A}`]: V1KEY, [`agent:state:${A}`]: { active: true }, [`agent:config:${A}`]: { mode: "AUTONOMOUS" } }), kv()), orderly(), false],
    ["v1_use_unread", 409, envOf(kv({}, { failOn: "agent:config:" }), kv()), orderly(), false],
  ];
  for (const [err, status, env, o, withKey] of cases) {
    o.keys.add(OLD);
    if (withKey) await register(env, o);
    const r = await retire(env, o);
    assert.deepEqual([r.status, r.body.error], [status, err], JSON.stringify(r.body));
    assert.ok(r.body.hint, err);
    assert.equal(off(env), false, err);
    // Orderly may have dropped it and only the confirmation failed: a retry then reads "not registered" and flags.
    if (err !== "lookup_failed") assert.equal(o.keys.has(OLD), true, err);
  }
});

test("an old key Orderly already dropped needs no trading key to retire", async () => {
  const env = envOf(kv(), kv({ [`user:${A}`]: { accountId: ACCT, orderlyKey: OLD } }));
  assert.deepEqual((await retire(env, orderly())).body, { ok: true, status: "not_registered" });
  assert.equal(off(env), true);
});

// ── KILL / DEACTIVATE with sessions switched off ─────────────────────────────────────────────────────
test("sessions off: KILL, DEACTIVATE and TWAP cancel still take a VALID session; nothing else does", async () => {
  const env = envOf(kv(), kv(), { AUTH_V2_KEYS: "false" });
  const ask = async (method, parts, s) => agentOwnerRefusal(env, A, { session: s }, { recover: recoverEthAddress, now: T0, stop: isStopRequest(method, parts) });
  const good = await session();
  assert.equal(await ask("POST", ["agent", A, "kill"], good), null);
  assert.equal(await ask("DELETE", ["agent", A], good), null);
  assert.equal(await ask("POST", ["twap", A, "cancel"], good), null);
  for (const [m, p] of [["PUT", ["agent", A]], ["PUT", ["agent", A, "config"]], ["DELETE", ["agent", A, "strategies", "1"]], ["POST", ["agent", A, "bankr", "mode"]], ["POST", ["twap", A, "kill"]], ["POST", ["twap", A, "start"]], ["GET", ["twap", A, "cancel"]], ["POST", ["twap", A, "cancel", "x"]]]) {
    assert.equal((await ask(m, p, good))?.body.error, "v2_keys_off", `${m} ${p.join("/")}`);
  }
  assert.equal((await ask("POST", ["agent", A, "kill"], await session(mallory))).status, 401, "another wallet's session");
  assert.equal((await ask("POST", ["twap", A, "cancel"], await session(mallory))).status, 401);
  assert.equal((await ask("POST", ["agent", A, "kill"], { ...good, expires: T0 - 1 })).status, 401, "a tampered session");
});

test("both owner checks in index.js ask isStopRequest (the agent block and the TWAP block)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const calls = src.match(/await agentOwnerRefusal\([^\n]*/g) || [];
  assert.equal(calls.length, 2);
  for (const c of calls) assert.match(c, /stop: isStopRequest\(request\.method, parts\)/);
  const at = src.indexOf('parts[2] === "cancel"', src.indexOf('if (parts[0] === "twap" && parts[1])'));
  assert.match(src.slice(at, at + 400), /const denied = await twapRefusal\(body\); if \(denied\) return denied; \}\s+await TWAP_KV\.put\(`twap:cancel:/, "the owner is checked before the flag is written");
});
