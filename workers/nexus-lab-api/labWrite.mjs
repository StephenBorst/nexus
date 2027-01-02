// ── The one way to write a wallet's Lab record ───────────────────────────────────────────────
// Every writer that puts calls into `lab:{address}` (the owner's signed save, the Bankr thesis
// route, the house-call generators) goes through prepareSeal → commit, so a published call is
// rebuilt from the server's registry whoever writes (callLock.mjs). The call checkers, the copy counter and the
// duplicate marks only touch server fields on existing calls and write their own way.
//
// EVERY writer of `lab:{address}` works inside withLabRecord (2026-12-27): one at a time per wallet, on a record read there
// and then. A record or registry that can't be read throws (SeriesUnread), and nothing is written: a failed read
// used to pass for an empty record, and the next save then replaced everything the wallet had.
import { sealTheses, publishCandidates, readRegistry, REGISTRY_KEY, OWNER_KEY } from "./callLock.mjs";
import { readJsonStrict, SeriesUnread, putAgain } from "./strictRead.mjs";
import { withLock, LOCK_KEYS, LockBusy, LockError } from "./lock.mjs";
import { marksForPublishes } from "./publishMark.mjs";
import { readLensBoards, lensesForPublishes } from "./publishLens.mjs";
import { indexPublishedCalls } from "./minuteIndex.mjs";
import { publicCalls, stampFeedChanged } from "./feedCache.mjs";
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

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const LAB_KEY = (address) => `lab:${address}`;

/** A wallet's saved record, or null when it has none. Throws SeriesUnread when it can't be read: never "empty". */
export const readLabRecord = (kv, address) => readJsonStrict(kv, LAB_KEY(address), {
  isShape: (v) => isObj(v) && (v.theses === undefined || Array.isArray(v.theses)),
});
/** A wallet's published-calls registry, or null when it has none. Throws when it can't be read or isn't one: rebuilding it over the
 *  stored one would lose every call's real publish time and the price it was published at. */
export const readCallRegistry = (kv, address) => readJsonStrict(kv, REGISTRY_KEY(address), { isShape: (v) => !!readRegistry(v) });

/**
 * Run fn as the only writer of this wallet's record. Busy for 8 s = LockBusy: nothing was written, try again. The lock itself out of
 * reach = run without it, as every write did before it existed: a save matters more than a rare race.
 */
export async function withLabRecord(env, address, fn, { ttlMs = 30_000, waitMs = 8_000 } = {}) {
  try { return await withLock(env, LOCK_KEYS.labRecord(address), fn, { ttlMs, waitMs }); }
  catch (e) {
    if (!(e instanceof LockError)) throw e;
    console.error("[lab] lock out of reach, saving without it:", String(e?.message || e));
    return fn();
  }
}

/** What a route answers when a save or a read of a record couldn't happen: { status, body }, or null for any other error. */
export function labRefusal(e) {
  if (e instanceof LockBusy) return { status: 503, body: { error: "record_busy", hint: "Another save for this wallet is still running. Nothing was changed. Try again in a few seconds." } };
  if (e instanceof SeriesUnread) return { status: 503, body: { error: "record_unread", hint: "Your saved calls couldn't be read just now, so nothing was changed. Try again in a minute." } };
  return null;
}

/**
 * Change server fields on calls already saved, on a fresh copy. `change(theses, record)` edits in place and returns how many it
 * changed; 0 = nothing is written. A wallet with no record = 0.
 */
export async function editLabRecord(env, address, change, opts) {
  return withLabRecord(env, address, async () => {
    const data = await readLabRecord(env.LAB_STORE, address);
    if (!data || !Array.isArray(data.theses)) return 0;
    const n = await change(data.theses, data);
    if (n) await putAgain(env.LAB_STORE, LAB_KEY(address), JSON.stringify(data));
    return n;
  }, opts);
}

