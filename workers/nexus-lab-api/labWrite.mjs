// ── The one way to write a wallet's Lab record ───────────────────────────────────────────────
// Every writer that puts calls into `lab:{address}` (the owner's signed save, the Bankr thesis
// route, the house-call generators) goes through prepareSeal → commit, so a published call is
// rebuilt from the server's registry whoever writes (callLock.mjs). The hourly grader and the
// copy counter only touch server fields on existing calls and write their own way.
import { sealTheses, publishCandidates, REGISTRY_KEY, OWNER_KEY } from "./callLock.mjs";
import { marksForPublishes } from "./publishMark.mjs";
import { readLensBoards, lensesForPublishes } from "./publishLens.mjs";
import { indexPublishedCalls } from "./minuteIndex.mjs";
import { cleanStartedFrom } from "../../app/lib/callLink.mjs";
import { cleanSourcePost } from "../../app/lib/xCallImport.mjs";

export const MAX_NEW_PUBLISHES_PER_SAVE = 25;

/**
 * A call with `startedFrom` kept only when it is a known source id, and `sourcePost` (the X post a call was imported
 * from, xCallImport.mjs) only when it is the exact canonical https://x.com/<handle>/status/<id> link; dropped otherwise.
 * /feed spreads the stored call, so nothing else may ride in either field.
 */
export function withCleanSource(t) {
  if (!t || typeof t !== "object" || !("startedFrom" in t || "sourcePost" in t || "sourceVerified" in t)) return t;
  // sourceVerified is worked out on read (/feed, from the verified X handles), never taken from a client or stored.
  const { startedFrom: rawFrom, sourcePost: rawPost, sourceVerified: _sv, ...rest } = t;
  const out = rest;
  if ("startedFrom" in t) { const v = cleanStartedFrom(rawFrom); if (v) out.startedFrom = v; }
  if ("sourcePost" in t) { const v = cleanSourcePost(rawPost); if (v) out.sourcePost = v; }
  return out;
}
// Owner-index claims for a wallet's LEGACY public calls, made once when its registry is first
// built. Best-effort and capped: each is a KV read + write, and one request can only make so many.
export const MAX_LEGACY_CLAIMS = 150;

/** Claim `callowner:{id}` for legacy ids no wallet has claimed yet (capped; see above). */
export async function claimLegacyOwners(kv, ids, address) {
  await Promise.all(ids.slice(0, MAX_LEGACY_CLAIMS).map(async (id) => {
    if (!(await kv.get(OWNER_KEY(id)))) await kv.put(OWNER_KEY(id), address);
  }));
}

/**
 * Seal one save. Returns { error } when the save can't be taken, else { sealed, commit }:
 * sealed = sealTheses' result (use sealed.theses as the record's calls); commit(record) writes the
 * registry, the owner index and then the record, in that order (a record never holds a published
 * call its registry doesn't).
 * readMark(symbol) → {px, at} | null: the live market price, read once per market for the calls this
 * save publishes (publishMark.mjs readPublishMark in production). Omitted (tests, or a caller that
 * can't wait on Orderly): no marks, and those calls are graded by the posting hour's range.
 */
export async function prepareSeal(env, address, prevTheses, rawIncoming, nowMs, { readMark } = {}) {
  const kv = env.LAB_STORE;
  // Where a call started (callLink.mjs CALL_SOURCES): a known id or nothing. The client says it; the server keeps only an
  // id it knows, and the first publish freezes it with the rest of the call (callLock.mjs), so it can't change later.
  const incomingTheses = Array.isArray(rawIncoming) ? rawIncoming.map(withCleanSource) : rawIncoming;
  const regRaw = await kv.get(REGISTRY_KEY(address));
  const candidates = publishCandidates(incomingTheses, regRaw, prevTheses);
  if (candidates.length > MAX_NEW_PUBLISHES_PER_SAVE) return { error: "too_many_new_publishes" };
  const owners = await Promise.all(candidates.map((id) => kv.get(OWNER_KEY(id))));
  const ownedElsewhere = new Set(candidates.filter((id, i) => owners[i] && owners[i] !== address));
  const fresh = candidates.filter((id) => !ownedElsewhere.has(id));
  const publishMarks = await marksForPublishes(incomingTheses, fresh, readMark);
  // What the smart-money + funding lenses showed at this publish (publishLens.mjs): KV only, best-effort.
  let publishLenses = {};
  if (fresh.length) { try { publishLenses = lensesForPublishes(incomingTheses, fresh, await readLensBoards(env), nowMs); } catch { publishLenses = {}; } }
  const sealed = sealTheses({ prev: prevTheses, incoming: incomingTheses, registry: regRaw, now: nowMs, ownedElsewhere, publishMarks, publishLenses });

  async function commit(record) {
    if (sealed.registryChanged) await kv.put(REGISTRY_KEY(address), JSON.stringify(sealed.registry));
    await Promise.all(sealed.newlyPublished.map((t) => kv.put(OWNER_KEY(t.id), address)));
    // Legacy calls claim their id only if no wallet has: the Lab's old shared cache put the same
    // call in several wallets, and which one it belongs to is the double-count fix's call. The
    // claim only stops a THIRD wallet publishing it anew.
    await claimLegacyOwners(kv, sealed.bootstrapped, address);
    await kv.put(`lab:${address}`, JSON.stringify({ ...record, theses: sealed.theses }));
    // After the record: the minute grader (minuteGrader.mjs) starts watching the calls this save
    // published. Best-effort: the hourly pass re-indexes anything this misses.
    try { await indexPublishedCalls(kv, address, sealed.newlyPublished); }
    catch (e) { console.error("[m1] index at publish", String(e?.message || e)); }
  }
  return { sealed, commit };
}
