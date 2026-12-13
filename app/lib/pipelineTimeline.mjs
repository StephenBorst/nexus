// ── The public timeline: every dated change to every registered read (borst 2026-11-29) ──────────────────────────────
// One page (/proof/timeline), built only from records that already exist:
//   - what the daily watcher recorded: stage moves, promotion locks (fell back, clean passes, cleared), the failing label
//     (on / off), CLEARED and losing it (2026-12-04), the Basis × CVD graded-exit status and the conditioner studies' final verdicts. They are stored in the
//     GENERATED app/lib/pipelineHistory.mjs: backfilled once from the git history of docs/research/pipeline-stages.json
//     (tools/pipeline/timeline.mjs --backfill) and appended by `tools/pipeline/watch.mjs --write` with every snapshot it
//     writes (timelineEvents(old snapshot, new snapshot)). Each event is dated by the scoreboard build the watcher read
//     (`asOf`), or by the lock / label's own recorded date;
//   - what is already dated in code: each registration (`registeredAt`), each own paper wallet recorded on the pipeline
//     (PAPER_WALLET_RECORDS), each read's own 30-trade judgment page signed (PAPER_JUDGMENTS), and the signed rule pages
//     every read is held to (RULE_EVENTS).
// No new source, no grade, no comparative words. The stages the history replays to are the snapshot's (test-pinned), so
// the timeline can't tell a different story from the board. Pure; tested in pipelineTimeline.test.mjs.

import { LOCK_RULE } from "./promotionLock.mjs";
import { STAGE_NAME } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";
import { notClearedWhy } from "./signalCard.mjs";

export const HISTORY_MODULE_PATH = "app/lib/pipelineHistory.mjs";
/** The first watcher snapshot. Reads registered before it (2026-10-17) have no recorded moves before this date. */
export const HISTORY_FROM = "2026-10-26T00:14:49.570Z";

export const TIMELINE_LINE =
  "Every dated change to every registered read: registrations, stage moves, CLEARED, promotion locks, failing labels and signed pages. Dates are when the daily watcher recorded each change. Nothing here is a grade.";

// The shared stage names (readPipeline STAGE_NAME); RETIRED only appears in history recorded before Nov 20.
export const stageWord = (s) => STAGE_NAME[s] || (s === "RETIRED" ? "Retired (the old rule)" : String(s || "unread"));

/** The signed rule pages every read is held to, dated by their own signing (pages in docs/research, test-checked). */
export const RULE_EVENTS = Object.freeze([
  Object.freeze({ at: "2026-11-20T00:00:00Z", key: "rule:no-retire", doc: "docs/research/pipeline-if-then.md", line: "Reads no longer retire: the 100-event check became a label, re-checked every build." }),
  Object.freeze({ at: "2026-11-20T00:00:00Z", key: "rule:badge-bar-v2", doc: "docs/research/badge-bar-v2.md", line: "Badge bar v2 signed: CLEARED also needs the 30 paper trades at or above 90% of 300 matched random entries." }),
  Object.freeze({ at: "2026-11-20T00:00:00Z", key: "rule:house-judgment", doc: "docs/research/paper-judgment-house-runs.md", line: "The judgment page for every house paper run signed." }),
  Object.freeze({ at: "2026-11-28T00:00:00Z", key: "rule:bars-frozen", doc: "docs/research/pipeline-bars-freeze.md", line: "Stage bars frozen: a changed bar is a new dated page, signed on its own." }),
]);

const ms = (s) => Date.parse(s);
const iso = (s) => (typeof s === "string" && Number.isFinite(Date.parse(s)) ? s : null);

/**
 * The dated events between two recorded snapshots (old → new). Only what the snapshots themselves hold.
 * A snapshot without a `locks` / `failing` key never recorded them, so nothing is inferred from its absence.
 */