/**
 * Seal one save. Returns { error } when the save can't be taken, else { sealed, commit }:
 * sealed = sealTheses' result (use sealed.theses as the record's calls); commit(record) writes the
 * registry, the owner index and then the record, in that order (a record never holds a published
 * call its registry doesn't).
 * commit reads the record and the registry AGAIN, as the wallet's only writer, and seals on those: a result stamped while this save
 * was on its way is kept. `sealed` is updated to what was written.
 * add: true = `rawIncoming` is only the NEW calls (a server writer: an on-chain registration, a sealed read, the house callers). They
 * go on top of whatever the record holds at that moment, so nothing saved meanwhile is lost, and its notes stay as they are.
 * readMark(symbol) → {px, at} | null: the live market price, read once per market for the calls this
 * save publishes (publishMark.mjs readPublishMark in production). Omitted (tests, or a caller that
 * can't wait on Orderly): no marks, and those calls are graded by the posting hour's range.
 */
export async function prepareSeal(env, address, prevTheses, rawIncoming, nowMs, { readMark, add = false } = {}) {
  const kv = env.LAB_STORE;
  // Where a call started (callLink.mjs CALL_SOURCES): a known id or nothing. The client says it; the server keeps only an
  // id it knows, and the first publish freezes it with the rest of the call (callLock.mjs), so it can't change later.
  const incomingTheses = Array.isArray(rawIncoming) ? rawIncoming.map(withCleanSource) : rawIncoming;
  const registryAtStart = await readCallRegistry(kv, address);
  const candidates = publishCandidates(incomingTheses, registryAtStart, prevTheses);
  if (candidates.length > MAX_NEW_PUBLISHES_PER_SAVE) return { error: "too_many_new_publishes" };
  const owners = await Promise.all(candidates.map((id) => kv.get(OWNER_KEY(id))));
  const ownedElsewhere = new Set(candidates.filter((id, i) => owners[i] && owners[i] !== address));
  const fresh = candidates.filter((id) => !ownedElsewhere.has(id));
  const publishMarks = await marksForPublishes(incomingTheses, fresh, readMark);
  // What the smart-money + funding lenses showed at this publish (publishLens.mjs): KV only, best-effort.
  let publishLenses = {};
  if (fresh.length) { try { publishLenses = lensesForPublishes(incomingTheses, fresh, await readLensBoards(env), nowMs); } catch { publishLenses = {}; } }
  const seal = (prev, registry) => {
    const list = Array.isArray(incomingTheses) ? incomingTheses : [];
    // sealTheses writes into the registry it is given: it gets its own copy.
    return sealTheses({ prev, incoming: add ? [...list, ...(Array.isArray(prev) ? prev : [])] : list, registry: registry ? structuredClone(registry) : null, now: nowMs, ownedElsewhere, publishMarks, publishLenses });
  };
  const sealed = seal(prevTheses, registryAtStart);

  async function commit(record) {
    let shown = false;
    await withLabRecord(env, address, async () => {
      const [stored, registryNow] = await Promise.all([readLabRecord(kv, address), readCallRegistry(kv, address)]);
      // A registry only grows: a read that shows fewer calls than the first one is an older copy.
      const registry = (registryNow?.order?.length ?? -1) >= (registryAtStart?.order?.length ?? -1) ? registryNow : registryAtStart;
      const before = publicCalls(stored?.theses); // read before the seal, which may write on these calls
      Object.assign(sealed, seal(stored ? stored.theses || [] : prevTheses, registry));
      if (sealed.registryChanged) await putAgain(kv, REGISTRY_KEY(address), JSON.stringify(sealed.registry));
      await Promise.all(sealed.newlyPublished.map((t) => kv.put(OWNER_KEY(t.id), address)));
      // Legacy calls claim their id only if no wallet has: the Lab's old shared cache put the same
      // call in several wallets, and which one it belongs to is the double-count fix's call. The
      // claim only stops a THIRD wallet publishing it anew.
      await claimLegacyOwners(kv, sealed.bootstrapped, address);
      await putAgain(kv, LAB_KEY(address), JSON.stringify({ ...((add && stored) || record), theses: sealed.theses }));
      shown = publicCalls(sealed.theses) !== before;
    });
    if (shown) await stampFeedChanged(kv); // /feed is read fresh for the next minute, so the poster sees the call at once
    // After the record: the minute grader (minuteGrader.mjs) starts watching the calls this save
    // published. Best-effort: the hourly pass re-indexes anything this misses.
    try { await indexPublishedCalls(kv, address, sealed.newlyPublished); }
    catch (e) { console.error("[m1] index at publish", String(e?.message || e)); }
  }
  return { sealed, commit };
}
