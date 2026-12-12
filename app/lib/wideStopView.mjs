// ── The wide stop on /proof: the words (docs/research/exit-wide-stop-prereg.md, signed by borst 2026-12-11) ──────────
// One read's wide-stop paper run and its Part 1 line, from GET /signals/wide-stop/:read, beside the read's house verdict.
// The page says three things this must keep: the two paper runs and Part 1 are three different measurements, nothing
// combines them, and neither contract is called better. So: numbers side by side, no comparative word, no score, no
// colour (wideStopView.test.mjs). The component formats nothing; every string is finished here.
import { WIDE_PART1_LINE, WIDE_STOP_DOC } from "./wideStop.mjs";

export const WIDE_TITLE = "The wide stop · a paper test";
export const WIDE_INTRO = "The same read with ONE change: the stop at 2.0× the 4-hour ATR instead of 1.2×. Same 1.5R target, same 168 hours, same coins, same fees.";
export const WIDE_APART_LINE = "Three different measurements, shown apart: this read's house run, its wide-stop run (started later, on other events), and the same events graded on both stops. Nothing here combines them.";
export const WIDE_DOC_HREF = `https://github.com/StephenBorst/nexus/blob/main/${WIDE_STOP_DOC}`;
export const wideJsonHref = (api, read) => `${api}/signals/wide-stop/${encodeURIComponent(read)}`;

const num = (x) => typeof x === "number" && Number.isFinite(x);
const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "");
export const fmtR = (x) => (num(x) ? `${sign(x)}${Math.abs(x).toFixed(2)}R` : "—");
export const fmtBps = (x) => (num(x) ? `${sign(x)}${Math.abs(x).toFixed(1)} bps` : "—");
const day = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The wide-stop run in one line. Before 30 trades: a count only. After: the judge's own words. */
export function wideRunLine(reply) {
  if (!reply) return "Wide-stop paper run: unread.";
  const run = reply.run;
  if (!run || reply.runError) return "Wide-stop paper run: unread right now.";
  if (run.verdict === "UNREAD") return "Wide-stop paper run: not started yet (it starts at the next hourly setup).";
  if (run.verdict === "ACCRUING") return `Wide-stop paper run: ${num(run.count) ? run.count : 0} of ${run.target ?? 30} trades. Judged at ${run.target ?? 30}, by the house runs' rules.`;
  const head = run.recorded ? "Wide-stop paper run, judged" : "Wide-stop paper run";
  return run.line ? `${head}: ${run.line}` : `${head}: ${String(run.verdict || "unread").toLowerCase()}.`;
}

/** The PASS's random check on the wide stop, when recorded. */
export const wideBadgeLine = (reply) => reply?.run?.badgeLine || null;

function contractLine(label, c) {
  if (!c || !num(c.n) || c.n === 0) return null;
  const rnd = num(c.random?.beatPct)
    ? `beat ${c.random.beatPct}% of ${c.random.runs} random entries on its own stop`
    : `under ${c.random?.minEvents ?? 5} events: not set beside random entries yet`;
  return `${label}: average ${fmtR(c.meanR)} · ${fmtBps(c.meanNetBps)} after fees · ${rnd}.`;
}

/** Part 1 for one read: the same events graded on both stops, as lines. Rule 4's line always last. */
export function part1Lines(reply) {
  if (!reply) return ["Same events, both stops: unread.", WIDE_PART1_LINE];
  if (reply.part1Error || !reply.part1) {
    const why = reply.part1Error === "not_built_yet" ? "not on the scoreboard yet (the next hourly build adds it)" : "unread right now";
    return [`Same events, both stops: ${why}.`, WIDE_PART1_LINE];
  }
  const p = reply.part1;
  const since = day(p.since) || "Dec 13";
  const left = (p.leftOut?.noLevels || 0) + (p.leftOut?.gap || 0);
  const extra = [p.pending ? `${p.pending} still inside ${p.pending === 1 ? "its" : "their"} 168 hours` : null,
    left ? `${left} left out (no levels or a hole in the candles)` : null].filter(Boolean).join(", ");
  if (!p.scored) {
    return [`Same events, both stops, since ${since}: none finished yet${extra ? ` (${extra})` : ""}.`, WIDE_PART1_LINE];
  }
  return [
    `Same events, both stops, since ${since}: ${plural(p.scored, "event")}${extra ? ` (${extra})` : ""}.`,
    contractLine("House stop (1.2×)", p.house),
    contractLine("Wide stop (2.0×)", p.wide),
    `Per event, wide minus house: ${fmtBps(p.paired?.meanDiffBps)} · ${fmtR(p.paired?.meanDiffR)} (n ${p.paired?.n ?? p.scored}).`,
    WIDE_PART1_LINE,
  ].filter(Boolean);
}

/** Everything the section shows, in order (the component maps it; the words test reads it). */
export function wideView(reply) {
  return { title: WIDE_TITLE, intro: WIDE_INTRO, run: wideRunLine(reply), badge: wideBadgeLine(reply), part1: part1Lines(reply), apart: WIDE_APART_LINE };
}