export function timelineEvents(prev, next) {
  const at = iso(next?.asOf) || iso(next?.recordedAt);
  if (!at || !next?.reads) return [];
  const out = [];
  const before = prev?.reads || {};
  for (const [read, now] of Object.entries(next.reads)) {
    const was = before[read]?.stage ?? null;
    const events = typeof now?.events === "number" ? now.events : null;
    if (!was) out.push({ at, read, kind: "first", to: now.stage, events });
    else if (was !== now.stage) out.push({ at, read, kind: "stage", from: was, to: now.stage, events });
  }
  if (next.locks) {
    const pl = prev?.locks || {};
    // The served event count at that daily read rides on a pass, a reset and an unlock, so a third party can check the
    // lock rule's "15 new events" from the record (public/verify/pipeline.mjs); null where the snapshot had none.
    const evNow = (read) => (typeof next.reads?.[read]?.events === "number" ? next.reads[read].events : null);
    for (const [read, l] of Object.entries(next.locks)) {
      const was = pl[read];
      if (!was || was.demotedAt !== l.demotedAt) out.push({ at: iso(l.demotedAt) || at, read, kind: "lock", from: l.lostStage, events: l.eventsAtDemotion ?? null });
      else if ((l.cleanPasses || 0) > (was.cleanPasses || 0)) out.push({ at: iso(l.lastPassAt) || at, read, kind: "lock_pass", passes: l.cleanPasses, events: evNow(read) });
      else if ((l.cleanPasses || 0) < (was.cleanPasses || 0)) out.push({ at, read, kind: "lock_reset", passes: l.cleanPasses || 0, events: evNow(read) });
    }
    if (prev?.locks) for (const read of Object.keys(pl)) if (!(read in next.locks)) out.push({ at, read, kind: "unlock", events: evNow(read) });
  }
  if (next.failing) {
    const pf = prev?.failing || {};
    for (const [read, f] of Object.entries(next.failing)) {
      if (!pf[read]) out.push({ at: iso(f.since) || at, read, kind: "failing", note: (f.reasons || []).join("; ") });
    }
    if (prev?.failing) for (const read of Object.keys(pf)) if (!(read in next.failing)) out.push({ at, read, kind: "failing_off" });
  }
  // CLEARED (2026-12-04): dated by the build the watcher read. Losing it names what broke, from the same snapshot.
  if (next.cleared) {
    const pc = prev?.cleared || {};
    for (const [read, c] of Object.entries(next.cleared)) {
      if (!pc[read]) out.push({ at: iso(c.since) || at, read, kind: "cleared", pct: c.randomPct ?? null, trades: c.trades ?? null });
    }
    for (const read of Object.keys(pc)) {
      if (read in next.cleared) continue;
      const why = notClearedWhy({ stage: next.reads[read]?.stage, failing: !!next.failing?.[read], locked: !!next.locks?.[read], judgment: undefined });
      out.push({ at, read, kind: "cleared_off", note: (why.length ? why : ["its recorded verdict"]).join(", ") });
    }
  }
  // A recorded 30-trade verdict (2026-12-05, FAIL-day drill): dated by its own judgment, once.
  if (next.verdicts) {
    const pv = prev?.verdicts || {};
    for (const [read, v] of Object.entries(next.verdicts)) {
      if (!pv[read] && v?.verdict) out.push({ at: iso(v.judgedAt) || at, read, kind: "judged", to: v.verdict, trades: v.trades ?? null, bps: v.meanNetBps ?? null, pct: v.randomPct ?? null });
    }
  }
  for (const [read, g] of Object.entries(next.gradedExit || {})) {
    const was = prev?.gradedExit?.[read]?.status ?? null;
    if (was && was !== g.status) out.push({ at, read, kind: "graded_exit", from: was, to: g.status });
  }
  // Conditioner studies: a verdict turning final. The calendar study's macro arm is ONE pooled test across its 13 reads,
  // so its row names no read (read: null, like a signed rule page); its weekend arm is per read.
  for (const [study, key] of [["stress", "stress"], ["trend", "trend"], ["calendar_macro", "calendarMacro"], ["calendar_weekend", "calendarWeekend"]]) {
    for (const [read, s] of Object.entries(next[key] || {})) {
      const was = prev?.[key]?.[read];
      if (s?.final && s.verdict && !(was?.final && was.verdict)) out.push(study === "calendar_macro"
        ? { at, read: null, scope: "13 study reads, pooled", kind: "study", study, to: s.verdict }
        : { at, read, kind: "study", study, to: s.verdict });
    }
  }
  return out;
}

