// ── What every number on a read's card measures, and on which data (borst 2026-11-29) ──
// Pure + tested (numberLabels.test.mjs). A read's card used to show "77% hit rate" in its headline and "61% win" on its
// exit line: two measures, both on ALL recorded history (mostly data from before the read was registered), with the
// numbers that count (new data since registration) in grey fine print. Both got quoted as if they were the read's live
// record. Now every percentage names its measure AND its data in its visible label, and the new-data figures come
// first, at the same size. Display only: every number is served as is; nothing here computes a grade.
//
// The measures:
//   hit rate  = how often price moved the read's way N hours later (forward move, gross, no stop or target)
//   win rate  = how often a trade closed at its target before its stop (an exit contract, fees in where it says so)
// The data:
//   all history = every recorded event, mostly before registration; never counts toward a stage
//   new data    = events after the read's registration date; the only ones that count
//
// borst 2026-12-02: the two words must never be confusable, anywhere. One plain definition of each lives here
// (HIT_RATE_DEF, WIN_RATE_DEF) and is the only wording /proof's "How we grade" prints. Copy only.

/** Plain definition of a hit rate, finishing the sentence "Hit rate: …". */
export const HIT_RATE_DEF = "how often the price moved the read’s way a set number of hours after it fired. Gross, close to close: no stop, no target, no fees. Never called a win rate.";
/** Plain definition of a win rate, finishing the sentence "Win rate: …". */
export const WIN_RATE_DEF = "how often a trade reached its 1.5R target before its stop (its own target, for a strategy with its own exit). This is the percentage in the read table and on each read’s trades. Never called a hit rate.";

const fmtDay = (iso) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

/** "all history" | "new data since Nov 17" | "new data" (no date known). */
export function dataWords(window, since) {
  if (window === "all") return "all history";
  const d = since ? fmtDay(since) : "";
  return d ? `new data since ${d}` : "new data";
}

const n = (x) => `n${Number(x || 0).toLocaleString("en-US")}`;

/** "hit rate · forward move, 12h · all history, n150". The scoreboard serves this measure on all history only. */
export function hitRateLabel(h, samples) {
  return `hit rate · forward move, ${h}h · ${dataWords("all")}, ${n(samples)}`;
}

/**
 * "win rate · graded exit, fees in · all history, n132".
 * `exit` = "graded" (the frozen R contract as traded, fees in) | "r" (target before stop, no fees: the read's own grade)
 *        | a number of hours (a preset's own TP/SL exit at that max hold, fees in).
 */
export function winRateLabel(exit, window, samples, since) {
  const what = exit === "graded" ? "graded exit, fees in"
    : exit === "r" ? "1.5R target before stop"
    : `${exit}h exit, fees in`;
  return `win rate · ${what} · ${dataWords(window, since)}, ${n(samples)}`;
}

/** "mean R · new data since Nov 17, n26". */
export function meanRLabel(window, samples, since) {
  return `mean R · ${dataWords(window, since)}, ${n(samples)}`;
}

/** "beat random · share of 300 random runs · new data since Nov 17". */
export function beatRandomLabel(window, runs, since) {
  return `beat random · share of ${runs || 300} random runs · ${dataWords(window, since)}`;
}

/** "net · graded exit, fees in · all history" (bps). */
export function netLabel(exit, window, since) {
  const what = exit === "graded" ? "graded exit, fees in" : `${exit}h exit, fees in`;
  return `net bps · ${what} · ${dataWords(window, since)}`;
}

/**
 * The new-data block that leads a registered read's card: the read's own R grade since registration (win rate, mean R,
 * vs random) and its graded exit as traded since registration (win rate, net bps). Served numbers only; a figure the
 * board doesn't serve is left out, never 0. Returns null for a read that isn't registered (no `oos`).
 */
export function newDataFigures(a) {
  const oos = a?.oos;
  if (!oos || !oos.since) return null;
  const since = oos.since;
  const figs = [];
  const r = oos.r && oos.r.samples ? oos.r : null;
  if (r) {
    figs.push({ key: "win_r", value: `${r.hitRate}%`, label: winRateLabel("r", "new", r.samples, since) });
    figs.push({ key: "mean_r", value: r.meanR, kind: "R", label: meanRLabel("new", r.samples, since) });
    const p = oos.random?.pooled;
    if (p && p.verdict !== "TOO_FEW" && p.pctBeaten != null) {
      figs.push({ key: "random", value: `${Math.round(p.pctBeaten)}%`, label: beatRandomLabel("new", p.runs, since) });
    }
  }
  const g = a?.exitGraded?.oos;
  if (g && g.samples) {
    figs.push({ key: "win_graded", value: `${g.hitRate}%`, label: winRateLabel("graded", "new", g.samples, g.since || since) });
    figs.push({ key: "net_graded", value: g.netBps, kind: "bps", label: netLabel("graded", "new", g.since || since) });
  }
  return { since, figures: figs, empty: figs.length === 0 };
}

/** The line under "Old data": why these numbers don't count. */
export function oldDataNote(a) {
  const since = a?.oos?.since;
  if (!since) return "Every recorded event. This read isn't registered, so nothing here counts toward a stage.";
  return `Every recorded event, mostly from before it was registered on ${fmtDay(since)}. None of it counts toward passing.`;
}

/** A summary row's share of random runs beaten, labelled as new data. */
export function rowShareLabel(pct) {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return null;
  return `beat ${Math.round(pct)}% of random runs · new data`;
}

/** "Nov 17" for a header ("New data · since Nov 17"). */
export function sinceDay(iso) {
  return fmtDay(iso);
}
