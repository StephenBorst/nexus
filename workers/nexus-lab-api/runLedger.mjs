// ── The permanent trade ledger of every paper bot: the job and the reads (rules app/lib/runLedger.mjs) ──
// Hourly at :44 on the minute cron, before the :47 judge. READS each bot's state (exec's record, never written here) and
// appends closed trades it hasn't stored yet to `pledger:v1:{wallet}:{chunk}` in LAB_STORE (500 rows a chunk, no expiry).
// Since 2026-12-22 it also keeps every person's own paper agent (agent:users, LEDGER_USERS_MAX a run from a rotating cursor),
// so the Agent tab's after-fees line reads a whole record too (paperCostsRead.mjs).
// The first run is the backfill: everything the 50-row windows hold. A full chunk is never written again.
//
// Never drops a row:
//   - every chunk is read strictly before it is written (strictRead.mjs): a failed get is an error, never "empty";
//   - the manifest is written last, so a run cut short is repeated, and a repeated row is skipped by its key;
//   - if the window rolled past rows the ledger never saw (the job was down for 50+ trades), they are read back from
//     exec's hash-chained log (`arena:paper:log:*`); a bot still missing rows is named in `short` and in the log line,
//     and its run page says its breakdown is partial (paperRun.mjs `windowed`).
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, YARDSTICK_IDS } from "../../app/lib/housePaper.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { paperSeqKey } from "../../app/lib/paperLedger.mjs";
import { LEDGER_CHUNK, ledgerChunkKey, ledgerRowKey, newRows, needsLedger, rowsMissing, withLedgerRows } from "../../app/lib/runLedger.mjs";
import { readJsonStrict, readSeriesStrict } from "./strictRead.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { walletsForRun } from "./paperTape.mjs";
import { LOCK_KEYS } from "./lock.mjs";

export const LEDGER_RUN_MINUTE = 44;   // after the :41 tape check, before the :47 judge; not a */5 minute
export const LEDGER_MANIFEST_KEY = "pledger:manifest:v1";
export const LEDGER_HEAL_MAX = 400;    // chain-log rows one run may read back, all bots together
export const LEDGER_USERS_MAX = 200;   // people's own agents one run may look at

const DEFERRED = "repair waits for the next run";
const isDoc = (v) => typeof v === "object" && !Array.isArray(v);
const agentKvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;

/** The house's own bots, looked at in every run: each read's own wallet (code or signed claim), the house, wide-stop and yardstick runs. */
export const ledgerWallets = (claims = {}) => [...new Set([
  ...REGISTERED_READS.map((r) => r.paperWallet), ...Object.values(claims).map((c) => c?.wallet),
  ...Object.values(HOUSE_PAPER_IDS), ...Object.values(HOUSE_PAPER_WIDE_IDS), ...Object.values(YARDSTICK_IDS),
].filter(Boolean).map((w) => String(w).toLowerCase()))];

/** Every stored row of one bot, oldest first. THROWS (SeriesUnread) when a chunk can't be read. */
export async function readLedgerRows(env, wallet, from = 0) {
  const out = [];
  for (let i = from; ; i++) {
    const chunk = await readSeriesStrict(env.LAB_STORE, ledgerChunkKey(wallet, i));
    out.push(...chunk);
    if (chunk.length < LEDGER_CHUNK) return out;
  }
}

/** A bot's state with its whole record. No extra read while the 50-row window still holds all of it.
 *  THROWS (SeriesUnread) when the ledger is needed and can't be read: the caller says so or keeps the window. */
export async function withFullRecord(env, wallet, state) {
  return needsLedger(state) ? withLedgerRows(state, await readLedgerRows(env, wallet)) : state;
}

/** Rows the window no longer holds, from exec's chain log: newest first, back to one the ledger knows. */
async function healFromLog(env, wallet, state, known, budget) {
  const out = [], whole = budget.left === LEDGER_HEAL_MAX;
  const top = Number(state.paper_seq) || 0;
  let seq = top - (state.paper_trades || []).length;
  for (; seq > 0; seq--) {
    // Out of reads: a bot that shared the run waits for the next one. One that had the whole run to itself keeps what it
    // got, and the rows it still lacks are counted in `short`.
    if (budget.left <= 0) { if (whole) break; throw new Error(DEFERRED); }
    budget.left--;
    const e = await readJsonStrict(agentKvOf(env), paperSeqKey(wallet, seq), { isShape: isDoc });
    if (!e?.row) continue;             // a gap in the log stays a gap: counted in `short`, never filled in
    if (known.has(ledgerRowKey(e.row))) break;
    out.push({ ...e.row, from_log: true });
  }
  return out;
}

