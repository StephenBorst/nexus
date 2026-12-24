import test from "node:test";
import assert from "node:assert/strict";
import { HEALTH_BEATS, handleHealth } from "./routes-health.mjs";

const T = Date.UTC(2026, 11, 24, 4), MIN = 60_000;
const kv = (o) => ({ get: async (k) => { if (o === null) throw new Error("down"); return o[k] ?? null; } });
const fresh = (over = {}) => ({ ...Object.fromEntries(HEALTH_BEATS.map((b) => [b.key, String(T - MIN)])), ...over });
const ask = async (agent, lab = {}, method = "GET", path = ["health"]) => handleHealth(path, new Request("https://og.nexustradinglabs.com/health", { method }), { NEXUS_AGENT: kv(agent), LAB_STORE: kv(lab) }, { now: () => T });

test("200 when every job is on time; ages only, never cached", async () => {
  const r = await ask(fresh()), j = await r.json();
  assert.deepEqual([r.status, j.ok, r.headers.get("Cache-Control")], [200, true, "no-store"]);
  assert.deepEqual([...new Set(j.checks.flatMap((c) => Object.keys(c)))].sort(), ["ageMin", "id", "limitMin", "ok"]);
});

test("503 when a job is late or a store won't answer; a job never stamped isn't an outage", async () => {
  for (const b of HEALTH_BEATS) {
    const r = await ask(fresh({ [b.key]: String(T - (b.maxMin + 1) * MIN) })), j = await r.json();
    assert.equal(r.status, 503, b.id); assert.deepEqual(j.checks.filter((c) => c.ok === false).map((c) => c.id), [b.id]);
  }
  assert.equal((await ask(null)).status, 503);
  assert.equal((await ask(fresh(), null)).status, 503);
  const { "ops:monitor:heartbeat": _drop, ...first } = fresh();
  assert.equal((await ask(first)).status, 200);
});

test("HEAD answers the same status with no body; nothing else is served here", async () => {
  const h = await ask(fresh(), {}, "HEAD");
  assert.deepEqual([h.status, await h.text()], [200, ""]);
  assert.equal((await ask(fresh(), {}, "POST")).status, 405);
  assert.equal(await ask(fresh(), {}, "GET", ["health", "x"]), null);
});
