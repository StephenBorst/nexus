// ── The calendar-windows study, wired to the scoreboard (docs/research/macro-weekend-prereg.md, signed 2026-12-13) ────────────────
// Pure. Takes the events the stress + trend studies already built this rebuild (trendStudy.studyEventsFor: the same 13
// reads, so nothing is built twice), the macro release log (macroLog.readMacroIndex) and the time, runs the judge
// (calendarGrading.mjs) and returns what the scoreboard serves as `calendarStudy`. Measurement only: it fires nothing,
// blocks nothing, writes nothing. Brain and exec never import it; no agent config reads it.
import { CALENDAR_STUDY, uncoveredSpans } from "./calendarWindows.mjs";
import { judgeCalendarStudy } from "./calendarGrading.mjs";

export const CALENDAR_DOC = "docs/research/macro-weekend-prereg.md";

const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);
const isoRow = (r) => ({ ...r, cutoffT: iso(r.cutoffT), judgedAt: iso(r.judgedAt) });

const H = 3_600_000;
/**
 * The release log's health, from the index the build already read (no KV): when it started and last read, the releases
 * in the study, and every stretch since the study start (up to the last read) that it never covered (`gaps`, with their
 * hours). A gap is permanent: those hours' events stay UNLABELLED. The open tail since `lastRead` is not a gap yet; the
 * daily watcher judges its age (pipelineWatch.mjs). Before the study starts there is nothing to report.
 */
export function macroLogHealth(macroIdx, studyStart, now) {
  const end = Math.min(now, macroIdx.lastRead ?? studyStart);
  const gaps = uncoveredSpans(macroIdx.covered, studyStart, end).map(([a, b]) => ({ from: iso(a), to: iso(b), hours: Math.round(((b - a) / H) * 10) / 10 }));
  return {
    startedAt: iso(macroIdx.startedAt), lastRead: iso(macroIdx.lastRead),
    releasesInStudy: macroIdx.ats.filter((t) => t >= studyStart && t <= now).length,
    gaps, uncoveredHours: Math.round(gaps.reduce((s, g) => s + g.hours, 0) * 10) / 10,
  };
}

/**
 * The study as of `now`.
 * @param {object} a
 * @param {Record<string, {main: {t:number, r:number|null}[]}>} a.events studyEventsFor's output (must hold every study read)
 * @param {Record<string, string>} a.registeredAt read → registeredAt (REGISTERED_READS)
 * @param {{ats:number[], covered:number[][], startedAt:number|null, lastRead:number|null}|null} a.macroIdx null = log unread
 * @param {string|null} [a.macroError] why the log is unread
 */
export function runCalendarStudy({ events, registeredAt, macroIdx, macroError = null, now = Date.now(), study = CALENDAR_STUDY }) {
  for (const name of study.reads) if (!events?.[name]) throw new Error(`events missing for ${name}`);
  const main = Object.fromEntries(study.reads.map((n) => [n, events[n].main.map(({ t, r }) => ({ t, r }))]));
  const j = judgeCalendarStudy({ events: main, registeredAt, macroIdx, at: now, study });
  const studyStart = Date.parse(study.from);
  const macro = j.macro.status === "UNREAD" ? { ...j.macro, error: macroError || j.macro.error } : isoRow(j.macro);
  return {
    name: study.name, doc: CALENDAR_DOC, signature: study.signature,
    from: study.from, limit: study.limit, atLimit: j.atLimit,
    reads: [...study.reads],
    macroLog: macroIdx ? macroLogHealth(macroIdx, studyStart, now) : null,
    macro: {
      window: { beforeMin: study.macro.beforeMin, afterMin: study.macro.afterMin, impact: study.macro.impact },
      minEach: study.macro.minEach, population: study.macro.population,
      ...macro,
    },
    weekend: {
      window: { from: "Fri 21:00 UTC", to: "Sun 21:00 UTC" },
      minEach: study.weekend.minEach, population: study.weekend.population,
      familyComplete: j.weekend.familyComplete,
      reads: Object.fromEntries(Object.entries(j.weekend.reads).map(([n, r]) => [n, isoRow(r)])),
    },
    note: "Do registered reads grade worse on events that land in a macro print window or in weekend hours? Measurement only: neither window is a filter in the agent. A verdict of WORSE_IN_WINDOW licenses at most one reviewed PR proposing an opt-in agent switch; nothing is automatic. Counts are out-of-sample from the study start and each read's own registration; R is the scoreboard's own per-event R, pending until its 168h window is recorded. Verdicts are recorded under the page's Results.",
  };
}
