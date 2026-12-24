// ── POST /crash: the app's crash screens, counted by day (what is sent + every rule: app/lib/crashReport.mjs) ─────
// Until 2026-12-24 a crash in someone's browser left no trace on our side. Same guards as the funnel beacon: our own
// origins, no crawlers, a small body, a per-IP budget, fixed values only. Yesterday's count is a line in the owner digest.
//   crash:daily:v1:{date}:s{0..3}   { n, by: { "<where>": count } }   kept 30 days
import { cors, json, originAllowed } from "./shared.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { dayOf, isBot } from "../../app/lib/funnel.mjs";
import { CRASH_BODY_MAX, crashKey, crashLine, validateCrash } from "../../app/lib/crashReport.mjs";

export const CRASH_SHARDS = 4;          // two at once rarely share a key; KV has no atomic add, so counts are approximate
export const CRASH_KINDS_MAX = 40;      // distinct crashes kept per counter; past it only the total grows
export const CRASH_DAY_KEY = (date, shard) => `crash:daily:v1:${date}:s${shard}`;
const TTL_S = 30 * 86400;
const limiter = makeRateLimiter({ limit: 10, windowMs: 60_000 });

export async function recordCrash(kv, crash, { now = Date.now, rand = Math.random } = {}) {
  const key = CRASH_DAY_KEY(dayOf(now()), Math.floor(rand() * CRASH_SHARDS) % CRASH_SHARDS);
  const cur = JSON.parse((await kv.get(key)) || "{}");
  const by = cur.by || {}, k = crashKey(crash);
  if (by[k] || Object.keys(by).length < CRASH_KINDS_MAX) by[k] = (by[k] || 0) + 1;
  await kv.put(key, JSON.stringify({ n: (cur.n || 0) + 1, by }), { expirationTtl: TTL_S });
}

/** Yesterday's line for the owner digest: null = no crash screens; a failed read says so. Never throws. */
export async function crashDigestLine(env, nowMs = Date.now()) {
  const date = dayOf(nowMs - 86400_000), out = { total: 0, by: {}, unread: 0 };
  await Promise.all(Array.from({ length: CRASH_SHARDS }, async (_, s) => {
    try {
      const rec = JSON.parse((await env.NEXUS_AGENT.get(CRASH_DAY_KEY(date, s))) || "{}");
      out.total += rec.n || 0;
      for (const [k, n] of Object.entries(rec.by || {})) out.by[k] = (out.by[k] || 0) + n;
    } catch { out.unread++; }
  }));
  return crashLine(out);
}

export async function handleCrash(parts, request, env, { ctx, now = Date.now, rand = Math.random, limit = limiter } = {}) {
  if (!(parts[0] === "crash" && parts.length === 1)) return null;
  const done = () => new Response(null, { status: 204, headers: cors(request) });
  if (request.method !== "POST") return json({ error: "method not allowed" }, request, 405);
  if (!originAllowed(request.headers.get("Origin"))) return json({ error: "origin_not_allowed" }, request, 403);
  if (isBot(request.headers.get("User-Agent"))) return done();
  if (limit(request.headers.get("CF-Connecting-IP") || "unknown")) return json({ error: "rate_limited" }, request, 429);
  if (Number(request.headers.get("Content-Length") || 0) > CRASH_BODY_MAX) return json({ error: "too_large" }, request, 413);
  let text = "", crash = null;
  try { text = await request.text(); } catch { /* refused below */ }
  if (text.length > CRASH_BODY_MAX) return json({ error: "too_large" }, request, 413);
  try { crash = validateCrash(JSON.parse(text)); } catch { crash = null; }
  if (!crash) return json({ error: "bad_body" }, request, 400);
  const work = recordCrash(env.NEXUS_AGENT, crash, { now, rand }).catch((e) => console.error("[crash] not recorded:", String(e?.message || e)));
  if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
  return done();
}
