// GET /lab/snapshot — the Lab's slow boards in ONE request (borst 2026-12-11, Live Spine S3, $0; rules
// app/lib/labSnapshot.mjs, tested). Parts, each read through this worker's own handler in-process (no network hop, each
// source keeps its own cache and logic):
//   board  = /intel/axis-backtest, slimmed to what the Shelf, the read block and the agent preview read
//   counts = /signals/paper-counts        halt = /ops/halt        live = /agents/live (a count)
//   judge.<read> = /signals/paper-judge/<read>, for each read whose block needs its judgment
// The client sends the etags it holds (`?have=name:etag,…`): a matching part comes back { unchanged }, every part
// unchanged = 304 with no body. A part whose source failed, timed out or answered something else is { unread, reason }:
// never an empty list, never dropped. Good reads are kept in Cloudflare's free per-location cache (the Cache API) for
// a short while, so many viewers share one read and a slow source (a live paper judgment can take seconds) fills the
// cache for the next request even when this one gave up waiting. A failed read is never cached. Read-only.

import { cors } from "./shared.mjs";
import {
  SNAPSHOT_PARTS, PICK, pickJudge, judgeReads, parseHave, snapshotReply, JUDGE_PREFIX,
} from "../../app/lib/labSnapshot.mjs";

export const SNAPSHOT_SOURCES = Object.freeze({
  board: "/intel/axis-backtest",
  counts: "/signals/paper-counts",
  halt: "/ops/halt",
  live: "/agents/live",
});
/** How long a GOOD read of each part is shared from the per-location cache, in seconds. */
export const PART_TTL_S = Object.freeze({ board: 60, counts: 60, halt: 30, live: 60, judge: 300 });
export const SOURCE_TIMEOUT_MS = 8_000;
/** At most this many judgment parts (a bound on the work one request can start). */
export const JUDGE_MAX = 12;
const CACHE_BASE = "https://og.nexustradinglabs.com/__lab-snapshot/v1/";

const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};

/** One part: from the cache, else through the worker's own handler (bounded by a timeout). Never throws. */
export async function readPart(name, path, pick, { dispatch, cache, waitUntil, timeoutMs = SOURCE_TIMEOUT_MS, ttlS = 60 }) {
  const key = CACHE_BASE + name;
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const c = await hit.json();
        if (c && c.data != null) return { data: c.data };
      }
    } catch { /* the cache is best-effort: read the source */ }
  }
  const work = (async () => {
    const res = await dispatch(path);
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    const data = pick(res.status, body);
    if (data == null) return { unread: true, reason: res.ok ? "answered with something unexpected" : `answered ${res.status}` };
    if (cache) {
      try {
        await cache.put(key, new Response(JSON.stringify({ data }), {
          headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${ttlS}` },
        }));
      } catch { /* best-effort */ }
    }
    return { data };
  })().catch(() => ({ unread: true, reason: "didn’t answer" }));
  // a slow source keeps going after we stop waiting, so its good read is cached for the next request
  if (waitUntil) { try { waitUntil(work); } catch { /* no context */ } }
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ unread: true, reason: "too slow this time" }), timeoutMs); });
  try { return await Promise.race([work, timeout]); } finally { clearTimeout(timer); }
}

/**
 * @param {string[]} parts
 * @param {Request} request
 * @param {object} env
 * @param {{ dispatch: (path: string) => Promise<Response>, cache?: any, waitUntil?: (p: Promise<unknown>) => void,
 *           timeoutMs?: number }} deps
 * @returns {Promise<Response|null>} null when the route isn't ours
 */
export async function handleLabSnapshot(parts, request, env, { dispatch, cache = defaultCache(), waitUntil, timeoutMs = SOURCE_TIMEOUT_MS }) {
  if (!(parts[0] === "lab" && parts[1] === "snapshot" && parts.length === 2)) return null;
  const headers = { ...cors(request), "Cache-Control": "no-store" };
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405, headers: { ...headers, "Content-Type": "application/json" } });
  }
  const have = parseHave(new URL(request.url).searchParams.get("have"));
  const deps = { dispatch, cache, waitUntil, timeoutMs };

  const base = await Promise.all(SNAPSHOT_PARTS.map((n) => readPart(n, SNAPSHOT_SOURCES[n], PICK[n], { ...deps, ttlS: PART_TTL_S[n] })));
  const out = Object.fromEntries(SNAPSHOT_PARTS.map((n, i) => [n, base[i]]));

  // The reads whose block needs its judgment, from the board + counts just read. With the board unread, the judgments
  // this device already holds are still read (and said unread if they fail), never dropped because the board failed.
  const axes = out.board.data
    ? judgeReads(out.board.data, out.counts.data)
    : [...have.keys()].filter((n) => n.startsWith(JUDGE_PREFIX)).map((n) => n.slice(JUDGE_PREFIX.length));
  const judged = await Promise.all(axes.slice(0, JUDGE_MAX).map((axis) =>
    readPart(JUDGE_PREFIX + axis, `/signals/paper-judge/${encodeURIComponent(axis)}`, pickJudge, { ...deps, ttlS: PART_TTL_S.judge })));
  axes.slice(0, JUDGE_MAX).forEach((axis, i) => { out[JUDGE_PREFIX + axis] = judged[i]; });

  const reply = await snapshotReply(out, have);
  const tagged = { ...headers, ETag: `"${reply.etag}"` };
  if (reply.notModified) return new Response(null, { status: 304, headers: tagged });
  return new Response(JSON.stringify(reply.body), { status: 200, headers: { ...tagged, "Content-Type": "application/json" } });
}
