import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MANUAL_TRIGGERS, handleManual } from "./manualTrigger.mjs";

const TOKEN = "an-anchor-token-of-32-characters";
const ask = async (path, { method = "GET", token, env = { ANCHOR_TRIGGER_TOKEN: TOKEN }, fail = false } = {}) => {
  const ran = [], job = (n) => async () => { ran.push(n); if (fail) throw new Error("x"); return { ok: true, n }; };
  const res = await handleManual(new Request(`https://w.test${path}`, { method, headers: token === undefined ? {} : { "x-anchor-token": token } }), env, { anchor: job("anchor"), monitor: job("monitor") });
  return { status: res.status, ran, text: await res.text() };
};

test("no token, a wrong one, or one in the URL: 401 and neither job runs, any method", async () => {
  for (const path of MANUAL_TRIGGERS) for (const method of ["GET", "POST", "PUT", "DELETE"]) for (const token of [undefined, "", "nope", `${TOKEN}x`, TOKEN.slice(1), TOKEN.toUpperCase()]) {
    assert.deepEqual(await ask(path, { method, token }), { status: 401, ran: [], text: '{"error":"unauthorized"}' });
  }
  for (const path of MANUAL_TRIGGERS) assert.equal((await ask(`${path}?token=${TOKEN}&x-anchor-token=${TOKEN}`)).status, 401);
});

test("fail closed: no secret, an empty one or a short one lets nobody in, even with a matching header", async () => {
  for (const secret of [undefined, null, "", "short", "fifteen-chars-x"]) for (const path of MANUAL_TRIGGERS) {
    const r = await ask(path, { token: secret ?? "", env: { ANCHOR_TRIGGER_TOKEN: secret } });
    assert.equal(r.status, 401); assert.deepEqual(r.ran, []);
  }
  assert.equal((await ask("/anchor-now", { token: TOKEN, env: null })).status, 401);
});

test("the owner's token runs the one job asked for; any other path runs nothing", async () => {
  assert.deepEqual((await ask("/anchor-now", { token: TOKEN })).ran, ["anchor"]);
  assert.deepEqual((await ask("/monitor-now", { token: TOKEN })).ran, ["monitor"]);
  assert.equal((await ask("/monitor-now", { token: TOKEN, fail: true })).text, '{"ok":false,"error":"x"}');
  for (const path of ["/", "/anchor-now/", "//monitor-now", "/ANCHOR-NOW"]) assert.deepEqual((await ask(path, { token: TOKEN })).ran, [], path);
});

test("wiring: index.js has no other door, and the worker has no public address (no route, workers.dev, preview links)", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  assert.match(src, /fetch: \(req, env\) => handleManual\(req, env, \{ anchor: \(\) => runAnchor\(env\), monitor: \(\) => runMonitor\(env\) \}\)/);
  assert.doesNotMatch(src, /url\.pathname|env\.ANCHOR_TRIGGER_TOKEN/);
  assert.match(toml, /^workers_dev = false$/m); assert.match(toml, /^preview_urls = false$/m); assert.doesNotMatch(toml, /^\s*routes?\s*=|\[\[routes\]\]/m);
});
