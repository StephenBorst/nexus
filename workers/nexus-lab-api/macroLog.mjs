// ── The macro release log for the calendar-windows study (docs/research/macro-weekend-prereg.md) ─────────────────────
// Recording only. /intel/calendar keeps a release for 6 hours after it is out, so a study that labels months of events
// needs the releases kept. On the */5 cron this reads the calendar in-process (the regime's own source) and folds each
// HIGH-impact US release that is out into LAB_STORE `study:macro:log:v1`, with the hours the reads covered
// (calendarWindows.foldCalendarRead). An unread calendar adds nothing and covers nothing: those hours stay unlabelled in
// the study, never "out of the window". A log that can't be read is never rewritten (strict read). One run at a time
// (NexusLock). It moves nothing, trades nothing; brain and exec never import it.
import { foldCalendarRead, emptyMacroLog, macroIndex } from "./calendarWindows.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withLock, LOCK_KEYS } from "./lock.mjs";

export const MACRO_LOG_KEY = "study:macro:log:v1";
const isLog = (v) => v && Array.isArray(v.releases) && Array.isArray(v.covered);

/** The five-minute job. deps: dispatch (the worker's own handler, for /intel/calendar), now. */
export async function runMacroLog(env, { dispatch, now = Date.now(), lockOpts } = {}) {
  let reply = null;
  try { const res = await dispatch("/intel/calendar"); reply = res.ok ? await res.json() : null; } catch { reply = null; }
  if (!reply) return { read: false, added: 0 };
  return withLock(env, LOCK_KEYS.macroLog(), async () => {
    const kv = env.LAB_STORE;
    const log = await readJsonStrict(kv, MACRO_LOG_KEY, { empty: emptyMacroLog(), isShape: isLog }); // throws if unread
    const { log: next, changed, added } = foldCalendarRead(log, reply, now);
    if (changed) await kv.put(MACRO_LOG_KEY, JSON.stringify(next));
    return { read: changed, added };
  }, lockOpts ?? { ttlMs: 60_000, waitMs: 0 });
}

/** The log for the scoreboard build: macroIndex, or throws (unread / corrupt). Absent = an empty log (nothing covered). */
export async function readMacroIndex(env) {
  return macroIndex(await readJsonStrict(env.LAB_STORE, MACRO_LOG_KEY, { empty: emptyMacroLog(), isShape: isLog }));
}
