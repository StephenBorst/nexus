// ── Where a wallet's calls stand, and the moments worth a ping ───────────────────────────────────
// Two things an agent running a strategy needs without reading a page:
//   1. callStatusRow — one call's state (WORKING / OPEN / RUNNER / UNCHECKED, or its grade) and how
//      far the live mark is from each of its levels, in % and in R. Served by GET /theses/status/:wallet.
//   2. fillEvents — what the hourly pass just changed that the owner should hear about: a resting
//      order that filled (FILL), a declared split whose first half closed (TP1). Sent like a
//      resolution (in-app + phone push + Telegram), after the record is written.
//
// Two clocks, never mixed: the STATE comes from the hourly grader's stamps (fillState, filledAt,
// tp1HitAt, gradedOutcome), the DISTANCES from a live mark. A live mark through the entry is not a
// fill until the grader says so (an hour's high/low decides that, not one mark read).
// Pure; display and alerts only. Nothing here changes a grade.
import { halfRLevel } from "../../app/lib/callMath.mjs";
const round6 = (v) => Number(v.toPrecision(6));
import { callLifecycle } from "../../app/lib/callLifecycle.mjs";
import { callR, splitPlan } from "./logic.mjs";
import { callInvalidReason } from "../../app/lib/callMath.mjs";

const r2 = (n) => Math.round(n * 100) / 100;
const bare = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/**
 * Why gradeCall will never grade this call, or null: levels on the wrong side of entry, or a declared
 * split whose TP2 falls short of TP1. Published calls are frozen, so this is permanent. (Since
 * 2026-10-22 the lock refuses a bad split at publish; calls published before can still carry one.)
 * The rule is app/lib/callMath.mjs callInvalidReason, so the cards say the same thing.
 */
export const invalidReason = callInvalidReason;

/** WIN / LOSS (graded) · INVALID (never gradeable) · CLOSED (closed another way) · WORKING · OPEN · RUNNER (split, TP1 half done) · UNCHECKED. */
export function callState(t) {
  if (t?.gradedOutcome === "WIN" || t?.gradedOutcome === "LOSS") return t.gradedOutcome;
  if (invalidReason(t)) return "INVALID";
  const lc = callLifecycle(t);
  if (lc === "OPEN" && t.tp1HitAt) return "RUNNER";
  return lc;
}

/**
 * One call as an agent reads it. `mark` = the live Orderly mark for its market, or null.
 * levels.*.pct = (level − mark) / mark, signed; levels.*.r = |level − mark| in units of the call's
 * risk (entry to stop). moveR = the open position's move in R, signed in the trade's direction.
 */
export function callStatusRow(t, mark) {
  const long = String(t.direction).toUpperCase() === "LONG";
  const entry = Number(t.entryPrice), stop = Number(t.stopLoss), tp1 = Number(t.takeProfit1), tp2 = Number(t.takeProfit2) || 0;
  const risk = Math.abs(entry - stop);
  const state = callState(t);
  const split = splitPlan(t);
  const row = {
    id: t.id, symbol: t.symbol, direction: long ? "LONG" : "SHORT",
    entryPrice: entry, stopLoss: stop, takeProfit1: tp1, takeProfit2: tp2 > 0 ? tp2 : null,
    exitPlan: t.exitPlan ?? null,
    timeStopH: t.timeStopH ?? null,
    exitReason: t.exitReason ?? null,
    // where the call started (a CALL_SOURCES id, frozen at publish; the Bracket Ticket's time-stop reminder reads it)
    startedFrom: t.startedFrom ?? null,
    plannedR: { tp1: callR(t), tp2: split && !split.invalid ? split.r2 : null },
    postedAt: t.createdAt ?? null,
    state,
    filledAt: t.filledAt ?? null,
    tp1HitAt: t.tp1HitAt ?? null,
    halfRAt: t.halfRAt ?? null,
    ...(t.fillState === "EXPIRED" || t.status === "EXPIRED" ? { expiredAt: t.expiredAt ?? null, expiredReason: t.expiredReason ?? null, fillWithinH: t.fillWithinH ?? null } : {}),
    graded: state === "WIN" || state === "LOSS" ? { outcome: state, r: t.gradedR ?? null, at: t.gradedAt ?? null, exitedAt: t.exitedAt ?? null } : null,
    ...(state === "INVALID" ? { invalidReason: invalidReason(t) } : {}),
    live: null,
  };
  const m = Number(mark);
  if (!(m > 0) || !(risk > 0) || row.graded || state === "CLOSED" || state === "INVALID") return row;
  const away = (lvl) => ({ price: lvl, pct: r2(((lvl - m) / m) * 100), r: r2(Math.abs(lvl - m) / risk) });
  row.live = { mark: m, levels: { entry: away(entry), stop: away(stop), tp1: away(tp1), ...(tp2 > 0 ? { tp2: away(tp2) } : {}) } };
  if (state === "OPEN" || state === "RUNNER") row.live.moveR = r2((long ? m - entry : entry - m) / risk);
  if (state === "WORKING") {
    // Which side of the entry the market sat on at the post vs now. A change means price has been
    // through the entry since; the hourly grade decides whether that was a fill.
    const pm = Number(t.publishMark?.px);
    row.live.crossedEntrySincePost = pm > 0 ? Math.sign(pm - entry) !== Math.sign(m - entry) : null;
  }
  return row;
}

