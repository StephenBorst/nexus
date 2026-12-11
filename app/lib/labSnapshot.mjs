// ── The Lab snapshot (borst 2026-12-11, Live Spine S3, $0): one request for the Lab's slow boards ──────────────────────
// Before: the Strategy Shelf, each read block and the logged-out agent preview each made their own one-shot reads (the
// 382 KB scoreboard, the paper counts, one /signals/paper-judge per read, the live-entry switch, the live agents), never
// refreshed, with no age and no "unread" for most of them. Now one endpoint, GET /lab/snapshot
// (workers/nexus-lab-api/routes-labsnapshot.mjs), serves them as named PARTS, each with its own etag:
//   • the client sends the etags it holds (`?have=board:3f…,counts:9a…`, a query parameter so no CORS preflight);
//   • a part whose etag matches comes back as { unchanged: true } (no body); every part unchanged = 304, no body at all;
//   • a part whose source didn't read comes back as { unread: true, reason } — never an empty list, never dropped. The
//     client keeps the last good data of that part and marks it, as the feed does for a whole board.
// Rules here are shared by the worker and the browser; tested (labSnapshot.test.mjs). Reads only; nothing is graded here.

import { REGIME_WINDOW } from "./regimeWindow.mjs";
import { judgmentNeeded, judgmentFromReply } from "./readBlock.mjs";

export const SNAPSHOT_PATH = "/lab/snapshot";
export const SNAPSHOT_VERSION = 1;
/** Parts the snapshot always serves; `judge.<read>` parts are added for each read whose block needs its judgment. */
export const SNAPSHOT_PARTS = Object.freeze(["board", "counts", "halt", "live"]);
export const JUDGE_PREFIX = "judge.";
/** The Basis × CVD graded exit's axis (pipelineWatch.mjs GRADED_EXIT_AXIS, test-pinned equal): kept whole by slimBoard.
 *  Copied, not imported, so the read block's bundle doesn't carry the watcher. */
export const GRADED_EXIT_AXIS = "basis_x_cvd";
const PART_NAME = /^[a-z0-9_.]{1,80}$/;
const ETAG = /^[0-9a-f]{8,64}$/;
const HAVE_MAX = 64;

/**
 * The scoreboard as the Lab's slow readers use it (the Shelf's rows, the read block, the preview's names): the pipeline
 * rows in full; every axis as its name + label, except the Basis × CVD axis kept whole (the graded-exit and regime-window
 * rows read it); the holdout's regime window; the board's own `asOf`. ~1/10th of the served board. null = not a board.
 */
export function slimBoard(sc) {
  if (!sc || typeof sc !== "object" || !Array.isArray(sc.pipeline?.reads)) return null;
  const keepWhole = new Set([GRADED_EXIT_AXIS, REGIME_WINDOW.axis]);
  const axes = (Array.isArray(sc.axes) ? sc.axes : [])
    .filter((a) => a && typeof a === "object")
    .map((a) => (keepWhole.has(a.name) ? a : { name: a.name, label: a.label }));
  const hold = (Array.isArray(sc.holdout?.axes) ? sc.holdout.axes : [])
    .filter((a) => a && a.name === REGIME_WINDOW.axis)
    .map((a) => ({ name: a.name, regimeWindow: a.regimeWindow ?? null }));
  return { asOf: sc.asOf ?? null, pipeline: sc.pipeline, axes, holdout: { axes: hold }, regimeWindow: sc.regimeWindow ?? null };
}

/**
 * Each part from its source's reply: the data the Lab reads, or null when the reply isn't what that source serves (then
 * the part is unread). Fields that change on every request without the data changing (`asOf` stamped per call) are left
 * out, so an unchanged source keeps its etag.
 */
export const PICK = Object.freeze({
  board: (status, b) => (status === 200 ? slimBoard(b) : null),
  counts: (status, b) => (status === 200 && b && b.runs && typeof b.runs === "object" && !Array.isArray(b.runs) ? { runs: b.runs } : null),
  halt: (status, b) => (status === 200 && b && typeof b.halted === "boolean"
    ? { halted: b.halted, ...(b.halted ? { since: b.since ?? null, reason: b.reason ?? "" } : {}) } : null),
  // The live agents: a count only (the preview prints one line). A reply that names a list it couldn't read is unread.
  live: (status, b) => (status === 200 && b && Number.isFinite(b.count) && !(Array.isArray(b.unread) && b.unread.length) ? { count: b.count } : null),
});

/** A /signals/paper-judge/:read reply as the read block reads it (the 404 "no judgment page" body counts), minus `asOf`. */
export function pickJudge(status, b) {
  const j = judgmentFromReply(status, b);
  if (!j) return null;
  const { asOf, ...rest } = j;
  return rest;
}

