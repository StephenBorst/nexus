// ── Funnel counts: POST /funnel/event (anyone, fire-and-forget) + GET /admin/funnel?days=14 (owner only) ───────────────
// Rules, validation, rollup and report math: app/lib/funnel.mjs (tested). This file is only the wiring.
//
// POST /funnel/event  one event from the app or the landing (text/plain body so a browser sends it with no preflight).
//   · Origin must be ours (the app, our Pages project, or the landing); ≤ 1 KB; a per-IP budget. Anything else is refused.
//   · It never waits on KV: the answer is 202 and the count is written after it (ctx.waitUntil). A KV failure drops that one
//     count, quietly; nothing here can slow down or break a trade.
//   · One KV key per UTC day, funnel:daily:v1:YYYY-MM-DD in LAB_STORE (counts only, 100 days). It is a read-modify-write, so two
//     events at the same instant can lose one count: these are funnel counts, not a ledger. A day that cannot be READ or is
//     not one of ours is skipped, never overwritten (the silent-error rule in CLAUDE.md).
// GET /admin/funnel?days=14  the owner's read: step totals, step-to-step rates, mobile vs desktop, tags. Same owner set as
//   /ops/revenue (treasury Safe owner or OPS_WALLETS), proven by the Lab signature in headers: x-lab-address and
//   x-lab-auth = JSON {ts, sig, signer?} (app/lib/labAuth.mjs). No body, nothing written.
import { json, cors, originAllowed, checkLabAuth } from "./shared.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { isRevenueViewer } from "./revenue.mjs";
import { ownersOf } from "./routes-revenue.mjs";
import {
  FUNNEL_KEY, validateEvent, dedupeKey, makeSeenSet, emptyDay, parseDay, applyEvent, clampDays, dayRange, dayOf, buildReport,
} from "../../app/lib/funnel.mjs";

export const LANDING_ORIGINS = ["https://nexustradinglabs.com", "https://www.nexustradinglabs.com"];
export const EVENT_BODY_MAX = 1024;
const eventLimiter = makeRateLimiter({ limit: 120, windowMs: 60000 }); // per IP, per isolate: bounds a burst, not a meter
const defaultSeen = makeSeenSet();

/** One event onto its day. Never throws; false = this count was dropped (unreadable or foreign day record). */
export async function recordEvent(env, ev, at) {
  try {
    const kv = env.LAB_STORE;
    if (!kv) return false;
    const key = FUNNEL_KEY(dayOf(at));
    const raw = await kv.get(key);
    const day = raw == null ? emptyDay() : parseDay(raw);
    if (!day) { console.warn(`[funnel] ${key} is not a funnel record: skipped`); return false; }
    await kv.put(key, JSON.stringify(applyEvent(day, ev)), { expirationTtl: 100 * 86400 });
    return true;
  } catch (e) {
    console.warn("[funnel] count dropped:", e?.message || e);
    return false;
  }
}

async function handleEvent(request, env, ctx, { now, limiter, seenSet }) {
  if (request.method !== "POST") return json({ error: "method not allowed" }, request, 405);
  const origin = request.headers.get("Origin") || "";
  if (!(originAllowed(origin) || LANDING_ORIGINS.includes(origin))) return json({ error: "origin_not_allowed" }, request, 403);
  if (limiter(request.headers.get("CF-Connecting-IP") || "unknown")) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);
  let text;
  try { text = await request.text(); } catch { return json({ error: "bad_body" }, request, 400); }
  if (text.length > EVENT_BODY_MAX) return json({ error: "too_large" }, request, 413);
  let body; try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, request, 400); }
  const v = validateEvent(body);
  if (!v.ok) return json({ error: v.error }, request, 400);
  if (!seenSet.claim(dedupeKey(v.event))) return json({ ok: true, dup: true }, request, 202);
  const write = recordEvent(env, v.event, now());
  if (ctx && typeof ctx.waitUntil === "function") { try { ctx.waitUntil(write); } catch { /* the write still runs */ } }
  else await write;
  return json({ ok: true }, request, 202);
}

async function handleAdmin(request, env, { now, owners }) {
  if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
  const at = now();
  const address = String(request.headers.get("x-lab-address") || "").toLowerCase();
  let authObj = null;
  try { authObj = JSON.parse(request.headers.get("x-lab-auth") || "null"); } catch { authObj = null; }
  const auth = owners?.check ? owners.check(address, authObj, at) : checkLabAuth(address, authObj, at);
  if (!auth.ok) return json({ error: "sign_to_view", reason: auth.reason }, request, 401);
  const list = await (owners?.list ? owners.list(env) : ownersOf(env));
  if (!isRevenueViewer(address, list, env.OPS_WALLETS)) return json({ error: "not_allowed" }, request, 403);
  const days = clampDays(new URL(request.url).searchParams.get("days"));
  const entries = await Promise.all(dayRange(at, days).map(async (day) => {
    try {
      const raw = await env.LAB_STORE.get(FUNNEL_KEY(day));
      if (raw == null) return { day, record: null };
      const rec = parseDay(raw);
      return { day, record: rec || undefined };
    } catch { return { day, record: undefined }; }
  }));
  const res = json(buildReport(entries), request);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function handleFunnel(parts, request, env, ctx, { now = Date.now, limiter = eventLimiter, seenSet = defaultSeen, owners } = {}) {
  if (parts[0] === "funnel" && parts[1] === "event" && parts.length === 2) return handleEvent(request, env, ctx, { now, limiter, seenSet });
  if (parts[0] === "admin" && parts[1] === "funnel" && parts.length === 2) return handleAdmin(request, env, { now, owners });
  return null;
}

export { cors };
