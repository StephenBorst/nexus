// ── Thesis grading + caller aggregation ──
// The trustless core: grade every PUBLIC call against public price (first-touch
// TP-vs-SL) and aggregate per wallet. Lifted out of index.js's fetch handler
// (migration rules in shared.mjs).
//
// NOT folded into routes-theses.mjs on purpose: these are shared infrastructure, not
// theses-exclusive. gradedStatusOf/fetchGradeHistory drive the OG card routes,
// computeCallerStats also scores Desks, and gradePublicTheses is driven by the hourly
// cron. Burying them in a route slice would force index.js to import back out of a
// module it dispatches to.
//
// ⚠️ Pure move — logic byte-identical to what shipped.
import { notifyResolution, notifyFillEvent, announceOnce } from "./resolutions.mjs";
import { editLabRecord, readLabRecord } from "./labWrite.mjs";
import { withLock, LOCK_KEYS, LockBusy, LockError } from "./lock.mjs";
import { voidGrade } from "./marketGone.mjs";
import { recordRisk } from "../../app/lib/recordRisk.mjs";
import { excursionR } from "../../app/lib/excursion.mjs";
import { halfRLevel, callInvalidReason } from "../../app/lib/callMath.mjs";
import { fillEvents } from "./callStatus.mjs";
import {
  gradeCall, entryFill, classifyRegime, callAlignment, regimeBucketsOf, regimeBuckets,
  regimeEdge, planQuality, planSummary, expectancyStats, convictionCalibration, rankCaller,
  consensusBySymbol, stanceAtPost, classifyContrarian, aggregateSideRecord, contrarianEdgeScore,
  classifyMacro,
} from "./logic.mjs";
import { REGIME_PAD_S, makeGradeCandles, candlesForCall, callWindow, gradeSymbol, neededFrom } from "./gradeCandles.mjs";
import { loadMinuteWindow } from "./minuteCandles.mjs";
import { reconcileMinuteIndex } from "./minuteIndex.mjs";
import { isMinuteGraded } from "../../app/lib/minuteGrade.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { listAllKeys } from "./kvList.mjs"; // every lab:* record, past KV's 1000-key page (2026-11-27)

// Candle pages one grading pass may fetch. The hourly cron can take a whole cold backfill (67 pages
// for the 27 symbols on 2026-09-27); a leaderboard read is a user waiting, so it takes less and
// leaves the rest to the next read or the cron.
export const CRON_PAGE_BUDGET = 80;
export const BOARD_PAGE_BUDGET = 24;

// A call is MACRO/event-driven when its catalyst (the "why now") classifies as a macro or
// geopolitical event — the same classifier the Macro & Events board uses. No thesis-schema
// change: the macro-events "draft thesis" sets the catalyst to the event, so it's captured
// by intent. Falls back to the notes for a macro-drafted call (notes carry the full event).
export const isMacroCall = (t) => !!(classifyMacro(t?.catalyst || "") || (t?.catalyst ? null : classifyMacro(t?.notes || "")));

// ── Historical stance snapshots (contrarian grading) ─────────────────────────
// Persist the merit-weighted consensus lean per symbol over time so a call can later
// be graded CONTRARIAN vs with-crowd against the lean that PRECEDED it. Mirrors the
// Tracked Record x-ray snapshot pattern. Keyed by BARE coin (BTC), matching the
// consensus board + the join in computeCallerStats. Spec: docs/historical-stance-snapshots-spec.md.
const STANCE_HIST_PREFIX = "stance:hist:";
const STANCE_SNAP_MIN_MS = 50 * 60 * 1000;  // ≥50min between stored snapshots (~hourly cron)
const STANCE_HIST_CAP = 240;
const STANCE_HIST_TTL = 400 * 86400;

async function readStanceHist(env, coin) {
  try { return await readSeriesStrict(env.LAB_STORE, STANCE_HIST_PREFIX + coin); } catch { return []; } // a reader: no lean this time
}

// Cron pass: snapshot the CURRENT merit-weighted lean per symbol. Only symbols with a
// real lean (a dominant side + ≥2 participants) are stored — SPLIT/thin ticks would make
// everything read "contrarian" against noise. Throttled per symbol. Best-effort.
export async function snapshotStances(env) {
  let stored = 0;
  try {
    const { entries } = await gatherStanceEntries(env);
    const consensus = consensusBySymbol(entries);
    const now = Date.now();
    for (const [coin, c] of Object.entries(consensus)) {
      if ((c.side !== "LONG" && c.side !== "SHORT") || (c.participants || 0) < 2) continue;
      // A history that can't be read is left alone (it used to be replaced by this one row), and only that coin misses the hour.
      try {
        const hist = await readSeriesStrict(env.LAB_STORE, STANCE_HIST_PREFIX + coin);
        const last = hist[hist.length - 1];
        if (last && Number.isFinite(last.t) && now - last.t < STANCE_SNAP_MIN_MS) continue;
        hist.push({ t: now, side: c.side, lean: c.lean, longWeight: c.longWeight, shortWeight: c.shortWeight, participants: c.participants });
        await env.LAB_STORE.put(STANCE_HIST_PREFIX + coin, JSON.stringify(hist.slice(-STANCE_HIST_CAP)), { expirationTtl: STANCE_HIST_TTL });
        stored++;
      } catch (e) { console.error("[stances]", coin, String(e?.message || e)); }
    }
  } catch (e) { console.error("[stances] snapshot", e.message); }
  return stored;
}