const eventKey = (e) => [e.at, e.read, e.kind, e.from ?? "", e.to ?? "", e.passes ?? ""].join("|");
const byTime = (a, b) => (Date.parse(a.at) - Date.parse(b.at)) || String(a.read).localeCompare(String(b.read)) || String(a.kind).localeCompare(String(b.kind));

/** Appends new events to the history: once each, oldest first. Never rewrites a recorded event. */
export function appendHistory(history = [], events = []) {
  const seen = new Set(history.map(eventKey));
  const add = events.filter((e) => { const k = eventKey(e); if (seen.has(k)) return false; seen.add(k); return true; });
  return [...history, ...add].sort(byTime);
}

/** The generated module's text (one copy for the backfill tool, the watcher and the test that diffs them). */
export function historyModule(events = []) {
  return "// GENERATED by tools/pipeline/timeline.mjs --backfill and tools/pipeline/watch.mjs --write, from the recorded\n"
    + "// snapshots of docs/research/pipeline-stages.json. Never edit by hand. Rules: app/lib/pipelineTimeline.mjs.\n"
    + `export const PIPELINE_HISTORY = Object.freeze(${JSON.stringify(events, null, 2)});\n`;
}

/** Each read's last recorded stage, replayed from the history (must equal the snapshot's; test-pinned). */
export function replayStages(history = []) {
  const out = {};
  for (const e of [...history].sort(byTime)) if (e.kind === "first" || e.kind === "stage") out[e.read] = e.to;
  return out;
}

/**
 * Every row of the page, newest first: the recorded history + what is already dated in code.
 * @param {{ history?: object[], reads?: {axis:string, registeredAt?:string}[], walletRecords?: Record<string, {at?:string, wallet?:string}>,
 *           judgments?: Record<string, {signedAt?:string, signature?:string, house?:boolean}>, rules?: object[] }} o
 */
export function timelineRows({ history = [], reads = [], walletRecords = {}, judgments = {}, rules = RULE_EVENTS } = {}) {
  const rows = [];
  history.forEach((e, seq) => {
    if (e.kind === "first" && e.to === "REGISTERED") return; // the registration row says it, with its own date
    rows.push({ ...e, seq, line: eventLine(e) });
  });
  for (const r of reads) {
    if (iso(r.registeredAt)) rows.push({ at: r.registeredAt, read: r.axis, kind: "registered", doc: r.doc || null, line: eventLine({ kind: "registered" }) });
  }
  for (const [read, w] of Object.entries(walletRecords || {})) {
    if (iso(w?.at)) rows.push({ at: w.at, read, kind: "wallet", wallet: w.wallet || null, line: eventLine({ kind: "wallet", wallet: w.wallet }) });
  }
  for (const [read, j] of Object.entries(judgments || {})) {
    if (j?.signature === "signed" && !j.house && iso(j.signedAt)) rows.push({ at: j.signedAt, read, kind: "judgment_signed", doc: j.doc || null, line: eventLine({ kind: "judgment_signed" }) });
  }
  for (const r of rules) rows.push({ at: r.at, read: null, kind: "rule", doc: r.doc, line: r.line });
  // Newest first; two events with one stamp keep the order the watcher recorded them in, reversed.
  return rows.sort((a, b) => (ms(b.at) - ms(a.at)) || ((b.seq ?? -1) - (a.seq ?? -1)) || String(a.read).localeCompare(String(b.read)));
}

const shortAddr = (w) => (typeof w === "string" && w.length > 12 ? `${w.slice(0, 6)}…${w.slice(-4)}` : w || "");

/** The timeline's study names. */
export const STUDY_NAMES = Object.freeze({
  stress: "Stress-hour study",
  trend: "Trend gate",
  calendar_macro: "Calendar windows study, macro print window (all 13 study reads, pooled)",
  calendar_weekend: "Calendar windows study, weekend hours",
});

