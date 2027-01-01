// ── One-at-a-time leases for the paid paths (a Durable Object) ─────────────────────────────────
// KV has no compare-and-set: two requests that read the same value at the same instant both act on
// it. On the paid paths that meant one payment tx could be redeemed twice (claim check, then claim),
// one sim credit could buy two paid runs (read, then write), and one thesis registration could be
// sent to Bankr twice from two isolates. A Durable Object instance runs one request at a time, so a
// lease held there is a real lock: NexusLock = one instance per lock key, holding at most one lease.
//
// withLock(env, key, fn) takes the lease, runs fn, gives it back. The lease expires on its own after
// ttlMs, so a request that dies mid-way can't block the key forever. If the lease is held, it retries
// for up to waitMs, then throws LockBusy. A lock that can't be reached throws too: the paid paths
// treat both as "stop before any money moves".
//
// No NEXUS_LOCK binding (tests, local dev) = fn runs unlocked, exactly the old behaviour.

export const LOCK_KEYS = {
  redeem: (txHash) => `redeem:${String(txHash).toLowerCase()}`,
  simCredits: (wallet) => `simcredits:${String(wallet).toLowerCase()}`,
  simCap: (dayKey) => `simcap:${dayKey}`,
  thesisReg: (pendingKey) => `thesisreg:${pendingKey}`,
  // Not a paid path: the Arena operator map is one KV value, and a lost write would silently
  // un-group a wallet (the survivorship hole the groups exist to close).
  arenaOperators: () => "arena:operators",
  // Hosted AI's per-wallet, per-model daily counter (ai:usage:…): our spend. Two calls at once
  // could both read N, both pass the cap, and both write N+1.
  aiUsage: (usageKey) => `aiusage:${usageKey}`,
  // Spot ledger (spotLedger.mjs): one day's totals, and one reported fill (book it once).
  spotDay: (day) => `spotday:${day}`,
  spotFill: (route, id) => `spotfill:${route}:${id}`,
  // Orders from chat: one trade once (tradeRun.mjs), and one change at a time to a position's stops (exitRun.mjs).
  exits: (wallet, symbol) => `exits:${String(wallet).toLowerCase()}:${symbol}`,
  // Auth v2 keys (routes-key.mjs): begin / complete / remove for one wallet, one at a time, so two
  // completes can't both store a key or both use one pending record.
  v2Key: (wallet) => `v2key:${String(wallet).toLowerCase()}`,
  // The minute grader (minuteGrader.mjs): one run at a time, so a fill or a grade is announced once.
  minuteGrade: () => "minutegrade:run",
  // Paper-wallet claims (routes-paperclaim.mjs): one KV value for every read; first registration wins, so two
  // signed claims at once must not both read "no wallet yet" and both write.
  paperClaims: () => "pipeline:paperwallets",
  // Desks (routes-desks.mjs): create / join / leave read and rewrite a desk record and the member's pointer; two at
  // once could drop a member or seat a wallet in two desks.
  desks: () => "desks",
  // Live plan signatures (routes-planSign.mjs): one KV value, each page signed once.
  planSigs: () => "pipeline:plansigs",
  // The weekly scorecard (weeklyScorecard.mjs): one week is written once; two cron runs at once mustn't both write it.
  proofWeekly: (week) => `proofweekly:${week}`,
  // Sealed reads (routes-sealed.mjs): one fire at a time per read, so a retry can't post the same call twice.
  sealedFire: (name) => `sealedfire:${name}`,
  readHouse: (axis) => `readhouse:${axis}`,
  // Macro releases (macroResolve.mjs): one resolver run at a time, so a record is created and filled once.
  macroResolve: () => "macro:resolve",
  // Market regime stamps (regime.mjs): one stamper at a time, so a stamp is written once.
  regimeStamps: () => "regime:stamps",
  // The calendar-windows study's macro release log (macroLog.mjs): one writer at a time, so a release is logged once.
  macroLog: () => "study:macro:log",
  // Autopsies (autopsyJob.mjs): one read's autopsy is written once; the shadow candidate list is one KV value that only grows.
  autopsy: (axis) => `autopsy:${axis}`,
  shadowCandidates: () => "shadow:candidates",
  shadowFinal: (id) => `shadow:final:${id}`, // a closed candidate's numbers, frozen once (shadowCount.mjs)
  // The hourly history archive (histArchive.mjs): one writer at a time over its chunks and manifest.
  histArchive: () => "histarc:run",
  // The paper bots' permanent trade ledger (runLedger.mjs): one writer at a time over its chunks and manifest.
  runLedger: () => "pledger:run",
  // The OKX open-interest recorder (okxOi.mjs): one writer at a time over its series and state.
  okxOi: () => "okxoi:run",
  // The OKX taker-flow recorder (okxTaker.mjs): one writer at a time over its series and state.
  okxTaker: () => "okxtaker:run",
  // The OKX liquidation recorder (okxLiq.mjs): one writer at a time over its series and state.
  okxLiq: () => "okxliq:run",
  // The global positioning recorder (globalPositioning.mjs): one writer at a time over its series and state.
  globalPositioning: () => "gpos:run",
  // The Orderly wallet-concentration recorder (orderlyCrowd.mjs): one writer at a time over its series and state.
  orderlyCrowd: () => "orpos:run",
  // What each closed paper trade would have lost to slippage (paperBooks.mjs): one writer at a time over its costs.
  paperBooks: () => "pbook:run",
  // Hyperliquid's funding history (hlFundingHistory.mjs): its own lease, so the backfill never holds up the hourly reading.
  hlFunding: () => "gpos:hlfund:run",
  // Verified X handles (routes-xhandle.mjs): one KV value for every handle; two claims at once mustn't drop one.
  xHandles: () => "xhandles",
  // The agent's live orders (nexus-agent-exec, holdLease below): one tick at a time per wallet, and one order per id.
  agentLive: (wallet) => `agentlive:${String(wallet).toLowerCase()}`,
  // The minute's paper pass (nexus-agent-exec passes.mjs): claimed by one run, its own schedule's or the live one's.
  agentPaperPass: () => "agentpaper:pass",
  agentOrder: (cid) => `agentorder:${cid}`,
  // Price alerts (priceWatch.mjs): one run at a time, and each alert claimed once, so it is never sent twice.
  priceWatch: () => "palert:run",
  // One writer at a time on a wallet's saved calls (labWrite.mjs withLabRecord): the owner's save, both call checkers, the
  // copy count and the duplicate marks all rewrite the same record.
  labRecord: (wallet) => `labrecord:${String(wallet).toLowerCase()}`,
  // Settling calls (settlement.mjs, grading.mjs, resolutions.mjs): one hourly pass at a time, each result told once, and one
  // writer on the public feed of results.
  settlePass: () => "settle:pass",
  callSent: (wallet, id, kind) => `callsent:${String(wallet).toLowerCase()}:${id}:${kind}`,
  resolvedFeed: () => "resolved:feed",
  // Moves of starred wallets (walletWatch.mjs): one run at a time, and each note claimed once.
  walletWatch: () => "walletwatch:run",
  walletMove: (wallet, id) => `walletmove:${String(wallet).toLowerCase()}:${id}`,
  priceAlert: (wallet, id) => `palert:fire:${String(wallet).toLowerCase()}:${id}`,
  // A trade from chat (tradeRun.mjs): the same trade is sent once; the lease outlives the request so a retry only looks it up.
  trade: (id) => `trade:${id}`,
};