// Grade every PUBLIC thesis call against public price (first-touch TP-vs-SL via
// gradeCall in logic.mjs) and aggregate per wallet → { wallet: {calls,wins,rSum} }.
// Shared by the human-caller leaderboard AND Desk scoring so the two never drift.
// PENDING/INVALID are excluded from the record (same rule as the board).
// gradeCall outcome → the objective card status. Kept trivial + pure so the mapping
// is obvious: a WIN is first-touch of TP, a LOSS is first-touch of SL (or same-candle,
// conservatively). PENDING means neither level has been touched yet → still ACTIVE.
export function gradedStatusOf(outcome) {
  return outcome === "WIN" ? "HIT_TP" : outcome === "LOSS" ? "STOPPED_OUT" : outcome === "EXPIRED" ? "EXPIRED" : "ACTIVE";
}

// The grader that wrote a stamp. Bumped when the rules or the candle window change, so every
// stamp from an older grader is re-derived once by the next pass. Cards trust a stamp only when
// it carries this version.
//   2 = graded on the call's own window (gradeCandles.mjs, 2026-09-28): before it, calls stamped
//       more than 60 days after they were posted were graded on a window that started after the
//       post, and a client save could write a stamp itself.
//   3 = the entry must trade (logic.mjs gradeCall, 2026-09-29): an entry away from the market is
//       graded from the hour price reaches it, and never counts if it never does.
//   (no bump, 2026-10-11) the market at the post = the mark read at publish (`publishMark`). It only
//       exists on calls published from that day, so no stored stamp was made under another rule.
//   (no bump, 2026-10-12) a declared split exit (`exitPlan: "SPLIT_50"`, gradeCall). No call published
//       before carries it, so no stored stamp was made under another rule.
//   (no bump, 2026-11-06) a declared time stop (`timeStopH`, callMath timeStopPlan). Read only on calls
//       published from TIME_STOP_FROM_MS, so no stored stamp was made under another rule.
export const GRADE_V = 3;

// The plan-quality rules that wrote `planScore`/`planFlags`. Plan quality describes the moment of the
// post, so it's stamped once; a bump re-derives every stamp inside the stamping horizon once.
//   2 = LATE_ENTRY only on a call graded as filled at the post (2026-10-12): a resting limit bid
//       under the market used to lose 30 points for being a resting order.
export const PLAN_V = 2;
export const isCurrentStamp = (t) => (t?.gradedOutcome === "WIN" || t?.gradedOutcome === "LOSS") && t?.gradeV === GRADE_V;
// Done for good: graded, or its declared fill window closed with no fill (EXPIRED, 2026-11-16). An
// expired call is NOT a grade (it counts in no record), but no grader needs to look at it again.
export const isSettled = (t) => isCurrentStamp(t) || (t?.fillState === "EXPIRED" && t?.gradeV === GRADE_V);
/** The card status a call's stamps say. */
export const statusOfCall = (t) => (t?.fillState === "EXPIRED" ? "EXPIRED" : gradedStatusOf(t?.gradedOutcome));

// The fields a grading pass writes on a public call. When it writes back, it copies ONLY these onto
// a fresh read of the record, so a save that landed during the pass isn't overwritten.
// Two writers since minute grading (2026-11-12, app/lib/minuteGrade.mjs), each owning its own fields
// on a minute-graded call so neither copies a stale value over the other's:
//   GRADE_FIELDS — the grade and the fill: the hourly pass on an hourly call, the minute grader
//                  (minuteGrader.mjs) on a minute-graded one.
//   PLAN_FIELDS  — plan quality + regime, read from the hourly bars before the post: the hourly pass.
export const GRADE_FIELDS = ["gradedOutcome", "gradedR", "gradedAt", "gradeV", "exitedAt", "exitReason", "fillState", "filledAt", "tp1HitAt", "trailStop", "halfRAt", "expiredAt", "expiredReason", "status", "maeR", "mfeR"];
export const PLAN_FIELDS = ["planScore", "planFlags", "planV", "regimeTrend", "regimeVol", "regimeAlign"];
export const PASS_FIELDS = [...GRADE_FIELDS, ...PLAN_FIELDS];

/**
 * Stamp one fresh grade onto an unresolved call (the hourly pass and the minute grader share it).
 * Returns { changed, resolved: {outcome, r} | null (a new grade, to announce), regraded (an older
 * stamp corrected or dropped: never announced), fills: fill-event kinds (callStatus.mjs) }.
 */
