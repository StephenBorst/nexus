// X handle records + "Claim your handle" (borst 2026-12-18; rules app/lib/xHandle.mjs).
//
// GET  /x/handle/:handle  → that handle's record: every public call imported from its posts (one row per post, the
//      first Nexus post of it), counts, and the verified binding if any. Built from one scan of the public Lab records,
//      kept 5 min in Cache API (the same read /feed does). An unreadable binding store = `verifiedUnread: true`, never
//      "unverified".
// GET  /x/verified/:handle → only the handle's binding ({ handle, verified: {wallet, at} | null }): one KV read, no
//      record scan, for Import from X's badge before submit. Unreadable bindings = 503, never "not verified".
// GET  /x/leaderboard  → verified X authors, ranked on each verified wallet's own calls (same cached index).
// POST /x/claim {handle, wallet, issuedAt, sig, postUrl?} → bind @handle to the wallet once the code derived from
//      (wallet, handle, issuedAt) is found in the account's X bio (default) or in `postUrl`, a post FROM that account
//      posted after the code was issued. The wallet signs xClaimMessage (EVM personal_sign). X is read server-side via
//      api.fxtwitter.com (keyless), so the claimer's IP stays with us. Rate-limited per IP and per handle; X down =
//      502 with a retry line and nothing written. Stored in LAB_STORE `xhandles:v1` under NexusLock, read strictly.
//
// Grading is untouched: a binding adds a "Verified author" mark on read; no call's time, levels or grade moves.

import { json, originAllowed, recoverEthAddress } from "./shared.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { listAllKeys } from "./kvList.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { stampFeedChanged } from "./feedCache.mjs";
import { withLock, LOCK_KEYS, LockBusy } from "./lock.mjs";
import { FX_API, shapeXPost } from "./routes-xpost.mjs";
import { parseXUrl } from "../../app/lib/xCallImport.mjs";
import {
  XHANDLES_KEY, XREAD_RETRY, normalizeHandle, claimCode, xClaimMessage, claimFresh, judgeProof, importedCalls,
  handleRecord, bindHandle, verifiedLeaderboard, verifiedOf,
} from "../../app/lib/xHandle.mjs";

export const FX_USER_API = "https://api.fxtwitter.com/";
export const XHANDLE_INDEX_TTL_S = 300;
const TIMEOUT_MS = 5_000;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const RECORDS_UNREAD = "Couldn’t read the calls right now. Try again in a minute.";

const readLimiter = makeRateLimiter({ limit: 60, windowMs: 60_000 });
const claimIpLimiter = makeRateLimiter({ limit: 6, windowMs: 60_000 });
const claimHandleLimiter = makeRateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};
// decodeURIComponent throws URIError on "%E0%A4%A": a bad path is just not a handle (400 bad_handle).
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
export const CLAIM_BODY_MAX = 4_096;
const SIG_RE = /^0x[0-9a-fA-F]{130}$/;
const isDoc = (v) => !!v && typeof v === "object" && !Array.isArray(v) && (v.handles == null || typeof v.handles === "object");

/** Every public Lab call imported from X, one row per post (xHandle.mjs importedCalls). */
export async function buildImportIndex(env) {
  const keys = await listAllKeys(env.LAB_STORE, "lab:");
  const rows = [];
  for (const k of keys) {
    const raw = await env.LAB_STORE.get(k.name);
    if (!raw) continue;
    let data;
    try { data = JSON.parse(raw); } catch { continue; }
    const wallet = k.name.slice(4);
    for (const t of data?.theses || []) if (t && t.sourcePost && t.isPublic === true) rows.push({ ...t, wallet });
  }
  return importedCalls(rows);
}

/**
 * The shared index, kept 5 min in Cache API under ONE key: /x/handle/:handle and /x/leaderboard both read it, so a
 * handle page and the board are built from the same rows. Throws when the Lab records can't be read.
 */