/** The reads whose block needs its judgment: the Shelf's rule (judgmentNeeded), from the board and the counts. */
export function judgeReads(board, counts) {
  const reads = Array.isArray(board?.pipeline?.reads) ? board.pipeline.reads : [];
  const runs = counts?.runs || null;
  return reads.filter((r) => r && typeof r.axis === "string" && PART_NAME.test(r.axis) && judgmentNeeded(r, runs ? runs[r.axis] || null : null))
    .map((r) => r.axis);
}

/** The query's `have`: name:etag pairs, comma separated. Malformed pairs are ignored (then that part is sent whole). */
export function parseHave(raw) {
  const out = new Map();
  for (const pair of String(raw || "").split(",").slice(0, HAVE_MAX)) {
    const i = pair.lastIndexOf(":");
    if (i <= 0) continue;
    const name = pair.slice(0, i);
    const etag = pair.slice(i + 1);
    if (PART_NAME.test(name) && ETAG.test(etag)) out.set(name, etag);
  }
  return out;
}

/** A part's etag: sha256 of its data's JSON, first 16 hex characters. */
export async function etagOf(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The reply for a set of parts. `parts`: name → { data } or { unread: true, reason }. Every part is listed: a known etag
 * = { unchanged: true, etag }, an unread part = { unread: true, reason }, else { etag, data }. `notModified` = every part
 * read, every one unchanged, and the client holds exactly these parts (then the route answers 304).
 */
export async function snapshotReply(parts, have = new Map()) {
  const out = {};
  const tags = [];
  let allSame = have.size === Object.keys(parts).length;
  for (const name of Object.keys(parts).sort()) {
    const p = parts[name];
    if (!p || p.unread || p.data == null) {
      out[name] = { unread: true, reason: (p && p.reason) || "didn’t read" };
      allSame = false;
      continue;
    }
    const etag = await etagOf(p.data);
    tags.push(`${name}:${etag}`);
    if (have.get(name) === etag) out[name] = { unchanged: true, etag };
    else { out[name] = { etag, data: p.data }; allSame = false; }
  }
  const etag = await etagOf(tags);
  return { notModified: allSame, etag, body: { v: SNAPSHOT_VERSION, etag, parts: out } };
}

// ── The browser side ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The URL to ask with: the base plus the etags of every part this device holds good data for. */
export function snapshotRequest(base, prev) {
  const have = Object.entries(prev?.parts || {})
    .filter(([, p]) => p && p.data != null && typeof p.etag === "string")
    .map(([name, p]) => `${name}:${p.etag}`);
  if (!have.length) return base;
  return `${base}${base.includes("?") ? "&" : "?"}have=${encodeURIComponent(have.join(","))}`;
}

/**
 * The next snapshot from a reply. 304 = the same object (nothing re-renders but the age). 200 = each part: unchanged →
 * the part this device holds (same object); unread → the held data kept and marked { unread, reason }, or no data;
 * else the new data. Parts the server no longer lists are dropped. null = the reply isn't a snapshot (a failed read:
 * the feed keeps what it had).
 */
export function mergeSnapshot(prev, status, body) {
  if (status === 304) return prev && prev.parts ? prev : null;
  if (status !== 200 || !body || body.v !== SNAPSHOT_VERSION || !body.parts || typeof body.parts !== "object") return null;
  const parts = {};
  for (const [name, p] of Object.entries(body.parts)) {
    const held = prev?.parts?.[name] || null;
    if (!p || typeof p !== "object") continue;
    if (p.unchanged) {
      parts[name] = held && held.data != null && !held.unread ? held : { data: null, unread: true, reason: "lost its copy" };
    } else if (p.unread) {
      parts[name] = held && held.data != null
        ? { ...held, unread: true, reason: p.reason || "didn’t read" }
        : { data: null, unread: true, reason: p.reason || "didn’t read" };
    } else if ("data" in p && p.data != null) {
      parts[name] = { etag: p.etag, data: p.data };
    }
  }
  return { etag: body.etag, parts };
}

/** A whole-snapshot check for the feed: a merged snapshot has its parts. */
export function snapshotOk(s) {
  return !!s && typeof s === "object" && !!s.parts && typeof s.parts === "object";
}

/**
 * One part's data as a component reads it: undefined = the snapshot is still reading, null = this part (or the whole
 * snapshot) is unread with no data held, else the data (possibly an older copy: `partState` says so).
 */
export function partData(snap, name) {
  if (snap === undefined) return undefined;
  if (!snap) return null;
  const p = snap.parts?.[name];
  return p && p.data != null ? p.data : null;
}

/** Whether a part is showing older data because its latest read failed (the screen says so). */
export function partStale(snap, name) {
  const p = snap?.parts?.[name];
  return !!(p && p.unread && p.data != null);
}
