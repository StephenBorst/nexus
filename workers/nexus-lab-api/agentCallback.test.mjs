// An agent's callback secret never leaves the server, and hiding it never loses it (agentCallback.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { publicAgentConfig, publicStrategy, publicStrategies, keepCallback } from "./agentCallback.mjs";
import { handleAgents } from "./routes-agents.mjs";

const A = "0x" + "a1".repeat(20);
const URL1 = "https://ops.example.com/hook", SECRET = "s3cret-0123456789abcdef";
const stored = { mode: "PAPER", leverage: 3, callbackUrl: URL1, webhookSecret: SECRET };
const kvOf = (cfg, { fail = 0 } = {}) => {
  let left = fail, reads = 0;
  return { get reads() { return reads; }, async get(k) { reads++; if (left-- > 0) throw new Error("kv down"); return k === `agent:config:${A}` && cfg ? JSON.stringify(cfg) : null; } };
};
const save = async (cfg, incoming, o) => { const r = await keepCallback(kvOf(cfg, o), A, incoming); return r.ok ? r.config : r; };

test("a public read says callbacks are set and nothing more", () => {
  const pub = publicAgentConfig(stored);
  assert.deepEqual(pub, { mode: "PAPER", leverage: 3, callbackSet: true });
  assert.deepEqual(publicAgentConfig({ mode: "PAPER" }), { mode: "PAPER" });
  assert.deepEqual(publicAgentConfig({ mode: "PAPER", webhookSecret: SECRET }), { mode: "PAPER" }, "a secret with no URL is still hidden");
  assert.equal(publicAgentConfig(null), null);
  assert.equal(stored.webhookSecret, SECRET, "the stored config is not touched");
});

test("a saved strategy carries neither field nor the mark", () => {
  assert.deepEqual(publicStrategy({ id: "x", config: { ...stored, callbackSet: true } }), { id: "x", config: { mode: "PAPER", leverage: 3 } });
  assert.deepEqual(publicStrategies(null), []);
});

test("read → edit → save keeps the stored callback, and the mark is never stored", async () => {
  assert.deepEqual(await save(stored, { ...publicAgentConfig(stored), leverage: 5 }), { mode: "PAPER", leverage: 5, callbackUrl: URL1, webhookSecret: SECRET });
});

test("off, replaced, a new secret, a new address", async () => {
  assert.deepEqual(await save(stored, { mode: "PAPER", callbackSet: true, callbackUrl: "" }), { mode: "PAPER" }, "an empty URL turns callbacks off");
  assert.deepEqual(await save(stored, { mode: "PAPER" }), { mode: "PAPER" }, "a full save with neither field nor mark removes them, as before");
  const next = "another-secret-0123456789";
  assert.deepEqual(await save(stored, { callbackSet: true, webhookSecret: next }), { callbackUrl: URL1, webhookSecret: next });
  assert.deepEqual(await save(stored, { callbackSet: true, callbackUrl: "https://new.example.com" }), { callbackUrl: "https://new.example.com" }, "no old secret for a new address: validateOperatorConfig then asks for one");
  assert.deepEqual(await save(null, { callbackUrl: URL1, webhookSecret: SECRET }), { callbackUrl: URL1, webhookSecret: SECRET });
});

test("a mark from someone else's config brings nothing with it", async () => {
  assert.deepEqual(await save(null, { mode: "PAPER", callbackSet: true }), { mode: "PAPER" });
});

test("the stored config is read only when needed; unread = refused, never dropped", async () => {
  const kv = kvOf(stored);
  await keepCallback(kv, A, { mode: "PAPER" });
  assert.equal(kv.reads, 0);
  assert.equal((await save(stored, { callbackSet: true }, { fail: 1 })).webhookSecret, SECRET, "one retry");
  const r = await save(stored, { callbackSet: true }, { fail: 2 });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "config_unread");
});

test("the public strategy board never shows an author's callback settings", async () => {
  const rows = [{ id: "s1", name: "x", public: true, config: { ...stored, maxHoldHours: 4 }, validation: { status: "done" } }];
  const env = { NEXUS_AGENT: { async list() { return { keys: [{ name: `agent:strategies:${A}` }] }; }, async get() { return JSON.stringify(rows); } } };
  const url = new URL("https://og.test/agents/strategies/public");
  const res = await handleAgents(["agents", "strategies", "public"], new Request(url), env, {}, url);
  const text = await res.text();
  assert.equal(JSON.parse(text).strategies.length, 1);
  assert.ok(!text.includes(SECRET) && !text.includes("ops.example.com"));
});

test("index.js: every reply with a config or strategies is filtered, every save goes through keepCallback", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /json\(\{ config: publicAgentConfig\(config\), state, trades/);
  assert.match(src, /mode, config: publicAgentConfig\(config\), state, note/);
  assert.doesNotMatch(src, /strategies: list\b|strategies: raw \? /);
  assert.equal(src.match(/await keepCallback\(AGENT_KV, address, body\??\.config/g)?.length, 3, "PUT /agent, PUT /agent/config, bankr/activate");
});
