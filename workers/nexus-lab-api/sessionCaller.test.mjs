// Auth v2 PR 4b-1: the identity-only routes take a 24h trading session beside walletSig
// (sessionCaller.mjs), and KILL never needs the per-request confirmation signature.
// Real signatures (viem); the routes in their own files are called through their handlers, the ones
// still inside index.js are checked in source (as agentAuth.test.mjs does).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { sessionOrV1Caller, hasSession } from "./sessionCaller.mjs";
import { newTradingSession } from "../../app/lib/tradingSession.mjs";
import { SESSIONS_AFTER_KEY } from "./routes-session.mjs";
import { recoverEthAddress } from "./shared.mjs";
import { handleSmart } from "./routes-smart.mjs";
import { handleArena } from "./routes-arena.mjs";
import { v1RetiredRefusal, V1_OFF } from "./v1Retire.mjs";

const T0 = 1_790_000_000_000;
const HOUR = 3600000;
const alice = privateKeyToAccount("0x" + "a1".repeat(32));
const mallory = privateKeyToAccount("0x" + "b2".repeat(32));
const A = alice.address.toLowerCase();
const M = mallory.address.toLowerCase();
const V1 = "nexus-trading-key-v1";
const opts = { recover: recoverEthAddress, now: T0 };

function kv() {
  const m = new Map();
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, async list() { return { keys: [], list_complete: true }; } };
}
const envOn = () => ({ NEXUS_AGENT: kv(), LAB_STORE: kv(), AUTH_V2_KEYS: "true" });
async function session(account, at = T0) {
  const s = newTradingSession({ address: account.address, now: at });
  return { session: s.session, issued: s.issued, expires: s.expires, sig: await account.signMessage({ message: s.message }) };
}

// ── the helper ───────────────────────────────────────────────────────────────────────────────────────
test("a valid session names its wallet", async () => {
  const r = await sessionOrV1Caller(envOn(), { walletAddress: alice.address, session: await session(alice) }, opts);
  assert.deepEqual(r, { ok: true, wallet: A, via: "session" });
  const r2 = await sessionOrV1Caller(envOn(), { wallet: A, session: await session(alice) }, opts);
  assert.equal(r2.wallet, A);
});

test("the old walletSig still works, unchanged", async () => {
  const r = await sessionOrV1Caller(envOn(), { walletSig: await alice.signMessage({ message: V1 }) }, opts);
  assert.deepEqual(r, { ok: true, wallet: A, via: "v1" });
});

test("a session for another wallet, an expired one or an ended one is refused", async () => {
  const env = envOn();
  const stolen = await sessionOrV1Caller(env, { walletAddress: A, session: await session(mallory) }, opts);
  assert.equal(stolen.ok, false); assert.equal(stolen.status, 401); assert.equal(stolen.body.error, "session_required");
  const old = await sessionOrV1Caller(env, { walletAddress: A, session: await session(alice, T0 - 25 * HOUR) }, opts);
  assert.equal(old.status, 401);
  await env.NEXUS_AGENT.put(SESSIONS_AFTER_KEY(A), String(T0));
  const ended = await sessionOrV1Caller(env, { walletAddress: A, session: await session(alice, T0 - HOUR) }, opts);
  assert.equal(ended.status, 401);
});

test("session + walletSig together, a missing wallet, and sessions switched off are refused", async () => {
  const s = await session(alice);
  const both = await sessionOrV1Caller(envOn(), { walletAddress: A, session: s, walletSig: "0x00" }, opts);
  assert.equal(both.body.error, "pick_one_auth");
  const noWallet = await sessionOrV1Caller(envOn(), { session: s }, opts);
  assert.equal(noWallet.body.error, "bad_wallet");
  const off = await sessionOrV1Caller({ ...envOn(), AUTH_V2_KEYS: undefined }, { walletAddress: A, session: s }, opts);
  assert.equal(off.body.error, "v2_keys_off");
});

test("nothing that proves a wallet = the route's own refusal; garbage never throws", async () => {
  const none = await sessionOrV1Caller(envOn(), {}, opts);
  assert.equal(none.status, 401); assert.equal(none.body.error, "walletSig_required");
  const own = await sessionOrV1Caller(envOn(), null, { ...opts, v1Error: { error: "mine" } });
  assert.equal(own.body.error, "mine");
  const junk = await sessionOrV1Caller(envOn(), { walletSig: "0xzz" }, opts);
  assert.equal(junk.ok, false);
});

test("expect: the caller must be the wallet the request names, on both paths", async () => {
  const viaSession = await sessionOrV1Caller(envOn(), { walletAddress: M, session: await session(mallory) }, { ...opts, expect: A });
  assert.equal(viaSession.ok, false);
  const viaV1 = await sessionOrV1Caller(envOn(), { walletSig: await mallory.signMessage({ message: V1 }) }, { ...opts, expect: A });
  assert.equal(viaV1.ok, false);
  const good = await sessionOrV1Caller(envOn(), { walletAddress: A, session: await session(alice) }, { ...opts, expect: alice.address });
  assert.equal(good.ok, true);
});

test("hasSession: only a body carrying a session", () => {
  assert.equal(hasSession({ session: { session: "x" } }), true);
  assert.equal(hasSession({ walletSig: "0x" }), false);
  assert.equal(hasSession(null), false);
});

