// ── The calendar-windows study's judge (docs/research/macro-weekend-prereg.md, DRAFT, signature pending) ──────────────
// Pure. Takes each study read's events WITH their R already graded by the scoreboard (axisbt eventsWithR: one R, never a
// second one here), the macro release log (calendarWindows.macroIndex) and the time, and returns per arm: status,
// counts, statistic, p-value, Holm (weekend) and verdict. Measurement only: it fires nothing, blocks nothing, writes
// nothing. A verdict is recorded under the page's Results in its own PR; a switch is borst's reviewed PR, and only after
// WORSE_IN_WINDOW. Brain and exec never import it (calendarStudy.test.mjs fails if one does).
//
// Built the way the stress judge (stressGrading.mjs) and the trend judge (trendGrading.mjs) are built, and for the same
// reasons. Where the page leaves a choice to the code, this file makes it once, here, before any outcome exists:
//   1. The statistic is d = mean R OUT − mean R IN. "IN below OUT" = d > 0.
//   2. Macro: a shift k moves the event's time back k hours round the circle [study start, judging time) and reads the
//      logged releases there (stressGrading's circle). An event whose moved-back time the log didn't cover is left out
//      of THAT shift only. k ≥ 7 days both ways round the circle; a span under 14 days is refused.
//      Weekend: a phase k moves the 48-hour block forward k whole hours round the week, k in [24h, 144h] (a day or more
//      from the real block both ways). The week has no study span, so nothing is refused for a short span.
//   3. The PRNG is mulberry32 (stressGrading's, unchanged) with each arm's own seed, pinned by a golden vector. One set
//      of 1,000 draws per judging span (macro) / per arm (weekend), drawn in order.
//   4. p = the share of shifts with |d| at least the real |d| (two-sided, no +1). A shift that leaves a side empty has
//      no difference and is left out of the share (`validShifts`); none valid = REFUSED.
//   5. The judging time is fixed by the data: the 30/30 cutoff event + 168h (the R contract's longest hold), or the
//      limit. Span, shifts and labels stop there, so a later re-run gives the same p. Until then: RIPENING.
//   6. A population waits while any event before its 30/30 cutoff has no R yet (WAITING_ON_PENDING).
//   7. Weekend: Holm across the 13 reads judged at different times, as the trend judge: p ≤ alpha/13 is significant
//      whatever the rest of the family does, p > alpha is not, in between it waits (PENDING_HOLM) until every read is
//      judged or out at the limit. Macro is ONE pooled test at alpha: no family.
//   8. Out-of-sample = after BOTH the study start and the read's own registeredAt.
//   9. At the limit, 20 or more events on BOTH sides = judged as it stands (the trend gate's ruling G1, the stress
//      study's R2); fewer stays NOT_ENOUGH.
//  10. Until the page is signed, a population that would be judged is HELD_UNSIGNED: no test is run, no verdict exists.
// Main card only. The holdout line isn't labelled here (the page says why).
import { CALENDAR_STUDY, weekendLabel, macroLabel } from "./calendarWindows.mjs";
import { mulberry32, holm, R_HOLD_H } from "./stressGrading.mjs";

// Verdict words, factual. Only WORSE_IN_WINDOW licenses anything (one reviewed PR proposing an opt-in agent switch).
export const CALENDAR_VERDICT_LABELS = Object.freeze({
  WORSE_IN_WINDOW: "worse in the window",
  LOWER_STILL_POSITIVE: "lower in the window, still positive",
  NO_DIFFERENCE: "no difference",
  BETTER_IN_WINDOW: "better in the window",
  NOT_ENOUGH: "not enough events",
});

const H = 3_600_000;
const EPS = 1e-12;
const WEEK_H = 168;
const mod = (a, n) => ((a % n) + n) % n;
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** The macro arm's shifts for one judging span, whole hours, each in [7d, spanH − 7d]. */
export function drawMacroShifts(spanH, study = CALENDAR_STUDY) {
  const m = study.macro;
  const minH = m.minShiftDays * 24;
  if (!Number.isInteger(spanH) || spanH < 2 * minH) return { ok: false, error: "span_too_short" };
  const rnd = mulberry32(m.seed);
  const width = spanH - 2 * minH + 1;
  return { ok: true, spanH, shiftsH: Array.from({ length: m.shifts }, () => minH + Math.floor(rnd() * width)) };
}

/** The weekend arm's phases, whole hours in [minPhaseH, 168 − minPhaseH]. */
export function drawWeekendPhases(study = CALENDAR_STUDY) {
  const w = study.weekend;
  const rnd = mulberry32(w.seed);
  const width = WEEK_H - 2 * w.minPhaseH + 1;
  return Array.from({ length: w.shifts }, () => w.minPhaseH + Math.floor(rnd() * width));
}

/** The macro label with the event moved back k hours round [startMs, startMs + spanH). */
export function shiftedMacroLabel(t, kH, startMs, spanH, idx) {
  const span = spanH * H;
  return macroLabel(startMs + mod(t - startMs - kH * H, span), idx);
}