export function applyGrade(t, g, cd, nowMs = Date.now()) {
  let changed = false, resolved = null, regraded = false;
  const had = t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS";
  if (g && g.outcome === "EXPIRED") {
    // The declared fill window closed with no fill (callMath fillWindowPlan). Not a grade: no
    // gradedOutcome, nothing announced as a win or a loss; the fill event "EXPIRED" tells the owner.
    const before = `${t.fillState}|${t.expiredAt}|${t.expiredReason}|${t.gradeV}`;
    if (had) { delete t.gradedOutcome; delete t.gradedR; delete t.gradedAt; delete t.exitedAt; delete t.exitReason; regraded = true; }
    const wasExpired = t.fillState === "EXPIRED";
    t.fillState = "EXPIRED"; t.expiredAt = g.expiredAt * 1000; t.expiredReason = g.expiredReason; t.gradeV = GRADE_V;
    delete t.filledAt; delete t.tp1HitAt; delete t.trailStop;
    if (t.status !== "EXPIRED") t.status = "EXPIRED";
    changed = had || before !== `${t.fillState}|${t.expiredAt}|${t.expiredReason}|${t.gradeV}`;
    return { changed, resolved: null, regraded, fills: wasExpired ? [] : ["EXPIRED"] };
  }
  if (t.fillState === "EXPIRED") { delete t.expiredAt; delete t.expiredReason; changed = true; }
  if (g.outcome === "WIN" || g.outcome === "LOSS") {
    if (!had || t.gradedOutcome !== g.outcome) t.gradedAt = nowMs;
    t.gradedOutcome = g.outcome;
    t.gradedR = g.r;
    t.gradeV = GRADE_V;
    t.exitedAt = g.exitAt ? g.exitAt * 1000 : null;
    if (g.exitReason) t.exitReason = g.exitReason; else delete t.exitReason; // "TIME": a declared time stop closed it
    changed = true;
    if (had) regraded = true;
    else resolved = { outcome: g.outcome, r: g.r };
  } else if (had) {
    // An old stamp the call's own window doesn't support: it goes, and the call grades live.
    delete t.gradedOutcome; delete t.gradedR; delete t.gradedAt; delete t.gradeV; delete t.exitedAt; delete t.exitReason;
    changed = true; regraded = true;
  }
  const before = { fillState: t.fillState, tp1HitAt: t.tp1HitAt, halfRAt: t.halfRAt };
  const fills = [];
  if (applyFillStamp(t, g, cd)) { changed = true; fills.push(...fillEvents(before, t)); }
  if (stampExcursion(t, g, cd)) changed = true;
  const status = statusOfCall(t);
  if (t.status !== status) { t.status = status; changed = true; }
  return { changed, resolved, regraded, fills };
}

const sameResult = (a, b) => a.gradedOutcome === b.gradedOutcome && a.fillState === b.fillState;

/**
 * Write a pass's results onto a FRESH read of the record, copying only `fieldsFor(call)` (null =
 * nothing) for each public call: an owner's save during the pass (a new call, a timeline note), or the
 * other grading pass's fields, must not be lost to this older copy.
 * As the record's only writer (labWrite.mjs withLabRecord). Throws, with nothing written, when the record can't be read again: the older
 * copy used to be written back whole. A call that is ALREADY settled keeps its result: a run that worked from a copy from before it
 * can't change or undo it. Returns the ids that were already settled, so the caller doesn't announce them.
 * @returns {Promise<Set<string>>}
 */
export async function writePassFields(env, key, data, fieldsFor) {
  const already = new Set(), wallet = key.replace("lab:", "");
  await editLabRecord(env, wallet, (theses) => {
    const mine = new Map((data.theses || []).filter((x) => x && x.id).map((x) => [x.id, x]));
    let n = 0;
    for (const ft of theses) {
      const m = ft && ft.isPublic ? mine.get(ft.id) : null;
      let fields = m ? fieldsFor(m) : null;
      if (!fields) continue;
      if (isSettled(ft)) {
        already.add(ft.id);
        if (!sameResult(ft, m)) fields = fields.filter((k) => !GRADE_FIELDS.includes(k));
      }
      for (const k of fields) { if (m[k] === undefined) delete ft[k]; else ft[k] = m[k]; }
      n++;
    }
    return n;
  });
  return already;
}

// Where an UNRESOLVED call's entry stands, so a card never shows a live P&L for an order that never
// filled. "WORKING" = the entry hasn't traded (a resting order); "OPEN" = it has, `filledAt` = the post
// time or the start of the hour it filled in. Same rule gradeCall grades on (entryFill in logic.mjs).
// A declared split whose TP1 half has closed also carries `tp1HitAt` (ms, the start of that hour)
// while its runner is open. A graded or invalid call carries none of these: it's closed, or it's not
// a call. Display only: nothing ranks on it. Returns true when the call changed.
/** The start (sec) of the first bar after the fill that traded +0.5R, or null (callMath halfRLevel). */
export function halfRReachedAt(t, cd, f) {
  const lvl = halfRLevel(t);
  if (lvl == null || !cd || !Array.isArray(cd.t)) return null;
  const long = String(t.direction).toUpperCase() === "LONG";
  for (let k = f.fillIdx >= 0 ? f.fillIdx + 1 : f.next; k < cd.t.length; k++) {
    if (long ? cd.h[k] >= lvl : cd.l[k] <= lvl) return cd.t[k];
  }
  return null;
}

/**
 * MAE / MFE in R while the call was open (app/lib/excursion.mjs): from the bars after the fill bar to the exit bar
 * (or the latest bar while open), the exit bar only up to the call's own levels. Display only. null = not filled /
 * not readable. Returns { maeR, mfeR } | null.
 */
