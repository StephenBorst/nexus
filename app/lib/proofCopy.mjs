import { splitLabel } from "./signalCard.mjs";
import { isLive } from "./readPipeline.mjs";
// ── /proof copy: the plain lines the page prints about the record ────────────────────────────
// Display only. Every number comes from an endpoint as served (/intel/axis-backtest,
// /theses/proof-of-edge, /theses/leaderboard); nothing here grades. Pure + tested
// (proofCopy.test.mjs), so a line can't claim more than the numbers under it.

const signR = (r) => `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}R`;

// The full record that leads the graded-call cards (the cards are the BEST calls by R, so the
// typical call has to be stated first). "Most calls lose" only while it's true.
export function callsRecordLine(summary) {
  const n = Number(summary?.resolved) || 0;
  if (!n) return null;
  const hit = Math.round(Number(summary.hitRate) || 0);
  const avg = Number(summary.avgR) || 0;
  return {
    record: `All ${n.toLocaleString("en-US")} resolved public calls: ${hit}% hit · ${signR(avg)} average.`,
    avgR: avg,
    caveat: `${hit < 50 ? "Most calls lose. " : ""}Below are the best, not the typical.`,
  };
}

// The verified-callers line. The board's own entry rule: 5+ graded calls and a positive record.
// Callers aren't tested against random entries, so the line says that too.
export function callersLine(count, minCalls = 5) {
  const n = Math.max(0, Number(count) || 0);
  const rule = `${minCalls}+ closed calls and a positive record`;
  if (!n) return `No caller qualifies for the board yet: ${rule}.`;
  return `${n} ${n === 1 ? "caller qualifies" : "callers qualify"} for the board: ${rule}. Not tested against chance.`;
}

// What each board's order is, said once under its title. The servers order by a 0–100 blend (callerScore: average R
// shrunk toward 0 for small records, plus profit factor; agentScore: win rate + profit factor, shrunk for few trades;
// desks: members' hit rate + average R, shrunk under 30 calls). The blend is an ordering, not a grade, so the page prints the record's own
// numbers and this line instead of the blend.
export const ORDER_LINES = Object.freeze({
  callers: "Ordered by average R, pulled toward zero for short records, then profit factor.",
  agents: "Live trades as booked at the fill, not a call record. Ordered by win rate and profit factor, pulled toward zero for few trades.",
  desks: "Ordered by the members’ closed calls combined: hit rate and average R, pulled toward zero under 30 calls.",
});

