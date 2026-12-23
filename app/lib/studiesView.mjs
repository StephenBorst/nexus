// ── /proof/studies: the conditioner studies in words (rules for app/pages/proof/Studies.tsx) ───────────────────────────
// Three pre-registered studies ask whether the registered reads grade worse under a market condition, before that
// condition may become an agent switch: the stress-hour study (stress-hours-prereg.md, signed), the trend gate
// (trend-gate-prereg.md, signed) and the calendar windows, macro print window + weekend hours (macro-weekend-prereg.md,
// signed 2026-12-13). All three are served on GET /intel/axis-backtest (`stressStudy`, `trendGate`, `calendarStudy`).
// This file turns those blocks into finished strings: the page formats nothing. Facts in ink: no verdict before the
// judge gives one, no mean R or p before a population is judged (a peek at a filling sample would be a second test),
// no colour on a verdict. An unread block says unread, never "none" or 0. Pure, tested (studiesView.test.mjs).

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
const int = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
const fmtR = (r) => (Number.isFinite(r) ? `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R` : "—");
const fmtP = (p) => (Number.isFinite(p) ? (p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`) : "—");
const unreadBlock = (b) => !b || typeof b !== "object" || !!b.error;

export const STUDIES_LINE = "Each study asks whether the strategies do worse under one market condition, before that condition may become a switch in the agent. The rules were written before the data came in. The result is worked out once, when enough data is in, and recorded on the study’s page.";
export const NOT_ACTIVE_LINE = "Neither window is a filter in the agent. A switch can only be proposed, in its own reviewed change, after a signed study finds a window worse.";
export const MEANS_LATER = "Mean R and p are shown once a group has its result.";

const STATUS_WORDS = Object.freeze({
  ACCRUING: "Collecting",
  RIPENING: "Sample reached · waiting 168h for its trades to finish",
  WAITING_ON_PENDING: "Waiting on trades still open",
  HELD_UNSIGNED: "Sample reached · held until the page is signed",
  JUDGED: "Result in",
  REFUSED: "Couldn’t be computed",
  UNREAD: "Unread",
  NOT_ENOUGH: "Not enough events",
  NOT_ENOUGH_STRESS: "Not enough stress",
});

// WHY a row came back REFUSED, in plain words (2026-12-15). The judge serves `error` on the row; the page used to show only
// "Couldn’t be computed" beside a full sample count (30 / 30 is the sample, the refusal is the random-timing test). Display
// only: the judge, its rules and every number are the signed ones; a code we don't know says the judge gave no reason.
export const MIN_SPAN_DAYS = 14;   // the signed rule: shifts of at least 7 days both ways round the window (trendGrading / calendarGrading)
export function refusedNote(row) {
  if (!row || row.status !== "REFUSED") return null;
  const days = Number.isFinite(Number(row.spanH)) && Number(row.spanH) > 0 ? Math.round((Number(row.spanH) / 24) * 10) / 10 : null;
  switch (row.error) {
    case "span_too_short":
      return `The sample was reached, but the study window${days != null ? ` (${days} days from the study’s start)` : ""} is shorter than the ${MIN_SPAN_DAYS} days the random-timing test needs, so no result can be computed.`;
    case "no_valid_shift":
      return "Every random shift left one side of the window empty, so the random-timing test had nothing to compare.";
    case "no_registration":
      return "This read has no registration time on record, so its events can’t be counted.";
    default:
      return "It couldn’t be computed, and the study gave no reason.";
  }
}

/** The status word for a row (a judged row still waiting on its Holm family says so). */
export function statusWord(row) {
  if (!row || typeof row !== "object") return "Unread";
  if (row.status === "JUDGED" && row.pending === "PENDING_HOLM") return "Result in · waiting on the other reads (Holm)";
  return STATUS_WORDS[row.status] || "Unread";
}

/** The verdict line, or null (no verdict yet). The judge's own words, never re-derived. */
function verdictLine(row, labels) {
  if (!row?.verdict || !labels[row.verdict]) return null;
  const when = day(row.judgedAt);
  return `Result: ${labels[row.verdict]}${when ? ` (${when})` : ""}.`;
}

// ── the calendar windows ─────────────────────────────────────────────────────────────────────────────────────────────
const CALENDAR_VERDICTS = Object.freeze({
  WORSE_IN_WINDOW: "worse in the window",
  LOWER_STILL_POSITIVE: "lower in the window, still positive",
  NO_DIFFERENCE: "no difference",
  BETTER_IN_WINDOW: "better in the window",
  NOT_ENOUGH: "not enough events",
});

/** One population's readout: progress n / N each side, means + p once judged, status, verdict. */
function populationView(row, minEach) {
  const c = row?.counts || {};
  const judged = row?.status === "JUDGED";
  return {
    status: statusWord(row),
    progress: `In the window ${Math.min(int(c.IN), minEach)} / ${minEach} · outside ${Math.min(int(c.OUT), minEach)} / ${minEach}`,
    counts: `${int(c.IN)} in · ${int(c.OUT)} outside${int(c.UNLABELLED) ? ` · ${int(c.UNLABELLED)} not labelled` : ""}${int(c.pending) ? ` · ${int(c.pending)} still open` : ""}`,
    stats: judged ? [
      { k: "Mean R in the window", v: fmtR(row.meanIn) },
      { k: "Mean R outside", v: fmtR(row.meanOut) },
      { k: "Random-timing test", v: fmtP(row.p) },
    ] : null,
    verdict: verdictLine(row, CALENDAR_VERDICTS),
    note: refusedNote(row),
  };
}

/**
 * The calendar-windows study, from the served `calendarStudy`.
 * @param {any} cs the served block (null / undefined / { error } = unread)
 * @param {Record<string, string>} names read → public name (agentShowcase.readLabels); a read without one shows its id
 */
export function calendarStudyView(cs, names = {}) {
  if (unreadBlock(cs)) return { unread: true, line: "Calendar windows: unread." };
  const signed = cs.signature === "signed";
  const from = day(cs.from), limit = day(cs.limit);
  const m = cs.macro || {};
  const w = cs.weekend || {};
  const log = cs.macroLog;
  const macroMin = int(m.minEach) || 30, weekMin = int(w.minEach) || 30;
  const macro = m.status === "UNREAD"
    ? { status: "Unread", progress: "The release log couldn’t be read.", counts: "", stats: null, verdict: null }
    : populationView(m, macroMin);
  return {
    unread: false,
    title: "Macro print window and weekend hours",
    badge: signed ? "Pre-registered · signed" : "Pre-registered · draft, signature pending",
    rules: [
      `Macro print window: from ${int(m.window?.beforeMin)} min before to ${int(m.window?.afterMin)} min after a high-impact US release on the Lab’s calendar (the regime line’s Macro rule).`,
      `Weekend hours: ${w.window?.from || "Fri 21:00 UTC"} to ${w.window?.to || "Sun 21:00 UTC"}.`,
      `Worked out at ${macroMin} trades in the window and ${macroMin} outside (macro: the 13 reads pooled; weekend: each read on its own), against the same window moved to random times.`,
      `${signed ? "Counting" : "Proposed count"} from ${from || "unread"} to ${limit || "unread"}.${signed ? "" : " Nothing is worked out until the page is signed."}`,
    ],
    notActive: NOT_ACTIVE_LINE,
    macro: {
      title: "Macro print window",
      ...macro,
      log: log ? `Release log since ${day(log.startedAt) || "unread"} · ${int(log.releasesInStudy)} releases in the study so far.` : (m.status === "UNREAD" ? null : "Release log: not started."),
    },
    weekend: {
      title: "Weekend hours",
      reads: Object.entries(w.reads || {}).map(([axis, row]) => ({ axis, name: names[axis] || axis, ...populationView(row, weekMin) })),
    },
    meansLater: MEANS_LATER,
    doc: cs.doc || null,
  };
}

// ── the two signed studies, compact ──────────────────────────────────────────────────────────────────────────────────
const STRESS_VERDICTS = Object.freeze({
  WORSE_IN_STRESS: "worse in stress", NO_DIFFERENCE: "no difference", BETTER_IN_STRESS: "better in stress",
  LOWER_STILL_POSITIVE: "lower in stress, still positive", NOT_ENOUGH_STRESS: "not enough stress",
});
const TREND_VERDICTS = Object.freeze({
  AGAINST_WORSE: "worse against BTC’s 4h trend", LOWER_STILL_POSITIVE: "lower against BTC’s 4h trend, still positive",
  NO_DIFFERENCE: "no difference", WITH_WORSE: "worse with BTC’s 4h trend", NOT_ENOUGH: "not enough events",
});

function signedStudyView(block, { title, unreadLine, rule, from, sides, verdicts }, names) {
  if (unreadBlock(block)) return { unread: true, line: unreadLine };
  const [a, b, aWord, bWord] = sides;
  const reads = Object.entries(block.reads || {}).map(([axis, row]) => {
    const c = row?.counts || {};
    return {
      axis, name: names[axis] || axis,
      status: statusWord(row),
      progress: `${aWord} ${Math.min(int(c[a]), 30)} / 30 · ${bWord} ${Math.min(int(c[b]), 30)} / 30`,
      verdict: verdictLine(row, verdicts),
      note: refusedNote(row),
    };
  });
  return { unread: false, title, badge: "Pre-registered · signed", rules: [rule, `Counting from ${day(from) || "unread"} to ${day(block.limit) || "unread"}.`], reads, doc: block.doc || null };
}

/** The stress-hour study, from the served `stressStudy`. */
export function stressStudyView(ss, names = {}) {
  return signedStudyView(ss, {
    title: "Stress hours", unreadLine: "Stress hours: unread.",
    rule: "A stress hour: at least 5 of the 9 main coins with open interest down 2% over 4h while the board’s median 4h move ranks in the top 10% of its last 30 days. An event in the 24h after one is in stress.",
    from: ss?.registeredAt, sides: ["STRESS", "CALM", "in stress", "calm"], verdicts: STRESS_VERDICTS,
  }, names);
}

/** The trend gate, from the served `trendGate`. */
export function trendStudyView(tg, names = {}) {
  return signedStudyView(tg, {
    title: "BTC 4h trend", unreadLine: "Trend gate: unread.",
    rule: "With or against BTC’s 4h trend: BTC’s last complete 4h close vs the EMA-20 of 4h closes, read at each event’s decision close.",
    from: tg?.from, sides: ["WITH", "AGAINST", "with", "against"], verdicts: TREND_VERDICTS,
  }, names);
}
