// agentRequest: every agent request ends, and a request with no answer is never reported as done or as refused.
import test from "node:test";
import assert from "node:assert/strict";
import { agentRequest, NO_ANSWER_LINE } from "./agentRequest.mjs";

const reply = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("2xx = ok with the data", async () => {
  const r = await agentRequest("u", {}, { fetchImpl: reply(200, { ok: true }) });
  assert.deepEqual([r.ok, r.status, r.data], [true, 200, { ok: true }]);
});

test("a refusal carries the server's own hint, else the fallback", async () => {
  const r = await agentRequest("u", {}, { fetchImpl: reply(409, { error: "kill_pending", hint: "Wait for it." }) });
  assert.deepEqual([r.ok, r.status, r.line, r.unknown], [false, 409, "Wait for it.", undefined]);
  const b = await agentRequest("u", {}, { fetchImpl: reply(500, null), fallback: "Failed to save config" });
  assert.equal(b.line, "Failed to save config");
});

test("a network failure = outcome unknown, never a refusal", async () => {
  const r = await agentRequest("u", {}, { fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  assert.deepEqual([r.ok, r.status, r.unknown, r.line], [false, 0, true, NO_ANSWER_LINE]);
});

test("a server that never answers is aborted at the timeout and reported unknown", async () => {
  const hang = (_u, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted"))));
  const t0 = Date.now();
  const r = await agentRequest("u", {}, { fetchImpl: hang, timeoutMs: 30 });
  assert.equal(r.unknown, true);
  assert.ok(Date.now() - t0 < 1000);
});
