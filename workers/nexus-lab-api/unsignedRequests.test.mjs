// What a request that proves no wallet can do: nothing that signs, nothing that spends our keys, nothing that cancels a
// stop. index.js isn't importable without the worker runtime, so its routes are read by source position.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { recoverEthAddress } from "./shared.mjs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const src = read("./index.js");
const from = (cond, len = 9000) => { const at = src.indexOf(cond); assert.ok(at > 0, `missing: ${cond}`); return src.slice(at, at + len); };
const before = (body, a, b) => { const i = body.indexOf(a), j = body.indexOf(b); assert.ok(i > 0, `missing ${a}`); assert.ok(j > 0, `missing ${b}`); assert.ok(i < j, `${a} comes before ${b}`); };

test("no route signs for a shared account: the worker never reads an Orderly key of its own", () => {
  for (const f of readdirSync(new URL(".", import.meta.url)).filter((n) => /\.(m?js)$/.test(n) && !n.endsWith(".test.mjs"))) {
    assert.doesNotMatch(read(`./${f}`), /\bORDERLY_API_SECRET\b|\bORDERLY_API_KEY\b|\bORDERLY_ACCOUNT_ID\b/, f);
  }
});

// /trade and /close-position moved to routes-trade.mjs: routes-trade.test.mjs asks the handler itself.
test("/set-sl-tp answers 401 when no session or walletSig comes with a wallet", () => {
  for (const [cond, key] of [['if (parts[0] === "set-sl-tp" && request.method === "POST")', "signKey2"]]) {
    const r = from(cond);
    const last = r.slice(r.indexOf("      } else {\n        return json({"));
    assert.ok(last.length > 0, "the last branch refuses");
    assert.match(last.slice(0, 700), /walletSig_required[\s\S]*request, 401\);\n {6}\}/);
    assert.ok(r.indexOf("walletSig_required") < r.indexOf(`"Ed25519", ${key}, `), "before anything is signed");
  }
});

test("arming a directive or activating from chat waits for a kill that is still closing, in every mode", () => {
  const dir = from('if (request.method === "POST" && parts[2] === "directive") {', 12000);
  before(dir, "killRefusal(await liveArmCtx())", "AGENT_KV.put(");
  before(dir, "killRefusal(await liveArmCtx())", "AGENT_KV.delete(`agent:kill:");
  const act = from('if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "activate") {', 12000);
  before(act, "killRefusal(await liveArmCtx())", "AGENT_KV.put(");
  before(act, "killRefusal(await liveArmCtx())", "AGENT_KV.delete(`agent:kill:");
  const kill = from('if (request.method === "POST" && parts[2] === "kill") {', 900);
  assert.doesNotMatch(kill, /killRefusal|sessionChallenge/, "KILL itself never waits");
});

test("every proxy that carries one of our keys is gated to our own pages, before the key is used", () => {
  for (const [cond, use] of [
    ['if (parts[0] === "sol" && parts[1] === "rpc") {', "env.SOLANA_RPC,"],
    ['if (parts[0] === "swap" && parts[1] === "quote") {', "spotQuote(env"],
    ['if (parts[0] === "proxy" && parts[1] === "twelvedata" && request.method === "GET") {', "apikey=${key}"],
    ['if (parts[0] === "proxy" && parts[1] === "taapi" && request.method === "GET") {', "secret=${key}"],
  ]) before(from(cond, 4000), "keyProxyGate(request, ", use);
});

test("a signature that isn't one recovers to nobody instead of throwing", () => {
  for (const s of ["", "0x", "0xzz", "nope", "0x" + "00".repeat(65), null, undefined, 7, {}]) assert.equal(recoverEthAddress("m", s), null, String(s));
});
