// ── Settled events never change silently (retention fix, borst 2026-12-22) ───────────────────────────────
// The tripwire beside histArchive.mjs. On every scoreboard rebuild, each registered read's SETTLED events since
// registration (coin, side, hour, R; older than SETTLED_MS, so their 168h window is over) are hashed and compared with
// what the last rebuild stored over the SAME span. Equal = the span moves forward. Different = the change is kept on the
// record (`changes`, newest first), served as `history.changes` and sent to the owner, whatever caused it: lost rows, a
// rewritten row or a code change. It re-baselines after recording, so one cause is one alert. It moves no stage or grade.
import { contractOfRead } from "../../app/lib/readExit.mjs";
import { AXES, eventsWithR } from "./axisbt.mjs";
import { readJsonStrict } from "./strictRead.mjs";

export const LEDGER_KEY = "history:ledger:v1"; // LAB_STORE
export const SETTLED_MS = 10 * 86400_000;      // 168h window + 3 days for late rows
export const MAX_CHANGES = 100;
const H = 3600_000;

const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** One read's settled events in [fromMs, until] as a count + hash. */
export async function digestEvents(events, fromMs, until) {
  const lines = events.filter((e) => e.t >= fromMs && e.t <= until)
    .map((e) => `${e.coin}|${e.side}|${Math.round(e.t / H)}|${e.r == null ? "-" : e.r.toFixed(4)}`).sort();
  return { n: lines.length, hash: await sha(lines.join("\n")) };
}

/**
 * Pure step: the stored ledger + this build's events → the next ledger.
 * @param {object|null} prev @param {{id:string, fromMs:number, events:object[]}[]} rows
 */
export async function nextLedger(prev, rows, now) {
  const until = now - SETTLED_MS;
  const reads = { ...(prev?.reads || {}) }, found = [];
  for (const { id, fromMs, events } of rows) {
    const old = reads[id];
    if (old) {
      const again = await digestEvents(events, fromMs, old.until);
      if (again.n !== old.n || again.hash !== old.hash) found.push({ id, at: new Date(now).toISOString(), until: new Date(old.until).toISOString(), was: old.n, now: again.n });
    }
    const upTo = Math.max(until, old?.until ?? 0); // the span never shrinks
    reads[id] = { until: upTo, ...(await digestEvents(events, fromMs, upTo)) };
  }
  return { reads, changes: [...found, ...(prev?.changes || [])].slice(0, MAX_CHANGES), found };
}

/** Every registered read's events on one line of the board, through the scorecard's own cached run. */
export function ledgerRows(registered, sets, ctxSets, line) {
  return registered.flatMap(({ axis, fromMs }) => {
    const gen = AXES.find((a) => a.name === axis)?.gen;
    return gen ? [{ id: `${axis}:${line}`, fromMs, events: eventsWithR(sets, gen, ctxSets, contractOfRead(axis)) }] : [];
  });
}

/** Check, store, and return what the board serves. An unreadable ledger throws: never re-baselined over a failed read. */
export async function checkHistory(kv, rows, now = Date.now()) {
  const prev = await readJsonStrict(kv, LEDGER_KEY, { empty: null, isShape: (v) => !!v && typeof v === "object" && !!v.reads && Array.isArray(v.changes) });
  const { found, ...next } = await nextLedger(prev, rows, now);
  await kv.put(LEDGER_KEY, JSON.stringify(next));
  if (found.length) console.error(`[history] SETTLED EVENTS CHANGED: ${JSON.stringify(found)}`);
  return { reads: rows.length, settledUntil: new Date(now - SETTLED_MS).toISOString(), changes: next.changes };
}

const ALERT_DAYS = 7;
/** The owner digest's items: one per change for a week, or one when the check itself couldn't run. */
export function historyItems(history, now = Date.now()) {
  if (!history) return [];
  if (history.error) return [{ key: "history:unread", text: `The scoreboard couldn't check its settled events against the last build (${history.error}). Records are served, unchecked.` }];
  return (history.changes || []).filter((c) => now - Date.parse(c.at) < ALERT_DAYS * 86400_000).map((c) => {
    const [axis, line] = c.id.split(":");
    return { key: `history:${c.id}:${c.at}`, text: `${axis} (${line} coins): events already settled by ${c.until.slice(0, 10)} changed between two scoreboard builds, ${c.was} → ${c.now}${c.was === c.now ? " (same count, different events or results)" : ""}. Expected only after a logged measurement change; otherwise history was lost or rewritten. Check before trusting its record.` };
  });
}

// The hourly rebuild has 15 min of CPU (its own cron), but one started by a visitor's request stops at 30 s.
export const SLOW_BUILD_MS = 20_000;
export const BUILD_MS_KEY = "ops:scoreboard:ms";
/**
 * History only grows now, so the rebuild gets slower. Say so well before it matters. `took` = { ms, loadMs } as the cron
 * stores it (a bare number before 2026-12-22): time on the clock from start to stored, NOT CPU, which a Worker can't read.
 */
export function slowBuildItems(took) {
  const { ms, loadMs } = took && typeof took === "object" ? took : { ms: took };
  if (!(Number(ms) >= SLOW_BUILD_MS)) return [];
  const s = (x) => Math.round(x / 1000);
  const split = Number.isFinite(loadMs) ? ` (${s(loadMs)} s reading history, ${s(ms - loadMs)} s measuring and storing)` : "";
  return [{ key: "scoreboard:slow", text: `The scoreboard rebuild took ${s(ms)} s on the clock${split}. The hourly run has 15 min of CPU, so the board keeps updating, but a rebuild started by a visitor stops at 30 s of CPU. It grows as history is kept: make the build cheaper.` }];
}