/** One plain line per event: numbers and stage names, no comparative words. */
export function eventLine(e) {
  switch (e.kind) {
    case "registered": return "Registered. Its new events count from here.";
    case "first": return `First recorded at ${stageWord(e.to)}${e.events != null ? ` (${e.events} events)` : ""}.`;
    case "stage":
      if (e.from === "RETIRED" && e.to === "REGISTERED") return "Back to Still testing: reads no longer retire.";
      return `${stageWord(e.from)} → ${stageWord(e.to)}${e.events != null ? ` (${e.events} events)` : ""}.`;
    case "lock": return `Promotion lock: fell back from ${stageWord(e.from)}${e.events != null ? ` at ${e.events} events` : ""}. Clears after ${LOCK_RULE.passes} clean daily reads at least ${LOCK_RULE.minDaysApart} days apart and ${LOCK_RULE.newEvents} new events.`;
    case "lock_pass": return `Promotion lock: clean daily read ${e.passes} of ${LOCK_RULE.passes}${e.events != null ? ` (${e.events} events)` : ""}.`;
    case "lock_reset": return `Promotion lock: the clean daily reads went back to ${e.passes ?? 0} (a read below the lost stage).`;
    case "unlock": return `Promotion lock cleared${e.events != null ? ` (${e.events} events)` : ""}.`;
    case "failing": return `Failing the 100-event check${e.note ? `: ${e.note}` : ""}. A label, re-checked every build.`;
    case "failing_off": return "The failing label came off.";
    case "cleared": return `CLEARED: its ${e.trades ?? 30} paper trades passed after fees, and ${e.pct != null ? `${Math.round(e.pct)}%` : "the bar's share"} of ${BADGE_BAR.runs} random entries on the same coins and side finished under them. No lock, no failing label.`;
    case "cleared_off": return `No longer CLEARED${e.note ? `: ${e.note}` : ""}.`;
    case "judged": return e.to === "RESET" ? "Its paper record was reset after the rules were signed: this run can't be judged."
      : `Paper run judged ${e.to} at ${e.trades ?? 30} trades${e.bps != null ? `: ${e.bps > 0 ? "+" : e.bps < 0 ? "−" : ""}${Math.abs(e.bps).toFixed(1)} bps a trade after fees and funding` : ""}.${e.to === "FAIL" ? " Nothing goes live; the run keeps trading as data." : ""}`;
    case "graded_exit": return `Graded-exit test: ${e.from} → ${e.to}.`;
    case "study": return `${STUDY_NAMES[e.study] || "Study"} verdict: ${e.to}.`;
    case "wallet": return `Its own paper wallet recorded${e.wallet ? ` (${shortAddr(e.wallet)})` : ""}.`;
    case "judgment_signed": return "Its own 30-trade judgment page signed.";
    default: return String(e.line || e.kind);
  }
}

// ── Finding your way (borst 2026-11-29: filters, jump by month, receipts) ──────────────────────────────────────────────
// Read-only views of the same rows: no new source. A filter keeps whole kinds; "Everything" keeps every row.

/** The filters, in the page's order. A kind sits in at most one; kinds in none show under "Everything" only. */
export const TIMELINE_FILTERS = Object.freeze([
  Object.freeze({ key: "all", label: "Everything", kinds: null }),
  Object.freeze({ key: "stage", label: "Stage moves", kinds: Object.freeze(["registered", "first", "stage"]) }),
  Object.freeze({ key: "cleared", label: "Verdicts", kinds: Object.freeze(["judged", "cleared", "cleared_off"]) }),
  Object.freeze({ key: "locks", label: "Locks", kinds: Object.freeze(["lock", "lock_pass", "lock_reset", "unlock"]) }),
  Object.freeze({ key: "failing", label: "Failing", kinds: Object.freeze(["failing", "failing_off"]) }),
  Object.freeze({ key: "signed", label: "Signed pages", kinds: Object.freeze(["rule", "judgment_signed"]) }),
]);
/** Every kind the page can show (the filters' kinds + the ones only "Everything" lists). */
export const TIMELINE_KINDS = Object.freeze(["registered", "first", "stage", "lock", "lock_pass", "lock_reset", "unlock", "failing", "failing_off", "judged", "cleared", "cleared_off", "rule", "judgment_signed", "wallet", "graded_exit", "study"]);