export function callExcursion(t, g, cd) {
  if (!cd || !Array.isArray(cd.t) || !g || !(g.outcome === "WIN" || g.outcome === "LOSS" || g.outcome === "PENDING")) return null;
  const f = entryFill(t, cd);
  if (!f.filled) return null;
  const entry = Number(t.entryPrice), risk = Math.abs(entry - Number(t.stopLoss));
  if (!(entry > 0) || !(risk > 0)) return null;
  const start = f.fillIdx >= 0 ? f.fillIdx + 1 : f.next;
  if (!(start < cd.t.length)) return null;
  const closed = g.outcome === "WIN" || g.outcome === "LOSS";
  const exitAbs = closed && g.exitAt ? cd.t.indexOf(g.exitAt) : -1;
  if (closed && exitAbs < start) return null;          // the exit bar isn't in these bars: nothing honest to say
  const long = String(t.direction).toUpperCase() === "LONG";
  // At a target the trade closed there (TP1, or TP2 for a runner that reached it); any other exit caps at its own R.
  const atTarget = g.outcome === "WIN" && !g.exitReason;
  const tp2 = Number(t.takeProfit2), tpR = (px) => Math.abs(px - entry) / risk;
  const maxFavor = atTarget ? (g.legs?.runner === "TP2" && tp2 > 0 ? tpR(tp2) : tpR(Number(t.takeProfit1))) : Math.max(Number(g.r) || 0, 0);
  const end = closed ? exitAbs : cd.t.length - 1;
  return excursionR({
    long, entry, risk, highs: cd.h.slice(start, end + 1), lows: cd.l.slice(start, end + 1),
    exitBar: closed ? exitAbs - start : null, maxAdverse: 1, maxFavor,
  });
}

/** Stamp `maeR` / `mfeR` (GRADE_FIELDS). Returns true when they changed. */
export function stampExcursion(t, g, cd) {
  const x = callExcursion(t, g, cd);
  const before = `${t.maeR}|${t.mfeR}`;
  if (x) { t.maeR = x.maeR; t.mfeR = x.mfeR; } else { delete t.maeR; delete t.mfeR; }
  return `${t.maeR}|${t.mfeR}` !== before;
}

export function applyFillStamp(t, g, cd) {
  const before = `${t.fillState}|${t.filledAt}|${t.tp1HitAt}|${t.halfRAt}`;
  const trailBefore = t.trailStop;
  if (g && g.outcome === "PENDING") {
    const f = entryFill(t, cd);
    if (f.filled) { t.fillState = "OPEN"; t.filledAt = f.fillSec * 1000; }
    else { t.fillState = "WORKING"; delete t.filledAt; }
    if (g.tp1At) t.tp1HitAt = g.tp1At * 1000; else delete t.tp1HitAt;
    // A breakeven runner's trail while it's open (callMath beRunnerPlan): display + the minute trigger.
    if (Number(g.trail) > 0) t.trailStop = g.trail; else delete t.trailStop;
    // +0.5R reached while open (callMath halfRLevel): the first bar after the fill that traded it. Kept once set.
    if (f.filled && !t.halfRAt) { const at = halfRReachedAt(t, cd, f); if (at) t.halfRAt = at * 1000; }
  } else {
    delete t.fillState; delete t.filledAt; delete t.tp1HitAt; delete t.trailStop; delete t.halfRAt;
  }
  return `${t.fillState}|${t.filledAt}|${t.tp1HitAt}|${t.halfRAt}` !== before || t.trailStop !== trailBefore;
}

// The hour a graded call closed (ms), from a re-grade on the same candles. Only when the re-grade
// agrees with the stamp: a stamp is final, and an exit from a different outcome isn't this call's.
// null = derived, not available (the grade disagrees, or the candles don't reach the exit), so the
// pass doesn't come back for it every hour. Hold time = exitedAt − filledAt / createdAt.
export function stampExit(t, g) {
  t.exitedAt = g && g.outcome === t.gradedOutcome && g.exitAt ? g.exitAt * 1000 : null;
}

// 1h OHLC from REGIME_PAD_S before the call to now, for gradeCall. Every grader (this cron, the
// leaderboard, the permalink and the share card) reads the SAME per-symbol candle store
// (gradeCandles.mjs), so a call can't be graded one way on its card and another on the board.
// ⚠️ The window starts REGIME_PAD_S *before* the call, not at the call. Grading only
// needs candles from the call forward, but regime attribution + plan quality describe
// the market the call was posted INTO, which lives entirely in the bars before it.
// Without the pad, classifyRegime returns null for every call (nothing precedes it).
// Closes (`c`) are kept for the same reason — gradeCall only reads highs/lows.
export { REGIME_PAD_S };

// Plan-quality flags, phrased for a trader looking at a DRAFT (POST /theses/advice)
// rather than a graded record — present tense, and each one names the fix.
export const ADVICE_FLAG_TEXT = {
  LATE_ENTRY: "Price is already more than half your risk past this entry, but close enough to count as filled now. That fill isn't on offer: enter at the market, or move the entry far enough to rest as an order.",
  STOP_IN_NOISE: "Your stop sits inside a single bar's normal range — this is a coin flip on noise, not on the idea.",
  STOP_TOO_WIDE: "That stop is too wide to be risk control. Cut the size instead.",
  RR_MISMATCH: "Your stated R:R doesn't match these levels — the record will be settled on the levels.",
  BAD_LEVELS: "Your target or stop is on the wrong side of entry.",
};

