// ── A paper run's 30-trade judgment, locked before trade 30 ────────────────────────────────────────
// borst, 2026-11-13: "lock the pass/fail rules (after fees, parity clean, fills match public tape) with tests
// before trade 30." The rules are docs/research/paper-judgment-level-reclaim.md, signed that day; this module is
// the same rules in code, and paperJudge.test.mjs fails if the two disagree or the page's text above Results moves.
//
// Pure: no fetch, no KV. The caller hands it the wallet's state (exec's record), its tape checks (lab-api
// paperTape.mjs `ptape:{wallet}`), the recorded hourly funding per market, and a parity report computed over the
// window `judgeWindow` names. lab-api `paperJudge.mjs` does that hourly and records a FINAL verdict once.
//
// Verdicts:
//   UNREAD    no state to read
//   ACCRUING  fewer than 30 closed trades in the run (counts only: no net, no R, until 30)
//   PENDING   30 closed, but a fill's tape check or the parity read isn't in yet
//   HELD      parity DRIFT / UNVERIFIABLE: no verdict until it's explained (not final)
//   LOST      the first trades fell out of exec's 50-row window before a verdict was recorded (not final)
//   PASS      mean net after costs > 0 bps, parity CLEAN                         (final)
//   FAIL      mean net after costs ≤ 0 bps, parity CLEAN                         (final)
//   RESET     the record was reset after the rules were signed                   (final)