// Graded-exit variants retired under their own pre-registered bar (graded-exit-prereg.md "Fails"),
// with the day and the reason as recorded in docs/research/pipeline-stages.json (proofCopy.test.mjs
// pins the two together). Retired is final: the scoreboard keeps grading the line, and /proof + the
// strategy shelf say Retired even if the read's verdict later comes back. Display only.
export const RETIRED_GRADED_EXITS = Object.freeze({
  basis_x_cvd: Object.freeze({ on: "2026-10-26", why: "the read fell to PROMISING, below PREDICTIVE" }),
});
export const retiredGradedExit = (axis) => RETIRED_GRADED_EXITS[axis] || null;
export const retiredLine = (r) =>
  r ? `Retired ${new Date(`${r.on}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}: ${r.why}. The paper wallet stays as a record.` : "";

// ── The /proof headline: names a strategy only while the registry says it is live (borst 2026-12-23) ─────────────────────
// `live` is set by hand (readPipeline.mjs isLive); no number earns it. None live, or an unread / stale board = no claim.
// The key is still called `cleared`: the landing page (another repo) reads it. Never says "proven".
export const HEADLINE_DEFAULT = Object.freeze({ cleared: false, title: "", sub: "" });
/** The one sentence under /proof's header: one copy for the page and its boot snapshot (proofSnapshot.mjs). */
export const PROOF_LINE = "Every strategy, $100 risked per trade, after fees and funding. Losers stay up. This public scoreboard runs on paper. You can copy a strategy into Paper, Assisted or Live.";
export const HEADLINE_MAX_AGE_MS = 6 * 3600000; // the scoreboard is cached 1h; older than this = no claim
const asOfDay = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * @param {object|null} scorecard the served /intel/axis-backtest payload
 * @param {number} now
 * @param {{ live?: (axis: string) => boolean }} opts tests hand in their own switch
 */
export function proofHeadline(scorecard, now = Date.now(), { live = isLive } = {}) {
  if (!scorecard || scorecard.failed || !Array.isArray(scorecard?.pipeline?.reads)) return HEADLINE_DEFAULT;
  const asOf = Date.parse(scorecard.asOf);
  if (!Number.isFinite(asOf) || now - asOf > HEADLINE_MAX_AGE_MS || asOf - now > 10 * 60000) return HEADLINE_DEFAULT;
  const on = scorecard.pipeline.reads.filter((r) => r && typeof r.axis === "string" && live(r.axis) === true);
  if (!on.length) return HEADLINE_DEFAULT;
  const labels = new Map((Array.isArray(scorecard.axes) ? scorecard.axes : []).map((a) => [a?.name, a?.label]));
  const names = on.map((r) => (labels.get(r.axis) && splitLabel(labels.get(r.axis)).main) || r.axis);
  return { cleared: true, axes: on.map((r) => r.axis), title: `Live now: ${names.join(", ")}.`,
    sub: `Switched live by hand. Its whole record is below, losses included. As of ${asOfDay(asOf)}.` };
}

// ── The words, in plain English (borst, 2026-11-05) ──────────────
// /proof's labels and units, one short line each, shown right above the signal board where they first
// appear (the board's tier tooltips can't be hovered on a phone). Never says "proven" or "edge" of a
// tier: PREDICTIVE grades a read, not a strategy. proofCopy.test.mjs pins every board tier word here.
export const PLAIN_WORDS = Object.freeze([
  Object.freeze({ term: "R", text: "a result measured in the risk taken. +1R won what was risked, −1R lost it." }),
  Object.freeze({ term: "Expectancy", text: "what an average trade made, in R, after fees and funding. Above zero, it made money." }),
  Object.freeze({ term: "R:R", text: "the average win against the average loss. 1.5:1 = a win made 1.5 times what a loss cost." }),
  Object.freeze({ term: "bps", text: "hundredths of a percent. 100 bps = 1%." }),
  Object.freeze({ term: "PREDICTIVE", text: "held up in both halves of the record. A signal worth testing, not yet a way to make money." }),
  Object.freeze({ term: "PROMISING", text: "positive so far, not yet steady." }),
  Object.freeze({ term: "NOISE", text: "flat or losing. It stays on the board: we publish the misses." }),
  Object.freeze({ term: "ACCRUING", text: "not enough data yet to say." }),
  Object.freeze({ term: "new data", text: "events after a strategy started counting. The history it was picked on is kept apart." }),
  Object.freeze({ term: "random entry", text: "the same trade at a random hour, same coins and side, 300 times. The number to compare a strategy with, instead of zero." }),
  Object.freeze({ term: "holdout", text: "8 coins a strategy was never picked on, counted on their own line." }),
]);

// ── Our engine callers, one plain line each (borst, 2026-11-06) ────────────────────────────────────
// What each engine wallet trades, from its own posted notes, under its record in /proof's engine fold. Keyed by
// lowercased wallet; every key is an ENGINE_CALLER_ADDRESSES wallet (pinned by proofCopy.test.mjs). Describes the
// rule only: never a promise about results (the record next to it is the result, losses included).
// 2026-12-03: Ember is v3.1.0 (short-only shelf flush), Ember M is B-INV v1.2.0 (short-only trap hunter); the v2.3.0
// breaks and the half-off ladder are scrapped. The third wallet's note is unchanged.
export const ENGINE_NOTES = Object.freeze({
  "0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4": "Shorts only. A 1h close below the prior 24h shelf, with volume, enters just under the shelf, or straight in on a hard flush. One target at 1.5R.",
  "0x493dc0ce72b8b761844cb25bc17b6aff9a28c086": "Shorts only. Fades a failed long breakout: a 1h pierce above the prior 24h resistance that closes back below it. One target at 0.75R.",
  "0xbce4b16be2088696d11d271ad29149f2dd97f432": "Two scanners: shorts under a broken 24h shelf in a 4h downtrend, and band + RSI momentum with the 4h trend. Half off at 1.5R, the rest trails 1R behind.",
  "0x76a22635ecd0e86c555ccd2202d250d82f3bb17b": "Our in-house signal, both sides. Its rule stays sealed for now: only its fingerprint is public. One target at 1.5R, closed after 7 days at the latest.",
});
export const engineNote = (wallet) => ENGINE_NOTES[String(wallet || "").toLowerCase()] || null;