// Candles for ONE call from the hour it was posted (the old version capped the window at 60 days,
// in one request). null = not gradeable yet (no candles back to the post, or Orderly refused):
// callers keep the stored status and try again later. The thesis FORM stores BARE tickers
// ("BTC"); gradeSymbol maps them to the Orderly perp id, which /tv/history needs.
// A minute-graded call (app/lib/minuteGrade.mjs) reads the 1-minute archive the minute grader keeps
// (read-only: no Orderly call on a read), so the page, its card and /verify grade it on the same bars.
export async function fetchGradeHistory(symbol, createdAt, env, opts = {}) {
  if (!env) return null;
  try {
    if (isMinuteGraded({ createdAt })) return await loadMinuteWindow(env, symbol, createdAt);
    return await candlesForCall(env, symbol, createdAt, opts);
  }
  catch (e) { console.error("[grade] history", symbol, String((e && e.message) || e)); return null; }
}

// Cron pass: objectively resolve every PUBLIC thesis from public price and STAMP the
// result onto the stored record — gradedOutcome (WIN/LOSS), gradedR, gradedAt. This is
// what makes "it grades itself" true on the CARD, not just the leaderboard: the badge
// reads the stamp, never a self-report. Single writer (cron) = no race with the user's
// own edits, and we only write a wallet back when something actually changed.
//
// One pass at a time (NexusLock), and one wallet that can't be read or saved is counted and left for the next hour: it used to end
// the pass there, so every wallet after it waited too (2026-12-27).
export async function gradePublicTheses(env, opts) { return (await runGradePass(env, opts)).graded; }

/**
 * The pass, with what it found: { graded, voided, wallets, unread: [wallet], openSymbols: [PERP_X_USDC], noPrices: { symbol: calls } },
 * or { skipped: "busy" }. Throws only when the list of wallets can't be read. `gone` = markets confirmed gone (marketGone.mjs): their
 * calls close as void; omitted = none do.
 */
export async function runGradePass(env, opts = {}) {
  try { return await withLock(env, LOCK_KEYS.settlePass(), () => gradePass(env, opts), { ttlMs: 600_000, waitMs: 0 }); }
  catch (e) {
    if (e instanceof LockBusy) return { skipped: "busy", graded: 0, voided: 0 };
    if (!(e instanceof LockError)) throw e;
    console.error("[grade] lock out of reach, running without it:", String(e?.message || e));
    return gradePass(env, opts);
  }
}

