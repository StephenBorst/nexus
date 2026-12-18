// GET /x/post/:id: one public post on X, read for "Import from X" (app/lib/xCallImport.mjs, borst 2026-12-18).
// The browser never calls a third party: this worker reads the post from fxtwitter's public API (keyless), so the reader's
// IP and the post they look at stay with us. Read-only, nothing stored but a 10-minute Cache API copy of a good read.
//
// Reply: { id, handle, text, postedAt, url } with url = the canonical https://x.com/<handle>/status/<id> (the only form
// the Lab keeps as a call's `sourcePost`) and postedAt from the id itself (X ids carry their time), never the API's word.
// 400 bad_id · 404 not_found (deleted, private, or no such post) · 502 unread (fxtwitter down, slow, or off-shape) ·
// 429 rate_limited · 403 origin. A failure never pretends to be a post: the Lab then asks for the text to be pasted.

import { json, originAllowed } from "./shared.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { parseXUrl, snowflakeTime } from "../../app/lib/xCallImport.mjs";

export const FX_API = "https://api.fxtwitter.com/status/";
export const XPOST_TIMEOUT_MS = 5_000;
export const XPOST_TTL_S = 600;
export const XPOST_TEXT_MAX = 2_000;
const ID_RE = /^[0-9]{15,20}$/;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

const limiter = makeRateLimiter({ limit: 20, windowMs: 60_000 });
const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};

/** fxtwitter's reply → our reply, or null when it isn't the post asked for. Pure. */
export function shapeXPost(id, body) {
  const tw = body?.tweet;
  if (!tw || String(tw.id) !== id) return null;
  const handle = tw.author?.screen_name;
  if (typeof handle !== "string" || !HANDLE_RE.test(handle)) return null;
  const text = typeof tw.text === "string" ? tw.text.slice(0, XPOST_TEXT_MAX) : "";
  const p = parseXUrl(`https://x.com/${handle}/status/${id}`);
  if (!p) return null;
  return { id, handle, text, postedAt: snowflakeTime(id), url: p.url };
}

/**
 * @returns {Promise<Response|null>} null when the route isn't ours
 */
export async function handleXPost(parts, request, env, { fetchImpl = fetch, cache = defaultCache(), waitUntil, timeoutMs = XPOST_TIMEOUT_MS, over = limiter } = {}) {
  if (!(parts[0] === "x" && parts[1] === "post")) return null;
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, request, 405);
  const origin = request.headers.get("Origin");
  if (origin && !originAllowed(origin)) return json({ error: "origin" }, request, 403);
  const id = parts[2] || "";
  if (parts.length !== 3 || !ID_RE.test(id) || snowflakeTime(id) == null) return json({ error: "bad_id" }, request, 400);
  if (over(request.headers.get("CF-Connecting-IP") || "unknown")) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);

  const key = new Request(`https://cache.nexus.internal/x/post/${id}`);
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return json(await hit.json(), request);
    } catch { /* a cache miss is fine */ }
  }

  let res;
  try {
    res = await fetchImpl(FX_API + id, { headers: { Accept: "application/json", "User-Agent": "nexus-lab-api" }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    return json({ error: "unread" }, request, 502);
  }
  if (res.status === 404) return json({ error: "not_found" }, request, 404);
  if (!res.ok) return json({ error: "unread", status: res.status }, request, 502);
  let body;
  try { body = await res.json(); } catch { return json({ error: "unread" }, request, 502); }
  if (body?.code === 404 || body?.code === 401) return json({ error: "not_found" }, request, 404);
  const post = shapeXPost(id, body);
  if (!post) return json({ error: "unread" }, request, 502);
  if (cache) {
    const put = cache.put(key, new Response(JSON.stringify(post), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${XPOST_TTL_S}` } })).catch(() => {});
    if (waitUntil) waitUntil(put); else await put;
  }
  return json(post, request);
}