/** d = mean R OUT − mean R IN, or null if a side is empty. */
const diff = (inR, outR) => (inR.length && outR.length ? mean(outR) - mean(inR) : null);

/** d and the shift p for one population of labelled, resolved events ({ t, r, label }); labelAt(e, k) relabels. */
export function windowShiftTest(pop, shifts, labelAt) {
  const inR = pop.filter((e) => e.label === "IN").map((e) => e.r);
  const outR = pop.filter((e) => e.label === "OUT").map((e) => e.r);
  const d = diff(inR, outR);
  if (d == null) return { d: null, p: null, meanIn: null, meanOut: null, validShifts: 0 };
  let extreme = 0, valid = 0;
  for (const k of shifts) {
    const ii = [], oo = [];
    for (const e of pop) { const l = labelAt(e, k); if (l === "IN") ii.push(e.r); else if (l === "OUT") oo.push(e.r); }
    const dk = diff(ii, oo);
    if (dk == null) continue;
    valid++;
    if (Math.abs(dk) >= Math.abs(d) - EPS) extreme++;
  }
  return { d, p: valid ? extreme / valid : null, validShifts: valid, meanIn: mean(inR), meanOut: mean(outR) };
}

/**
 * A population: events (already out-of-sample, inside [.., endMs)) labelled, and the first time-ordered prefix reaching
 * minEach IN and minEach OUT (resolved, labelled events only).
 */
export function windowPopulation(events, labelOf, { endMs, minEach }) {
  const evs = (events || [])
    .filter((e) => Number.isFinite(e?.t) && e.t < endMs)
    .map((e) => ({ ...e, r: e.r == null ? null : Number(e.r) }))
    .filter((e) => e.r === null || Number.isFinite(e.r))
    .sort((x, y) => x.t - y.t || String(x.read ?? "").localeCompare(String(y.read ?? "")))
    .map((e) => ({ ...e, label: labelOf(e.t) ?? "UNLABELLED" }));
  const counts = { IN: 0, OUT: 0, UNLABELLED: 0, pending: 0 };
  let cutoff = -1, nI = 0, nO = 0;
  evs.forEach((e, i) => {
    if (e.r === null) { counts.pending++; return; }
    counts[e.label]++;
    if (cutoff < 0) {
      if (e.label === "IN") nI++;
      if (e.label === "OUT") nO++;
      if (nI >= minEach && nO >= minEach) cutoff = i;
    }
  });
  const keep = (e) => e.r !== null && e.label !== "UNLABELLED";
  return {
    counts,
    reached: cutoff >= 0,
    cutoffT: cutoff >= 0 ? evs[cutoff].t : null,
    pendingBeforeCutoff: cutoff >= 0 && evs.slice(0, cutoff).some((e) => e.r === null),
    prefix: cutoff >= 0 ? evs.slice(0, cutoff + 1).filter(keep) : null,
    all: evs.filter(keep),
    anyPending: counts.pending > 0,
  };
}

/** Out-of-sample events of one read: after the study start AND its registration. Missing registration = null. */
function oosEvents(list, regIso, studyStart) {
  const reg = Date.parse(regIso ?? "");
  if (!Number.isFinite(reg)) return null;
  const from = Math.max(studyStart, reg);
  return (list || []).filter((e) => Number.isFinite(e?.t) && e.t >= from);
}

/**
 * Status for one population at `at`; when it is ready, runs `test(pop, judgeEnd)`.
 * Returns the row (no verdict: the caller sets significance).
 */
function judgePopulation(pop, { at, limitMs, arm, signed, test }) {
  const row = { status: "ACCRUING", counts: pop.counts, cutoffT: pop.cutoffT, judgedAt: null, d: null, p: null, meanIn: null, meanOut: null, verdict: null, final: false };
  let judged = null, judgeEnd = null;
  if (pop.reached && pop.cutoffT + R_HOLD_H * H < limitMs) {
    judgeEnd = pop.cutoffT + R_HOLD_H * H;
    if (at < judgeEnd) row.status = "RIPENING";
    else if (pop.pendingBeforeCutoff) row.status = "WAITING_ON_PENDING";
    else judged = pop.prefix;
  } else if (at >= limitMs) {
    judgeEnd = limitMs;
    const small = Math.min(pop.counts.IN, pop.counts.OUT);
    if (pop.reached && !pop.pendingBeforeCutoff) judged = pop.prefix;
    else if (pop.anyPending) row.status = "WAITING_ON_PENDING";
    else if (small < arm.minSmallAtLimit) Object.assign(row, { status: "NOT_ENOUGH", verdict: "NOT_ENOUGH", label: CALENDAR_VERDICT_LABELS.NOT_ENOUGH, licensesSwitch: false, final: signed });
    else judged = pop.all;
  } else if (pop.reached) row.status = "RIPENING";
  if (row.status === "NOT_ENOUGH" && !signed) Object.assign(row, { status: "HELD_UNSIGNED", verdict: null, label: undefined, licensesSwitch: undefined });
  if (judged) {
    row.judgedAt = judgeEnd;
    if (!signed) row.status = "HELD_UNSIGNED";
    else {
      const t = test(judged, judgeEnd);
      if (t.error) Object.assign(row, { status: "REFUSED", error: t.error });
      else if (t.p == null) Object.assign(row, { status: "REFUSED", error: "no_valid_shift" }, t);
      else Object.assign(row, { status: "JUDGED" }, t);
    }
  }
  return row;
}