async function gradePass(env, { gone = null, now = Date.now, sleep } = {}) {
  const listed = { keys: await listAllKeys(env.LAB_STORE, "lab:") };
  let graded = 0, regraded = 0, voided = 0, walletsWritten = 0;
  const unread = [], open = new Set(), noPrices = {};
  // One candle-store run for the whole pass: each symbol is loaded once and extended back to the
  // oldest call that needs it, within the run's page budget.
  const gc = makeGradeCandles(env, { budget: CRON_PAGE_BUDGET, nowMs: now });
  const openMinute = [];   // minute-graded calls still open: their index keys are re-checked below
  for (const key of listed.keys) {
    const wallet = key.name.replace("lab:", "");
    try {
    const data = await readLabRecord(env.LAB_STORE, wallet);
    if (!data) continue;
    let changed = false;
    // Collected, not dispatched inline: a resolution must only be announced once the
    // stamp is actually persisted (see resolutions.mjs).
    const justResolved = [];
    const justFilled = [];   // resting orders that traded, split calls whose TP1 half closed (callStatus.mjs)
    for (const t of (data.theses || [])) {
      if (!t || !t.isPublic || !t.symbol || !t.createdAt || t.duplicateOf) continue; // copies: graded in their owner's record
      // A minute-graded call's grade + fill are the minute grader's (minuteGrader.mjs): this pass only
      // stamps its plan quality + regime (hourly bars before the post) and keeps it in the open index.
      const minute = isMinuteGraded(t);
      // A published call's status is the server's grade, never a self-mark (callLock.mjs): a legacy
      // "HIT_TP" or "INVALIDATED" the owner typed reads as live until the grade lands.
      const derived = statusOfCall(t);
      if (!minute && t.status !== derived) { t.status = derived; changed = true; }
      const resolved = isSettled(t); // a stamp from this grader is final (graded, or expired unfilled)
      if (minute && !resolved) openMinute.push({ wallet, t });
      if (!resolved && gradeSymbol(t.symbol) && !callInvalidReason(t)) open.add(gradeSymbol(t.symbol));
      // Plan quality + regime are properties of the MOMENT THE CALL WAS POSTED, so
      // they're stamped once and never revisited — including on already-resolved
      // calls that predate this feature (backfill). Skipped beyond the history
      // horizon, where the candles we'd need no longer come back.
      const stampable = (t.planScore === undefined || t.planV !== PLAN_V) && t.createdAt > now() - 60 * 86400 * 1000;
      // Exit time (2026-10-22): a call graded before the stamp existed gets it once, from the same
      // candles. undefined = never derived; null = derived and not available.
      const needsExit = !minute && resolved && t.exitedAt === undefined;
      if (minute ? !stampable : (resolved && !stampable && !needsExit)) continue;

      // null = the candles don't reach back to this call yet (budget / Orderly refusal): leave it
      // for the next run rather than grade or stamp it on a partial window.
      const cd = await candlesForCall(env, t.symbol, t.createdAt, { gc });
      if (!cd) {
        if (resolved || minute) continue;
        const gradeVoid = voidGrade(t, null, null, gone, now());
        if (gradeVoid) { const r = applyGrade(t, gradeVoid, null, now()); changed = true; voided++; for (const kind of r.fills) justFilled.push({ t, kind }); }
        else if (!callInvalidReason(t)) { const s = gradeSymbol(t.symbol) || String(t.symbol).slice(0, 24); noPrices[s] = (noPrices[s] || 0) + 1; }
        continue;
      }

      if (stampable) {
        const pq = planQuality(t, cd);
        if (pq) { t.planScore = pq.score; t.planFlags = pq.flags; }
        else { delete t.planScore; delete t.planFlags; }
        t.planV = PLAN_V;
        const reg = classifyRegime(cd, Math.floor(t.createdAt / 1000));
        if (reg) {
          t.regimeTrend = reg.trend;
          t.regimeVol = reg.vol;
          t.regimeAlign = callAlignment(t.direction, reg);
        }
        // Stamp even when unscoreable (the candles were there), so a malformed call isn't re-fetched forever.
        if (t.planScore === undefined) t.planScore = null;
        changed = true;
      }

      if (needsExit) {
        stampExit(t, gradeCall(t, cd));
        changed = true;
      }

      if (!resolved && !minute) {
        const g = gradeCall(t, cd), gradeVoid = voidGrade(t, cd, g, gone, now());
        const r = applyGrade(t, gradeVoid || g, cd, now());
        if (gradeVoid) voided++;
        if (r.changed) changed = true;
        if (r.regraded) regraded++;
        if (r.resolved) { graded++; justResolved.push({ t, ...r.resolved }); } // corrections aren't announced
        for (const kind of r.fills) justFilled.push({ t, kind });
      }
    }
    if (changed) {
      // A minute-graded call's grade fields are the minute grader's: only its plan fields go back.
      const already = await writePassFields(env, key.name, data, (m) => (isMinuteGraded(m) ? PLAN_FIELDS : PASS_FIELDS)); walletsWritten++;
      // Only now that the grade is durable. If the put throws we skip the fan-out and
      // the next pass re-resolves cleanly — better a late notification than a phantom
      // one for a grade that was never saved.
      for (const ev of justFilled) {
        if (!already.has(ev.t.id)) await announceOnce(env, wallet, ev.t.id, ev.kind, () => notifyFillEvent(env, wallet, ev.t, ev.kind, { sleep }));
      }
      for (const rz of justResolved) {
        if (!already.has(rz.t.id)) await announceOnce(env, wallet, rz.t.id, "graded", () => notifyResolution(env, wallet, rz.t, rz.outcome, rz.r, { sleep }));
      }
    }
    } catch (e) { unread.push(wallet); console.error("[grade] left for the next pass:", wallet, String(e?.message || e)); }
  }
  await gc.flush();
  let indexed = 0;
  try { indexed = await reconcileMinuteIndex(env.LAB_STORE, openMinute); }
  catch (e) { console.error("[grade] minute index reconcile failed:", String(e?.message || e)); }
  console.log(`[grade] resolved ${graded} calls (${regraded} older stamps re-derived) across ${walletsWritten} wallets · ${gc.pagesUsed()} candle pages · ${openMinute.length} open minute-graded (${indexed} re-indexed)`);
  return { graded, voided, wallets: listed.keys.length, unread, openSymbols: [...open], noPrices };
}

