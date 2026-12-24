// ── /funnel/event and /admin/funnel: first visit to first trade, counted (rules: app/lib/funnel.mjs) ─────────
//   POST /funnel/event   { step, id, vp, detail?, dest?, src? }  public, beacon-shaped: 204 and nothing to read back.
//                        Our own origins only (the app, its Pages previews, the landing page), bots dropped, a 1 KB cap,
//                        a per-IP budget, strict enums. The write is deferred (ctx.waitUntil): it never holds the caller.
//                        vp "s" and the agent_live surface are server-side only and refused here.
//   GET  /admin/funnel?days=14   owner only: header x-admin-token == the worker secret FUNNEL_ADMIN_TOKEN (fail closed:
//                        none set, or under 16 chars, = nobody). Steps, cohort conversion and breakdowns, all / mobile /
//                        desktop. Set it once: `npx wrangler secret put FUNNEL_ADMIN_TOKEN` in this folder.
import { json, cors, originAllowed } from "./shared.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import {
  validateEvent, isBot, adminTokenOk, clampDays, rollup, LANDING_ORIGINS, MAX_BODY_BYTES, SHARDS,
} from "../../app/lib/funnel.mjs";
import { recordFunnelEvent, readFunnel } from "./funnelStore.mjs";

const limiter = makeRateLimiter({ limit: 120, windowMs: 60000 }); // a page load sends at most five
const noContent = (request) => new Response(null, { status: 204, headers: cors(request) });

export function funnelOriginOk(origin) {
  return !!origin && (originAllowed(origin) || LANDING_ORIGINS.includes(origin));
}

export async function handleFunnel(parts, request, env, { ctx, now = Date.now, rand = Math.random, limit = limiter } = {}) {
  if (parts[0] === "funnel" && parts[1] === "event" && parts.length === 2) return postEvent(request, env, { ctx, now, rand, limit });
  if (parts[0] === "admin" && parts[1] === "funnel" && parts.length === 2) return getReport(request, env, { now });
  return null;
}

async function postEvent(request, env, { ctx, now, rand, limit }) {
  if (request.method === "OPTIONS") return noContent(request);
  if (request.method !== "POST") return json({ error: "method not allowed" }, request, 405);
  if (!funnelOriginOk(request.headers.get("Origin"))) return json({ error: "origin_not_allowed" }, request, 403);
  if (isBot(request.headers.get("User-Agent"))) return noContent(request); // counted as nothing, told nothing
  if (limit(request.headers.get("CF-Connecting-IP") || "unknown")) return json({ error: "rate_limited" }, request, 429);
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) return json({ error: "too_large" }, request, 413);
  let text;
  try { text = await request.text(); } catch { return json({ error: "bad_body" }, request, 400); }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ error: "too_large" }, request, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, request, 400); }
  const v = validateEvent(body);
  if (!v.ok) return json({ error: v.error }, request, 400);
  if (v.event.vp === "s" || v.event.detail === "agent_live") return json({ error: "server_only" }, request, 400);
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  if (!kv) return json({ error: "store_unbound" }, request, 503);
  const work = recordFunnelEvent(kv, v.event, { now, rand }).catch((e) => { console.error("[funnel] not recorded:", e?.message || e); });
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work); else await work;
  return noContent(request);
}

async function getReport(request, env, { now }) {
  if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
  if (!adminTokenOk(request.headers.get("x-admin-token"), env.FUNNEL_ADMIN_TOKEN)) return json({ error: "unauthorized" }, request, 401);
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  if (!kv) return json({ error: "store_unbound" }, request, 503);
  const days = clampDays(new URL(request.url).searchParams.get("days"));
  const records = await readFunnel(kv, { days, now: now() });
  return json({
    days,
    from: records[0]?.date,
    to: records[records.length - 1]?.date,
    shards: SHARDS,
    unread: records.reduce((n, r) => n + r.unread, 0), // counters that failed to read: above 0 the sums are low
    note: "cohort = ids first seen in the window; fromPrev / fromEntry are cohort rates and can't pass 1. landing clicks are a separate id space (landing.entriesPerClick is indicative). Counters are approximate under heavy concurrency (KV has no atomic increment).",
    segments: rollup(records),
    daily: records.map((r) => ({ date: r.date, events: Object.fromEntries(rollup([r]).all.steps.map((s) => [s.step, s.events])) })),
  }, request);
}