import { registrationFor, PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { entryKey, exitKeyOf, TAPE_TOL_BPS } from "./paperTape.mjs";
import { fundingByHour, heldFundingBps } from "./funding.mjs";
import { PARITY_SETTLE_MS, PARITY_EARLY_MS } from "./paperParity.mjs";
import { tradeR } from "./paperRun.mjs";
import { JUDGMENT_RECORDS } from "./pipelineRecords.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS } from "./housePaper.mjs";
import { WIDE_STOP_DOC } from "./wideStop.mjs";

/** Each judged run, as its page signed it. A new run = a new dated page and a new entry, never an edit. */
const CODED_JUDGMENTS = Object.freeze({
  level_reclaim: Object.freeze({
    doc: "docs/research/paper-judgment-level-reclaim.md",
    signedAt: "2026-11-13T00:00:00Z",
    wallet: "0x95e26E980e300C34360933b849457F42c6Bd7622",
    trades: PAPER_MIN_TRADES,      // 30
    feeBps: 2.5,                   // taker, each side; frozen at signing
    tapeTolBps: TAPE_TOL_BPS,      // 10: ON_TAPE / NEAR use the paper price
    parityEarlyMs: PARITY_EARLY_MS,   // 10 min: parity's clock slack past the 30th entry
    paritySettleMs: PARITY_SETTLE_MS, // 2h: parity's settle time
    passAboveBps: 0,               // mean net > 0 = PASS
    signature: "signed",           // borst, 2026-11-13 (the page's opening line)
  }),
  // A copy of level_reclaim's rules for the oi_div_reversal_4h paper wallet (drafted 2026-11-13 at 0 trades, signed by
  // borst the same day; the signature is recorded under the page's Results). A rule entry with signature "pending"
  // shows its numbers but records no PASS or FAIL; a reset still ends the run (rule 3) either way.
  oi_div_reversal_4h: Object.freeze({
    doc: "docs/research/paper-judgment-oi-div-reversal-4h.md",
    signedAt: "2026-11-13T00:00:00Z", // the reset cut-off (rule 3): any reset after this date = RESET
    wallet: "0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD",
    trades: PAPER_MIN_TRADES,
    feeBps: 2.5,
    tapeTolBps: TAPE_TOL_BPS,
    parityEarlyMs: PARITY_EARLY_MS,
    paritySettleMs: PARITY_SETTLE_MS,
    passAboveBps: 0,
    signature: "signed",           // borst, 2026-11-13 ("signed"), recorded under the page's Results
  }),
});

// The house paper runs (docs/research/paper-judgment-house-runs.md, signed by borst 2026-11-20): one page, the same rules
// as oi_div_reversal_4h's (rules 2-7 word for word), each run judged on its own. Wallet = the run's keyless house id.
export const HOUSE_JUDGMENT_DOC = "docs/research/paper-judgment-house-runs.md";
// The runs that page names (rule 1 + its table, pinned above Results). The signed page can't grow, so a house run added
// later is judged only by a later page that names it.
export const HOUSE_JUDGED_RUNS = Object.freeze(["rsi_reset_deep", "oi_div_reversal", "confluence_follow", "oi_coil_break",
  "session_fade", "level_reclaim_tight", "spot_absorb", "btc_lead_lag", "funding_basis_split", "smart_consensus_2x",
  "shelf_breakdown_short", "bb_rsi_momentum", "session_fade_short", "oi_div_reversal_4h_long"]);
// The two batch-6 house runs (registered 2026-11-30): their own page, the house-runs rules word for word with rule 3's
// cut-off moved to the page's own date. Signed by borst 2026-12-03 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_B6 = "docs/research/paper-judgment-house-runs-batch6.md";
export const HOUSE_JUDGED_RUNS_B6 = Object.freeze(["oi_trend_confirm", "or_squeeze_break"]);
// btc_lead_lag_short (registered 2026-12-06, counting from 2026-12-07): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-07 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_BTC_LEAD_LAG_SHORT = "docs/research/paper-judgment-house-run-btc-lead-lag-short.md";
export const HOUSE_JUDGED_RUNS_BTC_LEAD_LAG_SHORT = Object.freeze(["btc_lead_lag_short"]);
// spot_lead_basis (registered 2026-12-07, counting from 2026-12-08): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-07 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_SPOT_LEAD_BASIS = "docs/research/paper-judgment-house-run-spot-lead-basis.md";
export const HOUSE_JUDGED_RUNS_SPOT_LEAD_BASIS = Object.freeze(["spot_lead_basis"]);
// spot_buys_crowded_perp (registered 2026-12-07, counting from 2026-12-08): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-07 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_SPOT_BUYS_CROWDED_PERP = "docs/research/paper-judgment-house-run-spot-buys-crowded-perp.md";
export const HOUSE_JUDGED_RUNS_SPOT_BUYS_CROWDED_PERP = Object.freeze(["spot_buys_crowded_perp"]);
// session_momentum_down_extreme (registered 2026-12-07, counting from 2026-12-09): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-07 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_SESSION_MOMENTUM_DOWN_EXTREME = "docs/research/paper-judgment-house-run-session-momentum-down-extreme.md";
export const HOUSE_JUDGED_RUNS_SESSION_MOMENTUM_DOWN_EXTREME = Object.freeze(["session_momentum_down_extreme"]);
// session_fade_up_normal (registered 2026-12-08, counting from 2026-12-09): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-08 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_SESSION_FADE_UP_NORMAL = "docs/research/paper-judgment-house-run-session-fade-up-normal.md";
export const HOUSE_JUDGED_RUNS_SESSION_FADE_UP_NORMAL = Object.freeze(["session_fade_up_normal"]);
// disbelief_squeeze_long (registered 2026-12-08, counting from 2026-12-09): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-08 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_DISBELIEF_SQUEEZE_LONG = "docs/research/paper-judgment-house-run-disbelief-squeeze-long.md";
export const HOUSE_JUDGED_RUNS_DISBELIEF_SQUEEZE_LONG = Object.freeze(["disbelief_squeeze_long"]);
// liquidation_flush_absorb (registered 2026-12-08, counting from 2026-12-09): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-08 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_LIQUIDATION_FLUSH_ABSORB = "docs/research/paper-judgment-house-run-liquidation-flush-absorb.md";
export const HOUSE_JUDGED_RUNS_LIQUIDATION_FLUSH_ABSORB = Object.freeze(["liquidation_flush_absorb"]);
// sfp_oi_trap (registered 2026-12-09, counting from 2026-12-10): its own page, the house-runs rules word for word
// with rule 3's cut-off moved to the page's own date and rule 4's funding sentence stating borst's 2026-12-06 ruling.
// Signed by borst 2026-12-09 ("signed"), recorded under the page's Results.
export const HOUSE_JUDGMENT_DOC_SFP_OI_TRAP = "docs/research/paper-judgment-house-run-sfp-oi-trap.md";
export const HOUSE_JUDGED_RUNS_SFP_OI_TRAP = Object.freeze(["sfp_oi_trap"]);
// oi_coil_break_v2 (oi-coil-break-v2-prereg.md): its own page, the sfp_oi_trap page's rules word for word with rule 3's
// cut-off moved to the page's own date. Drafted 2026-12-12; signed by borst before the registration PR merges, recorded
// under the page's Results.
export const HOUSE_JUDGMENT_DOC_OI_COIL_BREAK_V2 = "docs/research/paper-judgment-house-run-oi-coil-break-v2.md";
export const HOUSE_JUDGED_RUNS_OI_COIL_BREAK_V2 = Object.freeze(["oi_coil_break_v2"]);
// relative_reversal (registered 2026-12-18, counting from 2026-12-19): its own page, the oi_coil_break_v2 page's rules word
// for word with rule 3's cut-off moved to the page's own date. Signed by borst 2026-12-18 ("Signed as written"), recorded
// under the page's Results.
export const HOUSE_JUDGMENT_DOC_RELATIVE_REVERSAL = "docs/research/paper-judgment-house-run-relative-reversal.md";
export const HOUSE_JUDGED_RUNS_RELATIVE_REVERSAL = Object.freeze(["relative_reversal"]);
// oi_coil_break_okx (registered 2026-12-22, counting from 2026-12-23): its own page, the oi_coil_break_v2 page's rules word
// for word with rule 3's cut-off moved to the page's own date. Signed with the registration, recorded under its Results.
export const HOUSE_JUDGMENT_DOC_OI_COIL_BREAK_OKX = "docs/research/paper-judgment-house-run-oi-coil-break-okx.md";
export const HOUSE_JUDGED_RUNS_OI_COIL_BREAK_OKX = Object.freeze(["oi_coil_break_okx"]);
// Bots with no page of their own (borst 2026-12-22): the ruling fixes the first-30 arithmetic once, for all of them. A new
// bot adds its line to that page's table and its name here, in the PR that starts it. No signature.
export const OPEN_OBSERVATORY_DOC = "docs/research/open-observatory.md";
export const HOUSE_RUNS_OPEN = Object.freeze(["session_momentum", "basis_relative_fade", "range_z_fade", "xs_regime_momo", "oi_flush_snap"]);
const HOUSE_PAGES = Object.freeze([
  { runs: HOUSE_JUDGED_RUNS, doc: HOUSE_JUDGMENT_DOC, signedAt: "2026-11-20T00:00:00Z" },    // borst, 2026-11-20 ("signed")
  { runs: HOUSE_JUDGED_RUNS_B6, doc: HOUSE_JUDGMENT_DOC_B6, signedAt: "2026-12-03T00:00:00Z" }, // borst, 2026-12-03 ("signed")
  { runs: HOUSE_JUDGED_RUNS_BTC_LEAD_LAG_SHORT, doc: HOUSE_JUDGMENT_DOC_BTC_LEAD_LAG_SHORT, signedAt: "2026-12-06T00:00:00Z" }, // borst, 2026-12-07 ("signed")
  { runs: HOUSE_JUDGED_RUNS_SPOT_LEAD_BASIS, doc: HOUSE_JUDGMENT_DOC_SPOT_LEAD_BASIS, signedAt: "2026-12-07T00:00:00Z" }, // borst, 2026-12-07 ("signed")
  { runs: HOUSE_JUDGED_RUNS_SPOT_BUYS_CROWDED_PERP, doc: HOUSE_JUDGMENT_DOC_SPOT_BUYS_CROWDED_PERP, signedAt: "2026-12-07T00:00:00Z" }, // borst, 2026-12-07 ("signed")
  { runs: HOUSE_JUDGED_RUNS_SESSION_MOMENTUM_DOWN_EXTREME, doc: HOUSE_JUDGMENT_DOC_SESSION_MOMENTUM_DOWN_EXTREME, signedAt: "2026-12-07T00:00:00Z" }, // borst, 2026-12-07 ("signed")
  { runs: HOUSE_JUDGED_RUNS_SESSION_FADE_UP_NORMAL, doc: HOUSE_JUDGMENT_DOC_SESSION_FADE_UP_NORMAL, signedAt: "2026-12-08T00:00:00Z" }, // borst, 2026-12-08 ("signed")
  { runs: HOUSE_JUDGED_RUNS_DISBELIEF_SQUEEZE_LONG, doc: HOUSE_JUDGMENT_DOC_DISBELIEF_SQUEEZE_LONG, signedAt: "2026-12-08T00:00:00Z" }, // borst, 2026-12-08 ("signed")
  { runs: HOUSE_JUDGED_RUNS_LIQUIDATION_FLUSH_ABSORB, doc: HOUSE_JUDGMENT_DOC_LIQUIDATION_FLUSH_ABSORB, signedAt: "2026-12-08T00:00:00Z" }, // borst, 2026-12-08 ("signed")
  { runs: HOUSE_JUDGED_RUNS_SFP_OI_TRAP, doc: HOUSE_JUDGMENT_DOC_SFP_OI_TRAP, signedAt: "2026-12-09T00:00:00Z" }, // borst, 2026-12-09 ("signed")
  { runs: HOUSE_JUDGED_RUNS_OI_COIL_BREAK_V2, doc: HOUSE_JUDGMENT_DOC_OI_COIL_BREAK_V2, signedAt: "2026-12-12T00:00:00Z" }, // drafted 2026-12-12; signed before merge
  { runs: HOUSE_JUDGED_RUNS_RELATIVE_REVERSAL, doc: HOUSE_JUDGMENT_DOC_RELATIVE_REVERSAL, signedAt: "2026-12-18T00:00:00Z" }, // borst, 2026-12-18 ("Signed as written")
  { runs: HOUSE_JUDGED_RUNS_OI_COIL_BREAK_OKX, doc: HOUSE_JUDGMENT_DOC_OI_COIL_BREAK_OKX, signedAt: "2026-12-22T00:00:00Z" }, // borst, 2026-12-22
  { runs: HOUSE_RUNS_OPEN, doc: OPEN_OBSERVATORY_DOC, signedAt: "2026-12-22T00:00:00Z" }, // the ruling, borst 2026-12-22
]);
const HOUSE_JUDGMENTS = Object.freeze(Object.fromEntries(HOUSE_PAGES.flatMap((pg) => pg.runs.filter((axis) => HOUSE_PAPER_IDS[axis]).map((axis) => [axis, Object.freeze({
  doc: pg.doc,
  signedAt: pg.signedAt,            // the reset cut-off (rule 3)
  wallet: HOUSE_PAPER_IDS[axis],
  trades: PAPER_MIN_TRADES,
  feeBps: 2.5,
  tapeTolBps: TAPE_TOL_BPS,
  parityEarlyMs: PARITY_EARLY_MS,
  paritySettleMs: PARITY_SETTLE_MS,
  passAboveBps: 0,
  signature: "signed",              // recorded under each page's Results
})]))));

// The wide-stop runs (docs/research/exit-wide-stop-prereg.md Part 2, signed by borst 2026-12-11): rules 2-7 the house
// runs' word for word, so the same numbers; rule 3's reset cut-off = the signing day; rule 7 = recorded under their OWN
// key (lab-api `pjudgewide:<read>`), never the house contract's `pjudge:<read>`. Kept apart from `judgmentsFor`: a wide
// run never stands in for a read's judged run, and nothing that reads `PAPER_JUDGMENTS` (the badge, the headline, the
// Wire) sees it. `contract` names the exit its random check replays (rule 8).
export const WIDE_JUDGMENTS = Object.freeze(Object.fromEntries(Object.entries(HOUSE_PAPER_WIDE_IDS).map(([axis, wallet]) => [axis, Object.freeze({
  doc: WIDE_STOP_DOC,
  signedAt: "2026-12-11T00:00:00Z", // the reset cut-off (rule 3)
  wallet,
  trades: PAPER_MIN_TRADES,
  feeBps: 2.5,
  tapeTolBps: TAPE_TOL_BPS,
  parityEarlyMs: PARITY_EARLY_MS,
  paritySettleMs: PARITY_SETTLE_MS,
  passAboveBps: 0,
  signature: "signed",              // borst, 2026-12-11, recorded under the page's Results
  contract: "R_CONTRACT_WIDE",
})])));

// Pages the pipeline drafted and the owner signed with the owner wallet (paperJudgePage.mjs), written into git by the
// watcher (pipelineRecords.mjs): the same rules with the same constants. An entry written above always wins.
const RECORDED_JUDGMENTS = Object.freeze(Object.fromEntries(Object.entries(JUDGMENT_RECORDS).map(([axis, e]) => [axis, Object.freeze({
  doc: e.doc, signedAt: e.signedAt, wallet: e.wallet, trades: PAPER_MIN_TRADES, feeBps: e.feeBps,
  tapeTolBps: TAPE_TOL_BPS, parityEarlyMs: PARITY_EARLY_MS, paritySettleMs: PARITY_SETTLE_MS, passAboveBps: 0,
  signature: e.signature === "signed" ? "signed" : "pending",
})])));

/**
 * Which run is judged for each read, given the stored paper-wallet claims (paperClaim.mjs, LAB_STORE; {} = none).
 * The judgment follows the read's OWN wallet (borst 2026-11-27, option (a)): a read with a paper wallet (in code, or a
 * stored claim) never has its house run judged. Its own entry (a signed page) judges that wallet; until the page is
 * signed the read has no judgment entry at all, so the /ops box drafts one. The house run keeps trading as data.
 * Reads with no own wallet keep their house run's entry (paper-judgment-house-runs.md, signed 2026-11-20).
 */
export function judgmentsFor(claims = {}) {
  const ownWallet = (axis) => registrationFor(axis)?.paperWallet || claims?.[axis]?.wallet || null;
  const house = Object.fromEntries(Object.entries(HOUSE_JUDGMENTS).filter(([axis]) => !ownWallet(axis)));
  return Object.freeze({ ...house, ...RECORDED_JUDGMENTS, ...CODED_JUDGMENTS });
}

/** The judgments as the code alone knows them (wallets in code; stored claims are added by `judgmentsFor`). */
export const PAPER_JUDGMENTS = judgmentsFor({});

export const FINAL_VERDICTS = Object.freeze(["PASS", "FAIL", "RESET"]);

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

/** Where the run starts: the later of the wallet's start and its last paper reset (as paperRun counts it). */
export function runStart(state) {
  return Math.max(ms(state?.started_at) ?? 0, ms(state?.paper_reset_at) ?? 0);
}

/** The run's closed rows from its start, oldest close first (paperRun's numbering). */
export function runRows(state, axis = null) {
  const since = Math.max(runStart(state), axis ? (ms(registrationFor(axis)?.registeredAt) ?? 0) : 0);
  return (Array.isArray(state?.paper_trades) ? state.paper_trades : [])
    .filter((t) => t && ms(t.closed_at) != null && (ms(t.opened_at) ?? 0) >= since)
    .sort((a, b) => ms(a.closed_at) - ms(b.closed_at));
}

/**
 * The parity window (rule 6): the run's entries, from the record start to the 30th trade's entry + parity's clock
 * slack. `parityUntil` is what the caller passes paperParity as `until` (it judges up to until − settle, so the
 * window is settled by then). `readableAt` = the later of that and the 30th close. null until 30 trades closed.
 */
export function judgeWindow(axis, state, { judgments = PAPER_JUDGMENTS } = {}) {
  const rule = judgments[axis];
  if (!rule || !state) return null;
  const rows = runRows(state, axis);
  if (rows.length < rule.trades) return null;
  const last = rows[rule.trades - 1];
  const judgedTo = ms(last.opened_at) + rule.parityEarlyMs;
  const parityUntil = judgedTo + rule.paritySettleMs;
  return { since: runStart(state), judgedTo, parityUntil, lastClose: ms(last.closed_at), readableAt: Math.max(parityUntil, ms(last.closed_at)) };
}

/**
 * A fill's judged price (rule 5). `buy` = the fill bought (a long's entry, a short's exit).
 * OFF: the worse of the paper price and the nearest traded edge of the checked bar. Everything else: the paper price.
 */
export function judgedPrice(px, check, buy) {
  if (!check || check.verdict !== "OFF" || !Array.isArray(check.bar)) return px;
  const h = Number(check.bar[2]), l = Number(check.bar[3]);
  if (!(h > 0) || !(l > 0)) return px;
  return buy ? Math.max(px, l) : Math.min(px, h);
}

/**
 * One closed row, judged: prices, move, fees, funding and net, all in bps of the entry notional (shown rounded;
 * `exactNetBps` is the unrounded net the verdict is computed from, so rounding never decides a pass).
 */
export function judgeTrade(row, { checks = {}, fmap = null, feeBps }) {
  const long = row.direction !== "SHORT";
  const opened = ms(row.opened_at), closed = ms(row.closed_at);
  const paperEntry = Number(row.entry_price), paperExit = Number(row.exit_price);
  const entryCheck = checks[entryKey(row.symbol, opened)] || null;
  const exitCheck = checks[exitKeyOf(row)] || null;
  const entry = judgedPrice(paperEntry, entryCheck, long);
  const exit = judgedPrice(paperExit, exitCheck, !long);
  const moveBps = ((exit / entry - 1) * (long ? 1 : -1)) * 10_000;
  const feesBps = feeBps * (1 + exit / entry);
  const holdH = opened != null && closed != null ? Math.max(1, Math.round((closed - opened) / 3600000)) : null;
  const funding = holdH != null && opened != null
    ? heldFundingBps(fmap, Math.round(opened / 3600000), holdH, long ? "LONG" : "SHORT") : null;
  const netBps = moveBps - feesBps - (funding ?? 0);
  return {
    id: row.id ?? null, symbol: row.symbol, side: long ? "LONG" : "SHORT", reason: row.reason ?? null,
    openedAt: opened != null ? new Date(opened).toISOString() : null, closedAt: new Date(closed).toISOString(),
    paper: { entry: paperEntry, exit: paperExit },
    judged: { entry, exit },
    tape: { entry: entryCheck?.verdict || "PENDING", exit: exitCheck?.verdict || "PENDING" },
    repriced: entry !== paperEntry || exit !== paperExit,
    r: tradeR(row).r,
    moveBps: r1(moveBps), feesBps: r2(feesBps), fundingBps: funding == null ? null : r2(funding), netBps: r1(netBps),
    exactNetBps: netBps,
    // badge bar v2 rule 2: the random-entry comparison is on price and fees alone (funding left out of both sides)
    exactPriceNetBps: moveBps - feesBps,
  };
}

const UNCHECKED = new Set(["NO_DATA", "NO_TRADES"]);

// ── Funding is never judged as missing (borst's ruling 2026-12-06, under each judgment page's Results) ─────────
// The signed rule 5 read "a trade whose funding can't be read is judged without it and counted": a KV hiccup on the
// recorded series, or a hole in it, made that trade's funding 0. borst 2026-12-06: "If a trade's funding can't be read
// at the 30-trade verdict, the judge retries for up to 6 hours before judging. Never judge on missing funding data."
// So: any of the judged trades with unread funding = PENDING, retried every hourly run for FUNDING_RETRY_MS from the
// first run that found the run otherwise ready (`fundingWaitSince`, stored by the job); still unread after that = HELD
// (nothing recorded, the owner digest asks borst). Funding that reads later is judged then, as usual.
export const FUNDING_RETRY_MS = 6 * 3600000;
export const FUNDING_RULING = "borst 2026-12-06";

/**
 * @param {string} axis
 * @param {{ state: object|null, tape?: {checks?: object}|null, oiHistBySymbol?: Record<string, any[]>,
 *           parity?: {verdict:string}|null, nowMs?: number, judgments?: object }} o
 *   parity = paperParity({ since, until: parityUntil }) from judgeWindow(axis, state); null = not read yet.
 */
export function judgePaperRun(axis, { state, tape = null, oiHistBySymbol = {}, parity = null, nowMs = Date.now(), judgments = PAPER_JUDGMENTS, fundingWaitSince = null }) {
  const rule = judgments[axis];
  if (!rule) return null;
  const reg = registrationFor(axis);
  const base = { axis, wallet: rule.wallet, doc: rule.doc, signedAt: rule.signedAt, target: rule.trades,
    feeBps: rule.feeBps, final: false, paperWallet: reg?.paperWallet || null, ...(rule.contract ? { contract: rule.contract } : {}) };
  if (!state || typeof state !== "object") return { ...base, verdict: "UNREAD" };

  const resetAt = ms(state.paper_reset_at);
  if (resetAt != null && resetAt > Date.parse(rule.signedAt)) {
    return { ...base, verdict: "RESET", final: true, resetAt: new Date(resetAt).toISOString(),
      reason: "The paper record was reset after its rules were signed: that run is not judged. A new run needs a new dated page." };
  }

  const rows = runRows(state, axis);
  const lifetime = Number(state.paper_agg?.trades);
  const preStart = runRows(state).length - rows.length;
  const counted = Number.isFinite(lifetime) ? lifetime - preStart : NaN;
  const count = Number.isFinite(counted) && counted >= rows.length ? counted : rows.length;
  if (count < rule.trades) return { ...base, verdict: "ACCRUING", count, remaining: rule.trades - count };
  // The 30 must still be in the retained window (exec keeps 50 rows). The hourly job records a verdict long before.
  if (count > rows.length) {
    return { ...base, verdict: "LOST", count, reason: "The first trades fell out of the retained 50-row window before a verdict was recorded." };
  }

  const judged = rows.slice(0, rule.trades);
  const checks = tape?.checks || {};
  const fmaps = new Map();
  const fmapFor = (sym) => {
    if (!fmaps.has(sym)) fmaps.set(sym, Array.isArray(oiHistBySymbol[sym]) ? fundingByHour(oiHistBySymbol[sym]) : null);
    return fmaps.get(sym);
  };
  const trades = judged.map((t, i) => ({ n: i + 1, ...judgeTrade(t, { checks, fmap: fmapFor(String(t.symbol || "")), feeBps: rule.feeBps }) }));

  const fills = { total: trades.length * 2, onTape: 0, near: 0, off: 0, unchecked: 0, pending: 0 };
  for (const t of trades) for (const v of [t.tape.entry, t.tape.exit]) {
    if (v === "ON_TAPE") fills.onTape++;
    else if (v === "NEAR") fills.near++;
    else if (v === "OFF") fills.off++;
    else if (UNCHECKED.has(v)) fills.unchecked++;
    else fills.pending++;
  }
  // The same table this judgment came from: a wide-stop run (WIDE_JUDGMENTS) or a claimed wallet isn't always in the
  // PAPER_JUDGMENTS default (session_momentum's wide run has no house entry), and a null window threw at trade 30.
  const win = judgeWindow(axis, state, { judgments });
  const exactMean = trades.reduce((a, t) => a + t.exactNetBps, 0) / trades.length;
  const meanNetBps = r1(exactMean);
  const numbers = {
    count, trades, fills, parityWindow: { since: new Date(win.since).toISOString(), until: new Date(win.judgedTo).toISOString() },
    meanNetBps,
    meanMoveBps: r1(trades.reduce((a, t) => a + t.moveBps, 0) / trades.length),
    repriced: trades.filter((t) => t.repriced).length,
    fundingMissing: trades.filter((t) => t.fundingBps == null).length,
  };

  if (fills.pending) return { ...base, verdict: "PENDING", ...numbers, reason: `${fills.pending} of ${fills.total} fills not checked against the tape yet.` };
  if (nowMs < win.readableAt || !parity || !parity.verdict) {
    return { ...base, verdict: "PENDING", ...numbers, parityReadableAt: new Date(win.readableAt).toISOString(), reason: "Parity is read once its window has settled and the 30th trade has closed." };
  }
  if (parity.verdict !== "CLEAN") {
    return { ...base, verdict: "HELD", ...numbers, parity: parity.verdict,
      reason: `Parity reads ${parity.verdict}: no verdict until it is explained (pipeline-if-then.md).` };
  }
  if (numbers.fundingMissing) {
    const since = Number.isFinite(fundingWaitSince) && fundingWaitSince <= nowMs ? fundingWaitSince : nowMs;
    const until = since + FUNDING_RETRY_MS;
    const fundingWait = { since: new Date(since).toISOString(), until: new Date(until).toISOString(),
      trades: trades.filter((t) => t.fundingBps == null).map((t) => t.n) };
    const n = `${numbers.fundingMissing} of ${rule.trades} trades`;
    if (nowMs < until) {
      return { ...base, verdict: "PENDING", parity: "CLEAN", ...numbers, fundingWait,
        reason: `${n}' funding couldn't be read yet. The judge retries every hour until ${fundingWait.until.slice(0, 16).replace("T", " ")} UTC and never judges without it (${FUNDING_RULING}).` };
    }
    return { ...base, verdict: "HELD", heldFor: "funding_missing", parity: "CLEAN", ...numbers, fundingWait,
      reason: `${n}' funding is still unread after 6 hours. No verdict on missing funding data (${FUNDING_RULING}): it waits on borst.` };
  }
  const pass = exactMean > rule.passAboveBps;
  // Rules not signed yet: the numbers show, nothing is final (nothing is recorded in pjudge:*).
  if (rule.signature !== "signed") {
    return { ...base, verdict: "PENDING", parity: "CLEAN", ...numbers, reason: "The judgment rules are drafted but not signed yet." };
  }
  return { ...base, verdict: pass ? "PASS" : "FAIL", final: true, parity: "CLEAN", ...numbers,
    line: judgmentLine({ verdict: pass ? "PASS" : "FAIL", meanNetBps, target: rule.trades, fills }) };
}

/** One plain line for a page, or null when there's nothing to say yet. Never a dollar figure. */
export function judgmentLine(j) {
  if (!j) return null;
  const sign = (x) => (x > 0 ? `+${x}` : `${x}`);
  if (j.verdict === "PASS" || j.verdict === "FAIL") {
    const unchecked = j.fills?.unchecked ? ` · ${j.fills.unchecked} of ${j.fills.total} fills had no tape to check` : "";
    return `${j.verdict === "PASS" ? "Passed" : "Failed"} at ${j.target} trades: ${sign(j.meanNetBps)} bps a trade after fees and funding, parity clean${unchecked}.`;
  }
  if (j.verdict === "ACCRUING") return `Judged at ${j.target} trades by rules locked ${String(j.signedAt).slice(0, 10)}: after fees, parity clean, fills checked against the public tape.`;
  if (j.verdict === "PENDING") return `${j.target} trades closed. Verdict pending: ${j.reason}`;
  if (j.verdict === "HELD") return `${j.target} trades closed. Held: ${j.reason}`;
  if (j.verdict === "RESET") return j.reason;
  if (j.verdict === "LOST") return j.reason;
  return null;
}