// `_unusedHorizonS` is kept only so existing callers' arguments still line up: the window is no
// longer a fixed horizon, it's each call's own (see below).
export async function computeCallerStats(env, _unusedHorizonS = 30 * 86400, opts = {}) {
  const onlyWallet = opts.onlyWallet ? String(opts.onlyWallet).toLowerCase() : null;
  const listed = { keys: await listAllKeys(env.LAB_STORE, "lab:") };
  const calls = [];
  for (const key of listed.keys) {
    const wallet = key.name.replace("lab:", "");
    // Single-wallet readouts (the process x-ray) skip every other wallet's KV read.
    if (onlyWallet && wallet.toLowerCase() !== onlyWallet) continue;
    const raw = await env.LAB_STORE.get(key.name);
    if (!raw) continue;
    let data; try { data = JSON.parse(raw); } catch { continue; }
    for (const t of (data.theses || [])) {
      // A copy of a call another wallet is proven to have made (callDedupe.mjs) isn't this wallet's.
      if (t.isPublic && t.symbol && t.createdAt && !t.duplicateOf) calls.push({ wallet, t });
    }
  }
  // Each call is graded on the price from the hour it was posted. Every symbol's candle store
  // (gradeCandles.mjs, shared with the cron, the permalink and the share card) reaches back to that
  // symbol's OLDEST call. This used to be ONE fixed window per symbol, [now − 30d − 50h, now], so a
  // call older than that was graded on candles that started after it: an old WIN could read as a
  // LOSS, or drop out as pending. The stores live in KV (every run warms the same ones, which is
  // what fixed the old per-read Orderly starvation), grow within a page budget, and a call whose
  // window isn't loaded yet is left out of this read rather than graded on a partial one.
  const needs = {};
  for (const { t } of calls) {
    const sym = gradeSymbol(t.symbol), from = neededFrom(t.createdAt);
    if (!sym || from == null) continue; // not a market / not a real post time: never graded
    needs[sym] = Math.min(needs[sym] ?? from, from);
  }
  const gc = makeGradeCandles(env, { budget: opts.pageBudget ?? BOARD_PAGE_BUDGET });
  const stores = await gc.ensureAll(needs);
  await gc.flush();
  // Contrarian grading is OPT-IN (opts.contrarian) so the hot stance path — gatherStanceEntries
  // → computeCallerStats for merit weights — doesn't pay for the extra KV reads. Only the
  // leaderboard + the contrarians board ask for it. Stance history is keyed by BARE coin.
  const wantContrarian = !!opts.contrarian;
  const stanceHist = {};
  if (wantContrarian) {
    const coins = [...new Set(calls.map(({ t }) => bareCoin(t.symbol)))];
    await Promise.all(coins.map(async (coin) => { stanceHist[coin] = await readStanceHist(env, coin); }));
  }
  const byWallet = {};
  for (const { wallet, t } of calls) {
    const sym = gradeSymbol(t.symbol);
    const cd = sym ? callWindow(stores[sym], t.createdAt) : null;
    // A minute-graded call counts the minute grader's stamp (server-only fields, sealed by callLock;
    // /verify re-runs it on the archived minutes). Its regime + plan still read the hourly bars, when
    // they're loaded. Every other call is graded live on this read, as before.
    const minute = isMinuteGraded(t);
    if (!minute && !cd) continue; // candles don't reach back to this call yet: not graded on this read
    const g = minute
      ? (isCurrentStamp(t) ? { outcome: t.gradedOutcome, r: Number(t.gradedR) || 0 } : { outcome: "PENDING", r: 0 })
      : gradeCall(t, cd);
    if (g.outcome === "PENDING" || g.outcome === "INVALID") continue;
    const a = byWallet[wallet] || (byWallet[wallet] = { calls: 0, wins: 0, rSum: 0, resolved: [], regimeRows: [], planScored: [], expRows: [], _macro: [], _contra: { calls: 0, wins: 0, rSum: 0 }, _crowd: { calls: 0, wins: 0, rSum: 0 } });
    a.calls += 1; if (g.outcome === "WIN") a.wins += 1; a.rSum += g.r;
    // Track (time, R) so the leaderboard can emit a cumulative-R equity curve —
    // the same trustless grade, just as a series instead of an aggregate.
    // closeAt = when it closed (the minute stamp, else this read's exit bar), for the risk read's order.
    a.resolved.push({ at: t.createdAt || 0, closeAt: minute ? Number(t.exitedAt) || 0 : (g.exitAt ? g.exitAt * 1000 : 0), r: g.r });
    // Expectancy + conviction-calibration input. conviction = the trader's own size
    // proxy: how much of the account they put at risk (riskPercent), falling back to
    // the planned asymmetry (riskReward). Lets us ask "did the bigger bets win?".
    const conviction = Number(t.riskPercent) > 0 ? Number(t.riskPercent)
      : (Number(t.riskReward) > 0 ? Number(t.riskReward) : NaN);
    a.expRows.push({ r: g.r, win: g.outcome === "WIN", conviction });
    // MACRO sub-record: the SAME graded R, but only for event-driven calls (macro catalyst).
    // Powers the macro-caller leaderboard — verifiable macro track records, graded like any call.
    if (isMacroCall(t)) a._macro.push({ r: g.r, win: g.outcome === "WIN", conviction, category: (classifyMacro(t.catalyst || t.notes || "") || {}).category || null });

    // Attribute the SAME graded R to the regime the call was posted into. Same
    // candles, same first-touch outcome — this only asks "in which market?".
    const reg = cd ? classifyRegime(cd, Math.floor((t.createdAt || 0) / 1000)) : null;
    if (reg) a.regimeRows.push({ buckets: regimeBucketsOf(t.direction, reg), r: g.r, win: g.outcome === "WIN" });
    // Process grade: was the call well-formed at post time (public-verifiable half).
    const pq = cd ? planQuality(t, cd) : null;
    if (pq) a.planScored.push(pq);

    // Contrarian attribution: was this call made AGAINST the crowd lean that PRECEDED
    // it, and did it pay? Same graded R, joined to the stance snapshot nearest-before
    // the post. Withheld (neither bucket) when there's no qualifying lean.
    if (wantContrarian) {
      const lean = stanceAtPost(stanceHist[bareCoin(t.symbol)], t.createdAt);
      const cls = classifyContrarian(t.direction, lean?.side);
      const bucket = cls === "CONTRARIAN" ? a._contra : cls === "WITH_CROWD" ? a._crowd : null;
      if (bucket) { bucket.calls += 1; if (g.outcome === "WIN") bucket.wins += 1; bucket.rSum += g.r; }
    }
  }
  for (const a of Object.values(byWallet)) {
    // Build the chronological cumulative-R series per wallet (a.rSeries).
    a.resolved.sort((x, y) => x.at - y.at);
    let run = 0;
    a.rSeries = a.resolved.map((c) => (run += c.r, Math.round(run * 100) / 100));
    a.regime = regimeBuckets(a.regimeRows);
    a.regimeEdges = {
      trend: regimeEdge(a.regime, "trend"),
      vol: regimeEdge(a.regime, "vol"),
      align: regimeEdge(a.regime, "align"),
    };
    a.plan = planSummary(a.planScored);
    a.regimeAttributed = a.regimeRows.length;
    // Expectancy-forward ranking + the conviction-calibration read.
    a.expectancy = expectancyStats(a.expRows);
    a.calibration = convictionCalibration(a.expRows);
    // Profit factor, max drawdown in R, worst losing run, expectancy range (app/lib/recordRisk.mjs).
    a.risk = recordRisk(a.resolved);
    // Aggregate the macro record (null when the wallet has posted no event-driven calls).
    a.macro = a._macro.length ? {
      calls: a._macro.length,
      wins: a._macro.filter((x) => x.win).length,
      rSum: Math.round(a._macro.reduce((s, x) => s + x.r, 0) * 100) / 100,
      expectancy: expectancyStats(a._macro),
      categories: [...new Set(a._macro.map((x) => x.category).filter(Boolean))],
    } : null;
    if (wantContrarian) {
      a.contrarianRecord = aggregateSideRecord([a._contra]);
      a.withCrowdRecord = aggregateSideRecord([a._crowd]);
      a.contrarian = contrarianEdgeScore(a.contrarianRecord, a.withCrowdRecord); // ranked score or null
    }
    delete a.resolved; delete a.regimeRows; delete a.planScored; delete a.expRows; delete a._macro; delete a._contra; delete a._crowd; // internal only
  }
  return byWallet;
}

