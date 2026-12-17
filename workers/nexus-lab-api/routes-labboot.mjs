// GET /lab/boot — the Lab's first paint in ~2 KB (borst 2026-12-17; rules app/lib/labBoot.mjs, tested). Read by the /lab
// page Function before the app boots (seoGate.mjs gateLabPage, 2.5 s budget) and drawn as a fixed layer until the Lab
// paints. Three parts, each read through this worker's own handler in-process and picked to a pre-written line:
// /intel/regime, /intel/wire (`pipeline`), /intel/table (`hero.views` Active). A part that fails or is slow (2 s) is null
// and named in `unread`, never a 0. Good reads are shared from the per-location Cache API for 60 s (readPart, the same
// helper /lab/snapshot uses); a failed read is never cached. Read-only.

import { cors } from "./shared.mjs";
import { readPart } from "./routes-labsnapshot.mjs";
import { BOOT_SOURCES, BOOT_PARTS, labBootReply } from "../../app/lib/labBoot.mjs";

export const BOOT_SOURCE_TIMEOUT_MS = 2_000;
export const BOOT_TTL_S = 60;

const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};

/**
 * @param {string[]} parts
 * @param {Request} request
 * @param {object} env
 * @param {{ dispatch: (path: string) => Promise<Response>, cache?: any, waitUntil?: (p: Promise<unknown>) => void,
 *           timeoutMs?: number, now?: number }} deps
 * @returns {Promise<Response|null>} null when the route isn't ours
 */
export async function handleLabBoot(parts, request, env, { dispatch, cache = defaultCache(), waitUntil, timeoutMs = BOOT_SOURCE_TIMEOUT_MS, now }) {
  if (!(parts[0] === "lab" && parts[1] === "boot" && parts.length === 2)) return null;
  const headers = { ...cors(request), "Content-Type": "application/json" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405, headers: { ...headers, "Cache-Control": "no-store" } });
  }
  const deps = { dispatch, cache, waitUntil, timeoutMs, ttlS: BOOT_TTL_S };
  const read = await Promise.all(BOOT_PARTS.map((n) => readPart(`boot.${n}`, BOOT_SOURCES[n].path, BOOT_SOURCES[n].pick, deps)));
  const body = labBootReply(Object.fromEntries(BOOT_PARTS.map((n, i) => [n, read[i]])), now ?? Date.now());
  // a reply with something unread is shared for less time, so the next one gets a fresh try sooner
  const maxAge = body.unread.length ? 10 : 30;
  return new Response(request.method === "HEAD" ? null : JSON.stringify(body), { status: 200, headers: { ...headers, "Cache-Control": `public, max-age=${maxAge}` } });
}