test("a wallet that turned the old signature off keeps the session path (v1RetiredRefusal lets it by)", async () => {
  const k = kv();
  await k.put(V1_OFF(A), JSON.stringify({ at: T0 }));
  const sessionBody = { walletAddress: A, session: await session(alice) };
  assert.equal(await v1RetiredRefusal({ method: "POST", parts: ["agent", "backtest"], body: sessionBody, kv: k, recover: recoverEthAddress }), null);
  const v1Body = { walletSig: await alice.signMessage({ message: V1 }) };
  const r = await v1RetiredRefusal({ method: "POST", parts: ["agent", "backtest"], body: v1Body, kv: k, recover: recoverEthAddress });
  assert.equal(r.body.error, "v1_retired");
});

// ── the routes in their own files, end to end ───────────────────────────────────────────────────────
const post = (path, body) => new Request(`https://og.nexustradinglabs.com/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("Smart Money watchlist: a session writes the caller's own list; a bad session writes nothing", async (t) => {
  t.mock.method(Date, "now", () => T0);
  const env = envOn();
  const W = "0x" + "c".repeat(40);
  const ok = await handleSmart(["smart", "watchlist"], post("smart/watchlist", { walletAddress: A, session: await session(alice), watch: [W] }), env, {});
  assert.equal(ok.status, 200);
  assert.equal(env.LAB_STORE.m.get(`sm:wl:${A}`), JSON.stringify([W]));
  const bad = await handleSmart(["smart", "watchlist"], post("smart/watchlist", { walletAddress: A, session: await session(mallory), watch: [W] }), envOn(), {});
  assert.equal(bad.status, 401);
  const v1 = await handleSmart(["smart", "watchlist"], post("smart/watchlist", { walletSig: await alice.signMessage({ message: V1 }), watch: [] }), envOn(), {});
  assert.equal(v1.status, 200);
});

test("Arena registration: the session must be the registering wallet's", async (t) => {
  t.mock.method(Date, "now", () => T0);
  const other = await handleArena(["arena", "register"], post("arena/register", { name: "Bot", walletAddress: A, session: await session(mallory) }), envOn());
  assert.equal(other.status, 401);
  const swapped = await handleArena(["arena", "register"], post("arena/register", { name: "Bot", walletAddress: A, session: await session(mallory), wallet: M }), envOn());
  assert.notEqual(swapped.status, 200);
  const none = await handleArena(["arena", "register"], post("arena/register", { name: "Bot", walletAddress: A }), envOn());
  assert.equal(none.status, 401);
  assert.equal((await none.json()).error, "walletSig_required");
  const good = await handleArena(["arena", "register"], post("arena/register", { name: "Bot", walletAddress: A, session: await session(alice) }), envOn());
  assert.notEqual(good.status, 401); // past the owner check (later steps answer for themselves)
});

// ── the routes still inside index.js, in source ─────────────────────────────────────────────────────
const SRC = readFileSync(new URL("./index.js", import.meta.url), "utf8");
function branch(cond) {
  const i = SRC.indexOf(cond);
  assert.ok(i >= 0, `route not found: ${cond}`);
  return SRC.slice(i, i + 2500);
}

test("index.js: the sim, backtest, sweep, validate and creator claim go through sessionOrV1Caller", () => {
  for (const cond of [
    'parts[0] === "agent" && parts[1] === "backtest" && parts[2] === "sweep" && request.method === "POST"',
    'parts[0] === "agent" && parts[1] === "validate" && request.method === "POST"',
    'parts[0] === "agent" && parts[1] === "backtest" && request.method === "POST"',
    'parts[0] === "creator" && parts[1] === "claim" && request.method === "POST"',
  ]) {
    const b = branch(cond);
    assert.match(b, /sessionOrV1Caller\(env, body/, cond);
    assert.doesNotMatch(b.slice(0, b.indexOf("sessionOrV1Caller")), /recoverEthAddress\("nexus-trading-key-v1"/, cond);
  }
  const sim = branch('parts[0] === "wargame" && request.method === "POST"');
  assert.match(sim, /if \(hasSession\(body\)\) \{\s*const who = await sessionOrV1Caller\(env, body/);
});

// ── KILL never needs the confirmation signature (borst 2026-12-20) ──────────────────────────────────
test("KILL: owner proof only, never the per-request challenge", () => {
  const i = SRC.indexOf('request.method === "POST" && parts[2] === "kill"');
  assert.ok(i >= 0);
  const end = SRC.indexOf("// ── POST /agent/:address/directive", i);
  assert.ok(end > i);
  const kill = SRC.slice(i, end);
  assert.match(kill, /requireOwner\(kbody\)/);
  assert.doesNotMatch(kill, /sessionChallenge|checkChallenge|requireOwnerV2|nonce|v2Sig/);
  const owner = SRC.slice(SRC.indexOf("const requireOwner = async (body) => {"), SRC.indexOf("const sessionChallenge = async"));
  assert.doesNotMatch(owner, /checkChallenge|requireOwnerV2/);
  const killFile = readFileSync(new URL("./routes-kill.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(killFile, /checkChallenge|requireOwnerV2|auth\/challenge/);
});

test("KILL: a valid session alone passes the owner check (no nonce, no v2Sig)", async () => {
  const { agentOwnerRefusal } = await import("./agentAuth.mjs");
  assert.equal(await agentOwnerRefusal(envOn(), A, { session: await session(alice) }, opts), null);
});