// Bare coin (BTC) from any thesis symbol shape — the join key for stance history.
const bareCoin = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

// Merit weight per earned tier — a standoff between two Apex callers should outrank
// two anonymous wallets. Shared by every surface that weights live stances.
const MERIT_WEIGHT = { APEX: 3, SHARP: 2, SIGNAL: 1 };

// Gather every current directional STANCE across the platform — open positions
// (agents + opted-in humans) and active (unresolved, fresh) public calls — each
// weighted by the wallet's EARNED merit tier. Extracted so the disagreement board
// (/theses/contested) and the per-symbol consensus lean (/theses/consensus) read
// the SAME universe of stances and can never drift. Symbols are returned BARE
// (BTC, not PERP_BTC_USDC) so they join the mispriced board's coin key.
// Returns { entries, byWallet } — byWallet is the graded record (reused for merit
// enrichment by the caller).
export async function gatherStanceEntries(env, { freshMs = 14 * 86400 * 1000, contrarian = false } = {}) {
  const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
  const bare = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
  // contrarian is opt-in (only the contested board wants it) so the consensus poll path
  // doesn't pay the extra stance-history reads.
  const byWallet = await computeCallerStats(env, 30 * 86400, { contrarian });
  const weightOf = (w) => {
    const r = rankCaller(byWallet[w?.toLowerCase?.()] || byWallet[w] || null);
    return r ? (MERIT_WEIGHT[r.tier] || 1) : 1;
  };
  const entries = [];
  const now = Date.now();

  // 1) Open positions (agents + opted-in humans) → directional stances.
  try {
    const usersRaw = await AGENT_KV.get("agent:users");
    const users = usersRaw ? JSON.parse(usersRaw) : [];
    const states = await Promise.all(users.map(async (w) => {
      const s = await AGENT_KV.get(`agent:state:${w}`);
      return { w, p: s ? (JSON.parse(s).current_position || null) : null };
    }));
    for (const { w, p } of states) {
      if (p && !p.paper && p.symbol && p.direction) entries.push({ wallet: w, symbol: bare(p.symbol), direction: p.direction, weight: weightOf(w), source: "position" });
    }
    const humanList = await AGENT_KV.list({ prefix: "live:human:", limit: 1000 });
    const snaps = await Promise.all(humanList.keys.map(async (k) => {
      const raw = await AGENT_KV.get(k.name);
      return raw ? { wallet: k.name.slice("live:human:".length), ...JSON.parse(raw) } : null;
    }));
    for (const sn of snaps) {
      for (const p of (sn?.positions || [])) {
        if (p.symbol && p.direction) entries.push({ wallet: sn.wallet, symbol: bare(p.symbol), direction: p.direction, weight: weightOf(sn.wallet), source: "position" });
      }
    }
  } catch (e) { console.error("[stances] live positions", e.message); }

  // 2) Active (unresolved, fresh) public calls → directional stances.
  try {
    const listed = { keys: await listAllKeys(env.LAB_STORE, "lab:") };
    for (const key of listed.keys) {
      const raw = await env.LAB_STORE.get(key.name);
      if (!raw) continue;
      let data; try { data = JSON.parse(raw); } catch { continue; }
      const wallet = key.name.replace("lab:", "");
      for (const t of (data.theses || [])) {
        if (!t.isPublic || !t.symbol || !t.direction || t.duplicateOf) continue;
        if (t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS") continue; // resolved → no longer a live stance
        if (t.status === "HIT_TP" || t.status === "STOPPED_OUT" || t.status === "INVALIDATED") continue;
        if ((now - (t.createdAt || 0)) > freshMs) continue; // stale
        entries.push({ wallet, symbol: bare(t.symbol), direction: t.direction, weight: weightOf(wallet), source: "thesis" });
      }
    }
  } catch (e) { console.error("[stances] active theses", e.message); }

  return { entries, byWallet };
}
