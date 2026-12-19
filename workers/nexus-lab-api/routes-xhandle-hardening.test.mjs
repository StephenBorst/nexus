// Run: node --test workers/nexus-lab-api/routes-xhandle-hardening.test.mjs
// Input hardening on /x/verified, /x/handle and POST /x/claim: nothing a caller sends may throw into the 500 handler.
import test from "node:test";
import assert from "node:assert/strict";
import { handleXHandle, CLAIM_BODY_MAX } from "./routes-xhandle.mjs";
import { claimCode } from "../../app/lib/xHandle.mjs";

const NOW = 1_800_000_000_000;
const ORIGIN = "https://trade.nexustradinglabs.com";
const W = "0x" + "ab".repeat(20);
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, list: async () => ({ keys: [], list_complete: true }) }; };
const env = () => ({ LAB_STORE: kv() });
const parts = (path) => new URL("https://x" + path).pathname.split("/").filter(Boolean);
const deps = { cache: null, now: () => NOW, overRead: () => false, overClaimIp: () => false, overClaimHandle: () => false, lock: async (_e, _k, fn) => fn(), fetchImpl: async () => { throw new Error("no network in tests"); } };
const get = (path) => { const r = new Request("https://og.nexustradinglabs.com" + path, { headers: { Origin: ORIGIN, "CF-Connecting-IP": "1.2.3.4" } }); return handleXHandle(parts(path), r, env(), deps); };
const post = (rawBody) => { const r = new Request("https://og.nexustradinglabs.com/x/claim", { method: "POST", headers: { Origin: ORIGIN, "CF-Connecting-IP": "1.2.3.4", "Content-Type": "application/json" }, body: rawBody }); return handleXHandle(parts("/x/claim"), r, env(), deps); };

for (const bad of ["%E0%A4%A", "%", "%zz", "%C0%AF"]) {
  test("GET /x/verified/" + bad + " and /x/handle/" + bad + ": a malformed escape is 400 bad_handle, not a throw", async () => {
    for (const root of ["/x/verified/", "/x/handle/"]) {
      const res = await get(root + bad);
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error, "bad_handle");
    }
  });
}

test("a well-formed escaped handle still resolves as before", async () => {
  const res = await get("/x/verified/%40Foo_1");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { handle: "foo_1", verified: null });
});

test("POST /x/claim: a signature that isn't 65 bytes of hex is 401 bad_signature, never a throw out of ecrecover", async () => {
  const code = await claimCode(W, "foo", NOW - 1000);
  assert.ok(code);
  for (const sig of ["zz", "0x" + "zz".repeat(65), "0x12", "0x" + "ab".repeat(64), "0x" + "ab".repeat(66), 123, null, "0x" + "ab".repeat(65) + "\n"]) {
    const res = await post(JSON.stringify({ handle: "foo", wallet: W, issuedAt: NOW - 1000, sig }));
    assert.equal(res.status, 401, JSON.stringify(sig));
    assert.equal((await res.json()).error, "bad_signature");
  }
});

test("POST /x/claim: a body over the cap is 413 before anything is parsed or read", async () => {
  const res = await post(JSON.stringify({ handle: "foo", wallet: W, issuedAt: NOW, sig: "0x", pad: "x".repeat(CLAIM_BODY_MAX) }));
  assert.equal(res.status, 413);
  assert.equal((await res.json()).error, "too_large");
});

test("POST /x/claim: bad JSON, a bad handle and a non-EVM wallet keep their own errors", async () => {
  assert.equal((await post("{nope")).status, 400);
  assert.equal((await (await post(JSON.stringify({ handle: "not a handle!", wallet: W }))).json()).error, "bad_handle");
  assert.equal((await (await post(JSON.stringify({ handle: "foo", wallet: "So1ana" }))).json()).error, "evm_only");
});
