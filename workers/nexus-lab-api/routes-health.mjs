// ── GET /health: is Nexus running? (2026-12-24) ─────────────────────────────────────────────────────────────────
// One public, read-only address for an outside uptime monitor (docs/runbooks/uptime.md). 200 = every job below ran on
// time and both stores answered. 503 = something didn't, named in `checks`. Ages only: no wallet, count or setting.
// It includes the ops monitor's own heartbeat, so the thing that watches the others is watched from outside too.
import { cors } from "./shared.mjs";
import { BEAT_PREFIX, JOBS } from "./jobBeats.mjs";

const limitOf = (id) => JOBS.find((j) => j.id === id).maxMin;
export const HEALTH_BEATS = Object.freeze([
  { id: "brain", key: "ops:brain:heartbeat", maxMin: 15 },
  { id: "exec", key: "ops:exec:heartbeat", maxMin: 10 },
  { id: "paper", key: "ops:exec:paper:heartbeat", maxMin: 10 }, // the paper bots' own pass (nexus-agent-exec passes.mjs), whichever run did it
  { id: "paper_schedule", key: "ops:exec:paper:own:heartbeat", maxMin: 60 }, // the same pass, done by its own schedule and not by the live run
  { id: "calls", key: `${BEAT_PREFIX}m1`, maxMin: limitOf("m1") },
  { id: "scoreboard", key: `${BEAT_PREFIX}scoreboard`, maxMin: limitOf("scoreboard") },
  { id: "monitor", key: "ops:monitor:heartbeat", maxMin: 30 }, // nexus-ledger-anchor monitor.mjs MONITOR_BEAT_KEY
]);
const PROBE_KEY = "ops:health:probe"; // never written: only whether the store answers matters

/** ok: true (on time) · false (late, or the store didn't answer) · null (never stamped: a first rollout isn't an outage) */
export async function readHealth(env, now = Date.now()) {
  const beats = await Promise.all(HEALTH_BEATS.map(async (b) => {
    try {
      const t = Number(await env.NEXUS_AGENT.get(b.key));
      if (!(t > 0)) return { id: b.id, ok: null, limitMin: b.maxMin };
      const ageMin = Math.max(0, Math.round((now - t) / 60_000));
      return { id: b.id, ok: ageMin <= b.maxMin, ageMin, limitMin: b.maxMin };
    } catch { return { id: b.id, ok: false, unread: true, limitMin: b.maxMin }; }
  }));
  let store;
  try { await env.LAB_STORE.get(PROBE_KEY); store = { id: "store", ok: true }; } catch { store = { id: "store", ok: false, unread: true }; }
  const checks = [...beats, store];
  return { ok: checks.every((c) => c.ok !== false), at: new Date(now).toISOString(), checks };
}

export async function handleHealth(parts, request, env, { now = Date.now } = {}) {
  if (!(parts[0] === "health" && parts.length === 1)) return null;
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(request), "Access-Control-Allow-Origin": "*" };
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405, headers });
  const health = await readHealth(env, now());
  return new Response(request.method === "HEAD" ? null : JSON.stringify(health), { status: health.ok ? 200 : 503, headers });
}