/** The rows one filter keeps (an unknown key = everything). */
export function filterRows(rows = [], key = "all") {
  const f = TIMELINE_FILTERS.find((x) => x.key === key);
  if (!f || !f.kinds) return rows;
  return rows.filter((r) => f.kinds.includes(r.kind));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11" (UTC), the anchor a month's section carries. */
export const monthKey = (at) => new Date(at).toISOString().slice(0, 7);
/** "Nov 2026". */
export const monthLabel = (key) => { const [y, m] = String(key).split("-"); return `${MONTHS[Number(m) - 1] || m} ${y}`; };

/** Rows (already newest first) grouped by month, then by UTC day: [{ month, label, days: [{ day, rows }] }]. */
export function groupRows(rows = []) {
  const out = [];
  for (const r of rows) {
    const mk = monthKey(r.at), dk = new Date(r.at).toISOString().slice(0, 10);
    let m = out.at(-1);
    if (!m || m.month !== mk) { m = { month: mk, label: monthLabel(mk), days: [] }; out.push(m); }
    let d = m.days.at(-1);
    if (!d || d.day !== dk) { d = { day: dk, rows: [] }; m.days.push(d); }
    d.rows.push(r);
  }
  return out;
}

export const REPO_URL = "https://github.com/StephenBorst/nexus";
/** The record each kind lives in, in git (the file a receipt opens on). */
export const RECORD_FILE = Object.freeze({
  watcher: "docs/research/pipeline-stages.json", // stage moves, locks, failing labels, CLEARED, the graded-exit status, studies
  wallet: "app/lib/pipelineRecords.mjs", // own paper wallets the daily watcher copies into git
});
const WATCHER_KINDS = new Set(["first", "stage", "lock", "lock_pass", "lock_reset", "unlock", "failing", "failing_off", "judged", "cleared", "cleared_off", "graded_exit", "study"]);
/** How many UTC days a commit window covers, starting on the event's day (the watcher commits within hours). */
export const RECEIPT_DAYS = 2;
const shortDay = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** How many UTC days a signed page's window covers: the day before its date through the day after (measured
 *  2026-11-29 on the full history: judgment pages land 7–20h after their date, rule pages 1h before to 18h after). */
export const PAGE_RECEIPT_DAYS = 3;

const DAY = 86_400_000;
const iso0 = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const dayStart = (at) => Date.parse(`${String(at).slice(0, 10)}T00:00:00Z`);
function windowLink(file, start, days) {
  const end = start + days * DAY - 1000;
  const a = shortDay(start), b = shortDay(end);
  const range = a.split(" ")[0] === b.split(" ")[0] ? `${a}–${b.split(" ")[1]}` : `${a}–${b}`;
  return { label: `Commits ${range}`, href: `${REPO_URL}/commits/main/${file}?since=${iso0(start)}&until=${iso0(end)}` };
}

/**
 * A row's receipts: where to check it in the public git history. No new source: the same repo the page is built from.
 * Every row gets a date-filtered link (GitHub's own commit history for one file between two dates):
 *  - recorded by the daily watcher (stage moves, locks, failing labels, studies) or an own paper wallet: the commits on
 *    the record's file over RECEIPT_DAYS UTC days from the event's day;
 *  - a signed judgment or rule page: the commits on that page from the day before its date to the day after
 *    (PAGE_RECEIPT_DAYS), then the page and its full history;
 *  - a registration: every commit on its page up to the end of the day counting began ("Committed by …"), so the page
 *    is seen to exist before the count; then the page and its full history.
 * @returns {{ label: string, href: string }[]}
 */
export function receiptsFor(row) {
  if (!row || !iso(row.at)) return [];
  const file = WATCHER_KINDS.has(row.kind) ? RECORD_FILE.watcher : row.kind === "wallet" ? RECORD_FILE.wallet : null;
  if (file) return [windowLink(file, dayStart(row.at), RECEIPT_DAYS)];
  if (row.doc && ["registered", "judgment_signed", "rule"].includes(row.kind)) {
    const page = [{ label: "The page", href: `${REPO_URL}/blob/main/${row.doc}` }, { label: "Its history", href: `${REPO_URL}/commits/main/${row.doc}` }];
    if (row.kind === "registered") {
      const end = dayStart(row.at) + DAY - 1000;
      return [{ label: `Committed by ${shortDay(end)}`, href: `${REPO_URL}/commits/main/${row.doc}?until=${iso0(end)}` }, ...page];
    }
    return [windowLink(row.doc, dayStart(row.at) - DAY, PAGE_RECEIPT_DAYS), ...page];
  }
  return [];
}