export async function cachedImportIndex(env, cache, waitUntil) {
  const key = new Request("https://cache.nexus.internal/x/imported/v1");
  let index = null;
  if (cache) {
    try { const hit = await cache.match(key); if (hit) index = await hit.json(); } catch { index = null; }
  }
  if (Array.isArray(index)) return index;
  index = await buildImportIndex(env);
  if (cache) {
    const put = cache.put(key, new Response(JSON.stringify(index), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${XHANDLE_INDEX_TTL_S}` } })).catch(() => {});
    if (waitUntil) waitUntil(put); else await put;
  }
  return index;
}

/** The stored handle bindings, or throws (strict: a failed read is never "nobody verified"). */
export const readBindings = (env) => readJsonStrict(env.LAB_STORE, XHANDLES_KEY, { empty: { handles: {}, log: [] }, isShape: isDoc });

/** fxtwitter's account reply → { via: "bio", handle, text, userId }, or null when off-shape. Pure. */
export function shapeXUser(body) {
  const u = body?.user;
  if (!u || typeof u.screen_name !== "string" || !HANDLE_RE.test(u.screen_name)) return null;
  return { via: "bio", handle: u.screen_name, text: typeof u.description === "string" ? u.description.slice(0, 600) : "", userId: u.id != null ? String(u.id) : null };
}

async function readX(fetchImpl, url, timeoutMs) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "nexus-lab-api" }, signal: AbortSignal.timeout(timeoutMs) });
  } catch { return { unread: true }; }
  if (res.status === 404) return { notFound: true };
  if (!res.ok) return { unread: true };
  let body;
  try { body = await res.json(); } catch { return { unread: true }; }
  if (body?.code === 404 || body?.code === 401) return { notFound: true };
  return { body };
}

/**
 * @returns {Promise<Response|null>} null when the route isn't ours
 */
export async function handleXHandle(parts, request, env, {
  fetchImpl = fetch, cache = defaultCache(), waitUntil, now = Date.now, timeoutMs = TIMEOUT_MS,
  overRead = readLimiter, overClaimIp = claimIpLimiter, overClaimHandle = claimHandleLimiter, lock = withLock,
} = {}) {
  if (parts[0] !== "x" || (parts[1] !== "handle" && parts[1] !== "claim" && parts[1] !== "leaderboard" && parts[1] !== "verified")) return null;
  const origin = request.headers.get("Origin");
  if (origin && !originAllowed(origin)) return json({ error: "origin" }, request, 403);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";

  // GET /x/leaderboard → verified authors only, each on its verified wallet's own slice (xHandle.mjs
  // verifiedLeaderboard). Unreadable bindings = 503, never an empty board.
  if (parts[1] === "leaderboard") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, request, 405);
    if (parts.length !== 2) return json({ error: "not_found" }, request, 404);
    if (overRead(ip)) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);
    let index;
    try { index = await cachedImportIndex(env, cache, waitUntil); } catch { return json({ error: "records_unread", hint: RECORDS_UNREAD }, request, 503); }
    let doc;
    try { doc = await readBindings(env); } catch { return json({ error: "verified_unread", hint: "Couldn’t read which handles are verified right now. Nothing is ranked until it can be." }, request, 503); }
    return json({ ...verifiedLeaderboard(index, doc.handles || {}), builtAt: now() }, request);
  }

  // GET /x/verified/:handle → the binding alone (xHandle.mjs verifiedOf). Cheap on purpose: the import dialog asks it
  // while the trader checks the fields and ignores it when slow.
  if (parts[1] === "verified") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, request, 405);
    const h = parts.length === 3 ? normalizeHandle(safeDecode(parts[2] || "")) : null;
    if (!h) return json({ error: "bad_handle" }, request, 400);
    if (overRead(ip)) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);
    let doc;
    try { doc = await readBindings(env); } catch { return json({ error: "verified_unread" }, request, 503); }
    return json({ handle: h.key, verified: verifiedOf(doc.handles?.[h.key], h.key) }, request);
  }

  if (parts[1] === "handle") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, request, 405);
    const h = parts.length === 3 ? normalizeHandle(safeDecode(parts[2] || "")) : null;
    if (!h) return json({ error: "bad_handle" }, request, 400);
    if (overRead(ip)) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);

    let index;
    try { index = await cachedImportIndex(env, cache, waitUntil); } catch { return json({ error: "records_unread", hint: RECORDS_UNREAD }, request, 503); }
    let binding = null, verifiedUnread = false;
    try { binding = (await readBindings(env)).handles?.[h.key] || null; } catch { verifiedUnread = true; }
    const rec = handleRecord(index, h.key, binding);
    if (!index.some((r) => r.handle === h.key)) rec.display = binding?.display || h.display;
    return json({ ...rec, verifiedUnread, builtAt: now() }, request);
  }

  // ── POST /x/claim ──
  if (request.method !== "POST") return json({ error: "use_post" }, request, 405);
  if (!origin) return json({ error: "origin" }, request, 403);
  let body;
  let rawBody;
  try { rawBody = await request.text(); } catch { return json({ error: "bad_json" }, request, 400); }
  if (rawBody.length > CLAIM_BODY_MAX) return json({ error: "too_large" }, request, 413);
  try { body = JSON.parse(rawBody); } catch { return json({ error: "bad_json" }, request, 400); }
  const h = normalizeHandle(String(body?.handle || ""));
  const wallet = String(body?.wallet || "").toLowerCase();
  const issuedAt = Number(body?.issuedAt);
  const sig = typeof body?.sig === "string" && SIG_RE.test(body.sig) ? body.sig : ""; // anything else = no signature = 401 below
  if (!h) return json({ error: "bad_handle", hint: "That isn’t an X handle." }, request, 400);
  if (!/^0x[0-9a-f]{40}$/.test(wallet)) return json({ error: "evm_only", hint: "Claiming a handle needs an EVM wallet for now." }, request, 400);
  if (overClaimIp(ip)) return json({ error: "rate_limited", hint: "Too many checks. Wait a minute and try again.", retryAfterSec: 60 }, request, 429);
  if (overClaimHandle(h.key)) return json({ error: "rate_limited", hint: `@${h.key} was checked a lot just now. Wait ten minutes and try again.`, retryAfterSec: 600 }, request, 429);
  const t = now();
  if (!claimFresh(issuedAt, t)) return json({ error: "code_expired", hint: "This code is more than a day old. Get a new one." }, request, 400);
  const code = await claimCode(wallet, h.key, issuedAt);
  const signer = code && sig ? recoverEthAddress(xClaimMessage(h.key, wallet, code, issuedAt), sig) : null;
  if (!signer || signer !== wallet) return json({ error: "bad_signature", hint: "The signature doesn’t match this wallet." }, request, 401);

  let proof;
  if (body?.postUrl) {
    const p = parseXUrl(String(body.postUrl));
    if (!p) return json({ error: "bad_post", hint: "That isn’t a link to a post on X." }, request, 400);
    const r = await readX(fetchImpl, FX_API + p.id, timeoutMs);
    if (r.notFound) return json({ error: "post_not_found", hint: "That post can’t be read: deleted, private, or no such post." }, request, 404);
    const post = r.body ? shapeXPost(p.id, r.body) : null;
    if (!post) return json({ error: "unread", hint: XREAD_RETRY }, request, 502);
    proof = { via: "post", handle: post.handle, text: post.text, postedAt: post.postedAt, url: post.url };
  } else {
    const r = await readX(fetchImpl, FX_USER_API + encodeURIComponent(h.key), timeoutMs);
    if (r.notFound) return json({ error: "account_not_found", hint: `No X account @${h.key} could be read.` }, request, 404);
    proof = r.body ? shapeXUser(r.body) : null;
    if (!proof) return json({ error: "unread", hint: XREAD_RETRY }, request, 502);
  }
  const verdict = judgeProof({ handleKey: h.key, code, issuedAt, proof, now: t });
  if (!verdict.ok) return json({ error: verdict.error, hint: verdict.hint }, request, verdict.error === "unread" ? 502 : 422);

  try {
    const binding = await lock(env, LOCK_KEYS.xHandles(), async () => {
      const doc = await readBindings(env);
      const next = bindHandle(doc, { handleKey: h.key, display: proof.handle, wallet, via: proof.via, proofUrl: proof.url || null, userId: proof.userId || null, now: t });
      await env.LAB_STORE.put(XHANDLES_KEY, JSON.stringify(next));
      await stampFeedChanged(env.LAB_STORE); // the verified marks on /feed
      return next.handles[h.key];
    });
    return json({ ok: true, binding }, request);
  } catch (e) {
    if (e instanceof LockBusy) return json({ error: "busy", hint: "Another check is running. Try again in a few seconds." }, request, 409);
    return json({ error: "store_unread", hint: "Couldn’t save the check right now. Nothing was changed. Try again in a minute." }, request, 503);
  }
}