/** The verdict for a judged row once its significance is known. */
function settle(row, significant) {
  row.final = true;
  if (!significant) row.verdict = "NO_DIFFERENCE";
  else if (row.d < 0) row.verdict = "BETTER_IN_WINDOW";
  else if (row.meanIn < 0) row.verdict = "WORSE_IN_WINDOW";
  else row.verdict = "LOWER_STILL_POSITIVE";
  row.label = CALENDAR_VERDICT_LABELS[row.verdict];
  row.licensesSwitch = row.verdict === "WORSE_IN_WINDOW";
}

/**
 * Judge the study at `at`.
 * @param {object} a
 * @param {Record<string, {t:number, r:number|null}[]>} a.events read → its main-card events with R (eventsWithR)
 * @param {Record<string, string>} a.registeredAt read → its registration time (ISO); missing = that read is REFUSED
 * @param {{ats:number[], covered:number[][]}|null} a.macroIdx the release log (macroIndex); null = macro arm unread
 * @param {number} a.at judging time (ms)
 */
export function judgeCalendarStudy({ events, registeredAt, macroIdx, at, study = CALENDAR_STUDY }) {
  const studyStart = Date.parse(study.from);
  const limitMs = Date.parse(study.limit);
  const endMs = Math.min(at, limitMs);
  const signed = study.signature === "signed";
  const alpha = study.alpha;

  // ── weekend_hours: per read, Holm across the reads ──
  const phases = drawWeekendPhases(study);
  const weekendReads = {};
  for (const name of study.reads) {
    const oos = oosEvents(events?.[name], registeredAt?.[name], studyStart);
    if (!oos) { weekendReads[name] = { status: "REFUSED", error: "no_registration", final: false, verdict: null }; continue; }
    const pop = windowPopulation(oos, (t) => weekendLabel(t), { endMs, minEach: study.weekend.minEach });
    weekendReads[name] = judgePopulation(pop, {
      at, limitMs, arm: study.weekend, signed,
      test: (p) => windowShiftTest(p, phases, (e, k) => weekendLabel(e.t, k)),
    });
  }
  const judgedRows = Object.entries(weekendReads).filter(([, r]) => r.status === "JUDGED" && r.p != null).map(([name, r]) => ({ name, p: r.p }));
  const complete = Object.values(weekendReads).every((r) => r.status === "JUDGED" || r.final);
  const sure = alpha / study.reads.length;
  const h = holm(judgedRows, alpha);
  for (const { name } of judgedRows) {
    const r = weekendReads[name];
    let significant;
    if (complete) significant = h[name].significant;
    else if (r.p <= sure + EPS) significant = true;
    else if (r.p > alpha + EPS) significant = false;
    else significant = null;
    r.holm = { ...h[name], significant, familyComplete: complete };
    if (significant === null) { r.pending = "PENDING_HOLM"; continue; }
    settle(r, significant);
  }

  // ── macro_window: one pooled population across the reads ──
  let macro;
  if (!macroIdx) macro = { status: "UNREAD", error: "macro release log unread", verdict: null, final: false };
  else {
    const pooled = [];
    const perRead = {};
    const refused = [];
    for (const name of study.reads) {
      const oos = oosEvents(events?.[name], registeredAt?.[name], studyStart);
      if (!oos) { refused.push(name); continue; }
      const evs = oos.filter((e) => e.t < endMs).map((e) => ({ t: e.t, r: e.r, read: name }));
      const c = { IN: 0, OUT: 0, UNLABELLED: 0 };
      for (const e of evs) c[macroLabel(e.t, macroIdx) ?? "UNLABELLED"]++;
      perRead[name] = c;
      pooled.push(...evs);
    }
    const pop = windowPopulation(pooled, (t) => macroLabel(t, macroIdx), { endMs, minEach: study.macro.minEach });
    macro = judgePopulation(pop, {
      at, limitMs, arm: study.macro, signed,
      test: (p, judgeEnd) => {
        const spanH = Math.floor((judgeEnd - studyStart) / H);
        const draws = drawMacroShifts(spanH, study);
        if (!draws.ok) return { error: draws.error };
        return { spanH, ...windowShiftTest(p, draws.shiftsH, (e, k) => shiftedMacroLabel(e.t, k, studyStart, spanH, macroIdx)) };
      },
    });
    macro.perRead = perRead;
    if (refused.length) macro.refusedReads = refused;
    if (macro.status === "JUDGED") settle(macro, macro.p <= alpha + EPS);
  }

  return {
    at, from: studyStart, endMs, atLimit: at >= limitMs, signed,
    macro,
    weekend: { reads: weekendReads, familyComplete: complete },
  };
}