async function appendWallet(env, wallet, state, mark, budget) {
  // From the last chunk the manifest knows (earlier ones are full and closed).
  let i = Math.floor((mark?.rows || 0) / LEDGER_CHUNK);
  const tail = await readLedgerRows(env, wallet, i);
  // The chunk before too: right after a chunk closes, the window's rows sit in that one.
  const before = i > 0 ? await readSeriesStrict(env.LAB_STORE, ledgerChunkKey(wallet, i - 1)) : [];
  const known = new Set([...before, ...tail].map(ledgerRowKey));
  let add = newRows(state.paper_trades, known);
  const overlaps = add.length < (state.paper_trades || []).length;
  // No row in common with what is stored = rows may have closed unseen (the window rolled past them, or a reset cleared it).
  if (!overlaps && (known.size || needsLedger(state))) {
    const healed = await healFromLog(env, wallet, state, known, budget);
    add = newRows([...healed, ...state.paper_trades], known);
  }
  const rows = [...tail, ...add];
  if (add.length) {
    for (let at = 0; at < rows.length; at += LEDGER_CHUNK, i++) {
      if (at + LEDGER_CHUNK <= tail.length) continue;      // a full chunk already stored as it is
      await env.LAB_STORE.put(ledgerChunkKey(wallet, i), JSON.stringify(rows.slice(at, at + LEDGER_CHUNK)));
    }
  }
  const base = Math.floor((mark?.rows || 0) / LEDGER_CHUNK) * LEDGER_CHUNK;
  return { rows: base + rows.length, added: add.length };
}

/** The hourly job, under a NexusLock lease (lock.mjs lockFor): one writer at a time. */
export async function runLedger(env, { lock } = {}) {
  if (typeof lock !== "function") throw new Error("runLedger needs the NexusLock lease");
  return lock(LOCK_KEYS.runLedger(), async () => {
    const kv = env.LAB_STORE;
    const claims = await readPaperClaims(env);             // throws when unread: a claimed bot is never skipped silently
    const manifest = await readJsonStrict(kv, LEDGER_MANIFEST_KEY, { empty: { v: 1, wallets: {} }, isShape: (v) => isDoc(v) && isDoc(v.wallets) });
    const out = { wallets: 0, added: 0, failed: [], short: [], deferred: [] };
    const next = { ...manifest.wallets };
    let dirty = false;
    const budget = { left: LEDGER_HEAL_MAX };
    const users = await readJsonStrict(agentKvOf(env), "agent:users", { empty: [], isShape: Array.isArray });
    const { wallets, next: cursor } = walletsForRun(ledgerWallets(claims), users, manifest.cursor ?? 0, LEDGER_USERS_MAX);
    for (const w of wallets) {
      try {
        const state = await readJsonStrict(agentKvOf(env), `agent:state:${w}`, { isShape: isDoc });
        const newest = state?.paper_trades?.[0];
        if (!newest) continue;
        out.wallets++;
        const mark = next[w], newestKey = ledgerRowKey(newest);
        if (mark?.newest === newestKey) { if (mark.short) out.short.push(w); continue; } // nothing closed since the last run
        const r = await appendWallet(env, w, state, mark, budget);
        out.added += r.added;
        // Only when the window alone can't prove the record whole: is the ledger?
        const missing = needsLedger(state) ? rowsMissing(state, withLedgerRows(state, await readLedgerRows(env, w)).paper_trades) : 0;
        if (missing) out.short.push(w);
        next[w] = { rows: r.rows, newest: newestKey, ...(missing ? { short: missing } : {}) };
        dirty = true;
      } catch (e) {
        if (e?.message === DEFERRED) { out.deferred.push(w); continue; }
        out.failed.push(`${w.slice(0, 10)}: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
    if (dirty || cursor !== (manifest.cursor ?? 0)) await kv.put(LEDGER_MANIFEST_KEY, JSON.stringify({ v: 1, at: Date.now(), cursor, wallets: next }));
    return { ok: !out.failed.length, ...out };
  });
}
