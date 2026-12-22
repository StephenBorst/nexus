// The owner-only job links (opsTriggers.mjs) and the cron that must not depend on them.
// Run: node --test workers/nexus-lab-api/opsTriggers.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OPS_TRIGGERS, opsTriggerRefusal } from "./opsTriggers.mjs";

const TOKEN = "an-owner-token-of-32-characters!";
const ask = (path, { method = "GET", token, env = { FUNNEL_ADMIN_TOKEN: TOKEN } } = {}) => {
  const request = new Request(`https://og.test${path}`, { method, headers: token === undefined ? {} : { "x-admin-token": token } });
  return opsTriggerRefusal(new URL(request.url).pathname.split("/").filter(Boolean), request, env);
};
const PATHS = ["/signals/deliver-now?send=1", "/signals/deliver-now", "/theses/grade-now", "/smart/refresh"];

test("no token, a wrong one, or one in the URL: 401 on every trigger, any method, any spelling the routes accept", () => {
  for (const path of [...PATHS, "//smart//refresh/", "/theses/grade-now/x"]) for (const method of ["GET", "POST", "HEAD"]) {
    for (const token of [undefined, "", "nope", `${TOKEN}x`, TOKEN.slice(0, -1), TOKEN.toUpperCase()]) {
      assert.deepEqual(ask(path, { method, token }), { status: 401, body: { error: "unauthorized" } }, `${method} ${path} ${token}`);
    }
  }
  assert.equal(ask(`/theses/grade-now?token=${encodeURIComponent(TOKEN)}`).status, 401, "never from the URL");
});

test("fail closed: no secret or a short one lets nobody in", () => {
  for (const secret of [undefined, "", "short"]) for (const path of PATHS) {
    assert.equal(ask(path, { token: secret ?? "", env: { FUNNEL_ADMIN_TOKEN: secret } }).status, 401);
  }
  assert.equal(ask("/smart/refresh", { token: TOKEN, env: null }).status, 401);
});

test("the owner's token opens all three; every other route is untouched", () => {
  for (const path of PATHS) assert.equal(ask(path, { token: TOKEN }), null, path);
  for (const path of ["/", "/signals", "/signals/paper-counts", "/theses/leaderboard", "/smart/board", "/smart/events"]) assert.equal(ask(path), null, path);
});

const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
const at = (needle) => { const i = src.indexOf(needle); assert.notEqual(i, -1, `index.js no longer has: ${needle}`); return i; };

test("index.js asks before any route or handler, and stops on a refusal", () => {
  const fetchAt = at("async fetch(request, env, ctx)");
  const gate = src.indexOf("const opsRefusal = opsTriggerRefusal(parts, request, env);\n    if (opsRefusal) return json(opsRefusal.body, request, opsRefusal.status);", fetchAt);
  assert.ok(gate > fetchAt);
  const before = src.slice(fetchAt, gate);
  assert.doesNotMatch(before, /parts\[\d\]|\bhandle[A-Z]\w*\(/, "nothing is routed ahead of the gate");
  for (const t of OPS_TRIGGERS.slice(0, 2)) {
    const [a, b] = t.split("/");
    assert.ok(src.indexOf(`if (parts[0] === "${a}" && parts[1] === "${b}"`) > gate, t);
  }
  assert.ok(src.indexOf("handleSmart(", fetchAt) > gate);
});

test("the cron runs the three jobs itself: no HTTP call to a gated link, so the lock can't stop it", () => {
  const cron = src.slice(at("async scheduled(event, env, ctx)"), at("async fetch(request, env, ctx)"));
  for (const call of ["await gradePublicTheses(env)", "await deliverSignals(env, { bell })", "await refreshSmartSeed(env)"]) assert.ok(cron.includes(call), call);
  for (const t of OPS_TRIGGERS) assert.ok(!cron.includes(t), t);
});
