// ── The Lab's FADE, labelled with what the scoreboard says ──────────────────────────────────
// THE BOARD and the Briefing print "FADE SHORT/LONG" when funding pierces its own p25–p75 range
// AND clears FADE_FUNDING_FLOOR_PCT_YR (logic.mjs readVerdict). The scoreboard
// (/intel/axis-backtest) does not grade that exact rule. Its closest graded relative is the plain
// funding fade (axis `funding_fade`: |funding| ≥ 0.01% per 8h, about 11%/yr, every hour it holds).
// So the honest label is "not graded yet" plus that relative's LIVE grade, read from the scorecard
// as served, so the words can't go stale when the grade moves. Display only: nothing here grades.

import { vsRandom } from "./separateBets.mjs";

export const FADE_FAMILY_AXIS = "funding_fade";

const TIER = { PREDICTIVE: "PREDICTIVE", PROMISING: "PROMISING", NOISE: "NOISE", INSUFFICIENT: "ACCRUING" };
// The tier in plain words (R before fees, on all our recorded history): what each word on the scoreboard was worked out from.
const TIER_WORDS = {
  PREDICTIVE: "averaged above zero before fees in both halves of our data",
  PROMISING: "averaged above zero before fees, but not in both halves of our data",
  NOISE: "didn’t average above zero",
  ACCRUING: "has too few signals to say",
};
/** Against random, in /proof's own words and count of separate bets (separateBets.mjs). Null = not on this board. */
const vsRandomOf = (axis) => vsRandom({ bets: axis.bets }).record;

/**
 * @typedef {{ tier: string, vsRandom: string | null, samples: number | null }} FadeFamilyGrade
 */

/**
 * The plain funding fade's grade from a scorecard as served, or null when it isn't there.
 * @param {{ axes?: Array<{ name?: string, verdict?: string, r?: { samples?: number }, bets?: { days?: number, pct?: number | null } }> } | null | undefined} scorecard
 * @returns {FadeFamilyGrade | null}
 */
export function fadeFamilyGrade(scorecard) {
  const axes = Array.isArray(scorecard?.axes) ? scorecard.axes : [];
  const axis = axes.find((a) => a && a.name === FADE_FAMILY_AXIS);
  const tier = axis ? TIER[/** @type {keyof typeof TIER} */ (axis.verdict)] : undefined;
  if (!axis || !tier) return null;
  const n = Number(axis.r?.samples);
  return {
    tier,
    vsRandom: vsRandomOf(axis),
    samples: Number.isFinite(n) && n > 0 ? Math.round(n) : null,
  };
}

/**
 * One line naming the relative's grade, e.g. "The plain funding fade didn’t average above zero; beat 12% of
 * random tries over 90 separate bets (3,444 signals)." Null when the grade isn't known: say nothing rather than guess.
 * @param {FadeFamilyGrade | null | undefined} g
 * @returns {string | null}
 */
export function fadeFamilyLine(g) {
  if (!g) return null;
  return `The plain funding fade ${gradeText(g)}.`;
}

// ── Every lens, labelled with its nearest graded relative (the market drawer, 2026-11-14) ─────
// Same honesty as the FADE label: the drawer's lenses are not graded rules themselves. Where the scoreboard grades a
// close relative, the drawer prints that relative's LIVE grade under the lens, naming exactly what was graded, and
// says plainly what wasn't. A lens with no graded relative says "not graded". Display only.

/** The grade of any axis on a scorecard as served, or null when it isn't there. */
export function axisGrade(scorecard, name) {
  const axes = Array.isArray(scorecard?.axes) ? scorecard.axes : [];
  const axis = axes.find((a) => a && a.name === name);
  const tier = axis ? TIER[/** @type {keyof typeof TIER} */ (axis.verdict)] : undefined;
  if (!axis || !tier) return null;
  const n = Number(axis.r?.samples);
  return {
    tier,
    vsRandom: vsRandomOf(axis),
    samples: Number.isFinite(n) && n > 0 ? Math.round(n) : null,
  };
}

const gradeText = (g) => `${TIER_WORDS[/** @type {keyof typeof TIER_WORDS} */ (g.tier)]}${g.vsRandom ? `; ${g.vsRandom}` : ""}${g.samples ? ` (${g.samples.toLocaleString("en-US")} signals)` : ""}`;

/** lens id → { axis, what it graded, what the lens adds that isn't graded }. */
export const LENS_RELATIVES = Object.freeze({
  funding: { axis: FADE_FAMILY_AXIS, graded: "The plain funding fade", gap: "The stretch rule shown here isn’t measured on its own." },
  smart: { axis: "smart_follow", graded: "Following the recorded smart-money lean (any margin)", gap: "The 2× agreement shown here isn’t measured on its own.", exact: "smart_consensus_2x" },
});

// A lens whose exact rule is a registered pipeline read (docs/research/lens-reads-prereg.md): say where its own
// out-of-sample count stands. Only events after the registration count; the in-sample row decides nothing.
function exactLine(axisName, scorecard) {
  const axes = Array.isArray(scorecard?.axes) ? scorecard.axes : [];
  const axis = axes.find((a) => a && a.name === axisName);
  if (!axis?.oos?.since) return null;
  const n = Number(axis.oos.r?.samples);
  const since = new Date(axis.oos.since);
  if (Number.isNaN(since.getTime())) return null;
  const day = since.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const k = Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  return k >= 30
    ? `The 2× strategy counts from ${day}, market makers included: ${k} signals since, its record is on /proof.`
    : `The 2× strategy counts from ${day}, market makers included: ${k} signals since, too few to say much.`;
}
export const UNGRADED_LENSES = Object.freeze(["forecast", "catalysts", "venues"]);

/** The line under a lens: its relative's live grade, "not graded", or null (nothing to say / grade unread). */
export function lensGradeLine(lensId, scorecard) {
  const rel = LENS_RELATIVES[lensId];
  if (rel) {
    const g = axisGrade(scorecard, rel.axis);
    if (!g) return null;
    const exact = rel.exact ? exactLine(rel.exact, scorecard) : null;
    return `Nearest measured rule: ${rel.graded.charAt(0).toLowerCase()}${rel.graded.slice(1)} ${gradeText(g)}. ${exact ?? rel.gap}`;
  }
  if (UNGRADED_LENSES.includes(lensId)) return "Not measured: no read on this lens is registered yet.";
  return null;
}
