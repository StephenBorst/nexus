// Desks take the Lab signature, never the trading one (borst 2026-11-28). Real signatures, a fake KV.
// Run: node --test workers/nexus-lab-api/routes-desks.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { ed25519 } from "@noble/curves/ed25519.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import bs58 from "bs58";
import { handleDesks, deskActor } from "./routes-desks.mjs";
import { checkLabAuth } from "./shared.mjs";
import { labSaveMessage, labSaveMessageV1 } from "../../app/lib/labAuth.mjs";

const alice = privateKeyToAccount("0x" + "a1".repeat(32));
const bob = privateKeyToAccount("0x" + "b2".repeat(32));
const A = alice.address.toLowerCase(), B = bob.address.toLowerCase();
const NOW = 1_800_000_000_000;

const labAuth = async (acct, text = labSaveMessage, ts = NOW) => ({ ts, sig: await acct.signMessage({ message: text(acct.address.toLowerCase(), ts) }) });

function kv() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
const post = (path, body) => new Request(`https://og.nexustradinglabs.com${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const parts = (path) => path.split("/").filter(Boolean);
const deps = { computeCallerStats: async () => ({}), now: () => NOW };
const call = (env, path, body) => handleDesks(parts(path), post(path, body), env, deps);

test("the trading signature is refused outright, and nothing is written", async () => {
  const env = { LAB_STORE: kv() };
  const walletSig = await alice.signMessage({ message: "nexus-trading-key-v1" });
  const r = await call(env, "/desks", { name: "Alpha", walletAddress: A, walletSig });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, "trading_signature_refused");
  // Even beside a valid Lab signature: a body carrying walletSig never reaches a write.
  const both = await call(env, "/desks", { name: "Alpha", walletAddress: A, walletSig, labAuth: await labAuth(alice) });
  assert.equal(both.status, 400);
  assert.equal(env.LAB_STORE.m.size, 0);
});

test("no signature, someone else's, or the older text (which didn't name desks) = 401, nothing written", async () => {
  const env = { LAB_STORE: kv() };
  assert.equal((await call(env, "/desks", { name: "Alpha", walletAddress: A })).status, 401);
  assert.equal((await call(env, "/desks", { name: "Alpha", walletAddress: A, labAuth: await labAuth(bob) })).status, 401);
  const old = await call(env, "/desks", { name: "Alpha", walletAddress: A, labAuth: await labAuth(alice, labSaveMessageV1) });
  assert.equal(old.status, 401);
  assert.equal((await old.json()).reason, "resign");
  const stale = await call(env, "/desks", { name: "Alpha", walletAddress: A, labAuth: await labAuth(alice, labSaveMessage, NOW - 25 * 3600e3) });
  assert.equal(stale.status, 401);
  assert.equal(env.LAB_STORE.m.size, 0);
});

test("with the current Lab signature: create, join, leave, one desk per wallet, ownership passes on", async () => {
  const env = { LAB_STORE: kv() };
  const made = await call(env, "/desks", { name: "Alpha Desk", walletAddress: A, labAuth: await labAuth(alice) });
  assert.equal(made.status, 200);
  const { desk } = await made.json();
  assert.equal(desk.id, "alpha-desk");
  assert.deepEqual(desk.members, [A]);
  assert.equal((await call(env, "/desks", { name: "Second", walletAddress: A, labAuth: await labAuth(alice) })).status, 409, "one desk per wallet");
  assert.equal((await call(env, "/desks/alpha-desk/leave", { walletAddress: B, labAuth: await labAuth(bob) })).status, 409, "a non-member can't leave");
  assert.equal((await call(env, "/desks/alpha-desk/join", { walletAddress: B, labAuth: await labAuth(bob) })).status, 200);
  const left = await call(env, "/desks/alpha-desk/leave", { walletAddress: A, labAuth: await labAuth(alice) });
  assert.deepEqual((await left.json()).desk, { ...desk, members: [B], owner: B });
  const gone = await call(env, "/desks/alpha-desk/leave", { walletAddress: B, labAuth: await labAuth(bob) });
  assert.equal((await gone.json()).disbanded, true);
  assert.equal(env.LAB_STORE.m.size, 0);
});

test("Solana wallets sign the same text with their own key", async () => {
  const priv = new Uint8Array(32).fill(7);
  const signer = bs58.encode(ed25519.getPublicKey(priv));
  const sig = "0x" + bytesToHex(ed25519.sign(utf8ToBytes(labSaveMessage(signer, NOW)), priv));
  assert.equal(deskActor({ walletAddress: signer, labAuth: { ts: NOW, sig, signer } }, NOW).ok, true);
  const oldSig = "0x" + bytesToHex(ed25519.sign(utf8ToBytes(labSaveMessageV1(signer, NOW)), priv));
  assert.equal(deskActor({ walletAddress: signer, labAuth: { ts: NOW, sig: oldSig, signer } }, NOW).reason, "resign");
});

test("the older text keeps working everywhere it was named (Lab saves, social, alerts), so nothing else breaks", async () => {
  const old = await labAuth(alice, labSaveMessageV1);
  assert.equal(checkLabAuth(A, old, NOW).ok, true);
  assert.equal(checkLabAuth(A, old, NOW, { legacyOk: false }).reason, "resign");
  assert.equal(checkLabAuth(A, await labAuth(alice), NOW, { legacyOk: false }).ok, true);
  assert.match(labSaveMessage(A, 1), /desk membership/);
  assert.doesNotMatch(labSaveMessageV1(A, 1), /desk/);
});

test("index.js routes /desks to this file and no longer checks the trading message for it", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /parts\[0\] === "desks"\) return await handleDesks\(/);
  assert.doesNotMatch(src, /desk:mem:/, "the desk logic lives in routes-desks.mjs only");
  const route = readFileSync(new URL("./routes-desks.mjs", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(route, /nexus-trading-key-v1|recoverEthAddress/);
  assert.match(route, /withLock\(env, LOCK_KEYS\.desks\(\)/);
});
