// ── The signed 30-trade pages, as a table (history since 2026-12-23) ──────────────────────────────────────────────────
// Each entry = one signed page: its text, its wallet, its signing day and the numbers that page froze. The job that turned
// 30 trades into a PASS or FAIL is gone (docs/research/open-testing-2026-12-23.md): nothing computes, stores or reads a
// verdict any more. The five recorded ones stay as they were stored (LAB_STORE `pjudge:*`), unread. The table stays because the
// record writer (tools/pipeline/records.mjs) must know which pages already exist before it writes one.
// Pure data. No fetch, no KV.

import { registrationFor, PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { TAPE_TOL_BPS } from "./paperTape.mjs";
import { PARITY_SETTLE_MS, PARITY_EARLY_MS } from "./paperParity.mjs";
import { JUDGMENT_RECORDS } from "./pipelineRecords.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";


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
export const HOUSE_RUNS_OPEN = Object.freeze(["session_momentum", "basis_relative_fade", "range_z_fade", "xs_regime_momo", "oi_flush_snap", "quiet_reclaim", "quiet_runner_btc", "quiet_runner_eth", "quiet_runner_sol", "slow_trend_btc", "slow_trend_eth", "slow_trend_sol"]);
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

// Pages the pipeline drafted and the owner signed with the owner wallet (paperJudgePage.mjs), written into git by the
// watcher (pipelineRecords.mjs): the same rules with the same constants. An entry written above always wins.
const RECORDED_JUDGMENTS = Object.freeze(Object.fromEntries(Object.entries(JUDGMENT_RECORDS).map(([axis, e]) => [axis, Object.freeze({
  doc: e.doc, signedAt: e.signedAt, wallet: e.wallet, trades: PAPER_MIN_TRADES, feeBps: e.feeBps,
  tapeTolBps: TAPE_TOL_BPS, parityEarlyMs: PARITY_EARLY_MS, paritySettleMs: PARITY_SETTLE_MS, passAboveBps: 0,
  signature: e.signature === "signed" ? "signed" : "pending",
})])));

/**
 * The page each read's own run stands on, given the stored paper-wallet claims (paperClaim.mjs, LAB_STORE; {} = none).
 * A read with its own wallet (in code, or a stored claim) drops its house run's entry, so the record writer sees that a
 * claimed wallet has no page yet. Reads with no own wallet keep their house run's entry.
 */
export function judgmentsFor(claims = {}) {
  const ownWallet = (axis) => registrationFor(axis)?.paperWallet || claims?.[axis]?.wallet || null;
  const house = Object.fromEntries(Object.entries(HOUSE_JUDGMENTS).filter(([axis]) => !ownWallet(axis)));
  return Object.freeze({ ...house, ...RECORDED_JUDGMENTS, ...CODED_JUDGMENTS });
}

/** The table as the code alone knows it (wallets in code; stored claims are added by `judgmentsFor`). */
export const PAPER_JUDGMENTS = judgmentsFor({});