/**
 * What the pass changed that the owner should hear about. `before` = the call's fillState and
 * tp1HitAt before the pass. A call filled AT the post isn't news (it was live from the start): FILL
 * is only a resting order that traded later (filledAt after the post).
 * @returns {("FILL"|"TP1"|"HALF_R")[]}
 */
export function fillEvents(before, t) {
  const out = [];
  if (t.fillState === "OPEN" && before?.fillState !== "OPEN" && Number(t.filledAt) > Number(t.createdAt)) out.push("FILL");
  if (t.tp1HitAt && !before?.tp1HitAt) out.push("TP1");
  if (t.halfRAt && !before?.halfRAt && !t.tp1HitAt) out.push("HALF_R");
  return out;
}

/** The words for one event. Plain, like a resolution: what happened and what's next. */
export function fillEventMessage(t, kind) {
  const sym = bare(t?.symbol), dir = String(t?.direction || "").toUpperCase();
  if (kind === "TP1") {
    const r = callR(t);
    const banked = r == null ? "" : ` · half closed +${r2(r / 2)}R`;
    if (t?.exitPlan === "SPLIT_50_BE") {
      const to = Number(t.takeProfit2) > 0 ? ` to ${t.takeProfit2}` : "";
      return { type: "call_tp1", message: `${sym} ${dir} reached TP1 ${t.takeProfit1}${banked} · runner open${to}, its stop moved to the entry ${t.entryPrice} and trails 1R behind the best close` };
    }
    return { type: "call_tp1", message: `${sym} ${dir} reached TP1 ${t.takeProfit1}${banked} · runner open to ${t.takeProfit2}, stop ${t.stopLoss}` };
  }
  if (kind === "HALF_R") {
    const lvl = halfRLevel(t);
    return { type: "call_halfr", message: `${sym} ${dir} is +0.5R${lvl ? ` (${round6(lvl)})` : ""} · still open: settled at TP1 ${t.takeProfit1} or the stop ${t.stopLoss}` };
  }
  if (kind === "EXPIRED" && t?.expiredReason === "NO_MARKET") {
    return { type: "call_expired", message: `${sym} ${dir} is void: Orderly no longer has this market, so nothing can settle the call · not a win, not a loss` };
  }
  if (kind === "EXPIRED") {
    const why = t?.expiredReason === "STOP_FIRST" ? `price reached the stop ${t.stopLoss} before the entry` : `price didn't reach the entry ${t.entryPrice} within ${t.fillWithinH}h`;
    return { type: "call_expired", message: `${sym} ${dir} order expired: ${why} · not a win, not a loss` };
  }
  return { type: "call_fill", message: `${sym} ${dir} filled at ${t.entryPrice} · the call is live and settled from here · stop ${t.stopLoss}, TP1 ${t.takeProfit1}` };
}