const MAX_TTL_MS = 10 * 60 * 1000;

/**
 * The lease rule, pure. `cur` = the stored lease or null.
 * acquire: free, expired, or already ours → take it for ttlMs. Held by someone else → refuse.
 * release: only the owner's release clears it.
 * @returns {{ ok: boolean, next: {owner:string, until:number} | null | undefined }} next=undefined → leave storage as is
 */
export function leaseDecision(cur, op, owner, now, ttlMs) {
  if (op === "acquire") {
    if (cur && cur.until > now && cur.owner !== owner) return { ok: false, until: cur.until, next: undefined };
    const ttl = Math.min(Math.max(Number(ttlMs) || 0, 1000), MAX_TTL_MS);
    return { ok: true, next: { owner, until: now + ttl } };
  }
  if (op === "release") {
    return { ok: true, next: cur && cur.owner === owner ? null : undefined };
  }
  return { ok: false, next: undefined };
}

export class NexusLock {
  constructor(state) { this.storage = state.storage; }

  async fetch(request) {
    const u = new URL(request.url);
    const op = u.pathname.replace(/^\//, "");
    // A mark beside the lease (a KILL, below): one time, set, read or cleared, whoever holds the lease.
    if (op === "mark") await this.storage.put("mark", Date.now());
    if (op === "unmark") await this.storage.delete("mark");
    if (op === "mark" || op === "unmark" || op === "marked") return Response.json({ ok: true, at: (await this.storage.get("mark")) ?? null });
    const owner = u.searchParams.get("owner") || "";
    if (!owner || (op !== "acquire" && op !== "release")) return Response.json({ ok: false, error: "bad lock request" }, { status: 400 });
    // Only storage awaits between the read and the write: the object's input gate keeps a second
    // request from running in between, so the read-decide-write is atomic.
    const cur = (await this.storage.get("lease")) || null;
    const d = leaseDecision(cur, op, owner, Date.now(), Number(u.searchParams.get("ttl")));
    if (d.next === null) await this.storage.delete("lease");
    else if (d.next) await this.storage.put("lease", d.next);
    return Response.json({ ok: d.ok, until: d.until ?? null });
  }
}

export class LockBusy extends Error {
  constructor(key) { super(`busy: ${key}`); this.name = "LockBusy"; this.key = key; }
}

/** The lock couldn't be reached or answered badly. Thrown before fn runs, so nothing has happened. */
export class LockError extends Error {
  constructor(msg) { super(msg); this.name = "LockError"; }
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run fn holding the lease on `key`.
 * @param {{ NEXUS_LOCK?: any }} env
 * @param {string} key
 * @param {() => Promise<T>} fn
 * @param {{ ttlMs?: number, waitMs?: number, stepMs?: number, sleep?: (ms:number)=>Promise<void>, clock?: ()=>number }} [o]
 * @returns {Promise<T>}
 * @template T
 */
export async function withLock(env, key, fn, { ttlMs = 30_000, waitMs = 3_000, stepMs = 100, sleep = realSleep, clock = Date.now } = {}) {
  const ns = env && env.NEXUS_LOCK;
  if (!ns) return fn();
  const stub = ns.get(ns.idFromName(key));
  const owner = crypto.randomUUID();
  const call = async (op) => {
    const res = await stub.fetch(`https://lock/${op}?owner=${owner}&ttl=${ttlMs}`);
    const j = await res.json().catch(() => null);
    if (!res.ok || !j) throw new LockError(`lock ${op} failed (${res.status})`);
    return j;
  };
  const deadline = clock() + waitMs;
  for (;;) {
    let got;
    try { got = await call("acquire"); } catch (e) { throw e instanceof LockError ? e : new LockError(String(e?.message || e)); }
    if (got.ok) break;
    if (clock() >= deadline) throw new LockBusy(key);
    await sleep(stepMs);
  }
  try {
    return await fn();
  } finally {
    // The lease runs out on its own; a failed release only delays the next caller until then.
    try { await call("release"); } catch { console.error("[lock] release failed", key); }
  }
}

/**
 * Claim `key` once for ttlMs (≤ 10 min) and never release it: true the first time, false while that
 * claim stands. "Announce once" across overlapping cron runs, where KV (eventually consistent) can't
 * tell a run what the last one did (the minute grader's fill + grade alerts). No binding, or the lock
 * unreachable = true: fail open, a rare duplicate alert beats a lost one.
 */
export async function claimOnce(env, key, ttlMs = MAX_TTL_MS) {
  const ns = env && env.NEXUS_LOCK;
  if (!ns) return true;
  try {
    const res = await ns.get(ns.idFromName(key)).fetch(`https://lock/acquire?owner=${crypto.randomUUID()}&ttl=${ttlMs}`);
    const j = await res.json().catch(() => null);
    return !res.ok || !j ? true : j.ok === true;
  } catch { return true; }
}

/**
 * Take the lease on `key` without waiting, for a live order (nexus-agent-exec): null = someone else holds it.
 * FAILS CLOSED, unlike withLock and claimOnce: no binding, or a lock that doesn't answer, throws LockError, so no order
 * is ever sent without the lock.
 * `renew` starts the lease's time again; false = it ran out and someone else has it now.
 * @returns {Promise<null | { release: () => Promise<void>, renew: () => Promise<boolean> }>}
 */
export async function holdLease(env, key, ttlMs) {
  const ns = env && env.NEXUS_LOCK;
  if (!ns) throw new LockError("no lock binding");
  const owner = crypto.randomUUID();
  const call = async (op) => {
    let res;
    try { res = await ns.get(ns.idFromName(key)).fetch(`https://lock/${op}?owner=${owner}&ttl=${ttlMs}`); }
    catch (e) { throw new LockError(String(e?.message || e)); }
    const j = await res.json().catch(() => null);
    if (!res.ok || !j) throw new LockError(`lock ${op} failed (${res.status})`);
    return j;
  };
  if (!(await call("acquire")).ok) return null;
  return {
    release: async () => { try { await call("release"); } catch { console.error("[lock] release failed", key); } },
    renew: async () => (await call("acquire")).ok === true,
  };
}

// ── A KILL, where the running tick can see it (borst 2026-12-27) ──
// The flag that counts is agent:kill:{addr} in KV: it stays until the agent is flat. But KV answers "nothing there" from a copy up
// to a minute old, so a tick already under way, and often the next one too, can't see a KILL written since. This object is never
// behind. The mark lives beside the wallet's own lease (LOCK_KEYS.agentLive), and only says it sooner.
const MARK_TIMEOUT_MS = 2_000; // a tick mustn't hang on the question
async function markCall(env, key, op) {
  const ns = env && env.NEXUS_LOCK;
  if (!ns) throw new LockError("no lock binding");
  const res = await ns.get(ns.idFromName(key)).fetch(`https://lock/${op}`, { signal: AbortSignal.timeout(MARK_TIMEOUT_MS) });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j) throw new LockError(`lock ${op} failed (${res.status})`);
  return Number(j.at) || null;
}
/** Each throws when the lock can't be reached. markedAt: when it was set, or null. */
export const setMark = (env, key) => markCall(env, key, "mark");
export const markedAt = (env, key) => markCall(env, key, "marked");
export const clearMark = (env, key) => markCall(env, key, "unmark");

/** A `lock(key, fn)` for the payGuards helpers, bound to this env. */
export const lockFor = (env, opts) => (key, fn) => withLock(env, key, fn, opts);
