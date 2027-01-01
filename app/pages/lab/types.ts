import { presetById } from "@/config/strategyPresets";
import { defaultStrategyConfig } from "@/lib/defaultAgent.mjs";
export type ThesisStatus = "ACTIVE" | "HIT_TP" | "STOPPED_OUT" | "INVALIDATED" | "EXPIRED";

/** One append-only entry on a thesis's lifecycle timeline (app/lib/lifecycle.mjs). */
export interface ThesisUpdate {
  at: number;
  kind: "ADD" | "TRIM" | "STOP_MOVED" | "TARGET_MOVED" | "FLIP" | "CLOSED" | "NOTE";
  price?: number;
  sizePct?: number;
  note?: string;
}

export interface ThesisTrade {
  id: string;
  /** Where the call started (callLink.mjs CALL_SOURCES id). Frozen at the first publish; the server keeps known ids only. */
  startedFrom?: string;
  /** The post on X this call was imported from (xCallImport.mjs). Only the canonical x.com link is kept. */
  sourcePost?: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  // Declared at publish, frozen with the call: graded half at TP1 + half at TP2 (lab-api gradeCall).
  // Absent = graded at TP1 only, whatever TP2 holds.
  exitPlan?: "SPLIT_50" | "SPLIT_50_BE";
  timeStopH?: number;
  fillWithinH?: number;    // declared order expiry in hours (callMath fillWindowPlan); a copy keeps it     // declared time stop in hours (callMath timeStopPlan); a copy keeps it
  exitReason?: "TIME";    // server: a declared time stop closed the graded call
  riskPercent: number;
  accountSize: number;
  fundingRate: number;
  notes: string;
  // Signal framing (borrowed from Quotient): a thesis becomes a "Signal" when it
  // names a near-term CATALYST (why the market may move to your levels NOW) and a
  // defined EXIT WINDOW (when you'll know you were right or wrong). Both optional +
  // free-text; they ride along in KV and surface on cards / Proof of Edge.
  catalyst?: string;      // the near-term "why now"
  targetWindow?: string;  // defined exit horizon — e.g. "7D", "48h", "by FOMC"
  // The historical base rate of this funding-fade setup AT THE MOMENT the call was made,
  // frozen so ticket honesty survives publish (Grok): "taken vs 25% hit · −0.88R · n=8". A
  // truthful, un-drifting record of the odds the trader faced — from /intel/baserate. If the
  // hist was weak, the card SAYS so, even for a call the trader chose to take anyway.
  // The frozen odds this call was taken against. New publishes stamp the canonical reversion
  // clock ({revertedPct, samples, tier}) — the SAME object the ticket shows, labeled "taken vs"
  // (never HIST/PROVEN/HIGH). Old cards stay frozen on the backtest shape ({hitRate, expectancyR,
  // samples}) — the render branches on which is present; we never rewrite an old card (Grok).
  baseRateAtEntry?: { hitRate?: number; expectancyR?: number; revertedPct?: number; samples: number; tier?: string };
  createdAt: number;
  positionSize: number;
  leverage: number;
  riskReward: number;
  fundingCost8h: number;
  fundingCost24h: number;
  fundingCost72h: number;
  status: ThesisStatus;              // self-reported (legacy). Prefer effectiveStatus().
  gradedOutcome?: "WIN" | "LOSS";    // objective grade from public price (server-stamped)
  gradedR?: number;
  gradedAt?: number;
  // Server fields on PUBLISHED calls only (grading.mjs applyFillStamp / publishMark.mjs): has the entry
  // traded yet, and the market price read at the first publish. Private calls never carry them.
  fillState?: "WORKING" | "OPEN" | "EXPIRED"; expiredReason?: string; trailStop?: number;
  filledAt?: number;
  publishMark?: { px: number; at: number; src?: string; last?: number; stated?: number };
  // lab-api publishLens.mjs: what the smart-money 2× rule + the funding stretch showed at the first publish.
  publishLens?: { smartSide: "LONG" | "SHORT" | "NONE" | null; smartL?: number | null; smartS?: number | null; stretched: boolean | null; fundAnnual?: number | null; at: number };
  actualPnl: number | null;
  // Append-only lifecycle timeline (add/trim/move stop/flip/close/note). See
  // app/lib/lifecycle.mjs. ⚠️ ADDITIVE ONLY — grading and the anchored call ledger
  // read the ORIGINAL levels above, never these, so an update can't re-grade a call.
  updates?: ThesisUpdate[];
  // Loss postmortem — WHY it lost, from the fixed taxonomy in app/lib/postmortem.mjs.
  // Self-reported introspection, so it never feeds the trustless leaderboard; it
  // powers the private leak profile + the anonymous community leak report.
  lossReason?: string;
  // Optional chart images (TradingView snapshot, X image, imgur). Traders reason in
  // charts and usually across timeframes — hence a list, capped at MAX_CHARTS.
  // ⚠️ User-supplied URLs: ALWAYS render via chartImageList()/chartImageSrc(), never
  // raw. See helpers.ts for why.
  chartUrls?: string[];
  /** @deprecated single-chart field from the first cut — read via chartImageList(). */
  chartUrl?: string;
  isPublic?: boolean;
  holdersOnly?: boolean; // shared to the $NEXUS Holders Room only (excluded from public feed)
  pfp?: string;
  displayName?: string;
  onChainId?: number;
  onChainTxHash?: string;
  copiedFromWallet?: string;
  copiedFromId?: string; // the original call's id (saved since 2026-11-26; older copies match on levels, copyMatch.mjs)
  copyCount?: number;
}

// ─── Lab view + agent types (extracted from index.tsx) ───────────────────────
export type TabId = "analytics" | "tradelog" | "thesis" | "copies" | "intel" | "agent" | "holders" | "smart" | "mispriced" | "proof" | "flow" | "boards";

export interface DayGroup {
  pnl: number;
  trades: number;
  wins: number;
  tradeList: ProcessedTrade[];
}

export interface ProcessedTrade {
  symbol: string;
  direction: "LONG" | "SHORT";
  side: string;
  pnl: number;
  qty: number;
  price: number;
  entryPrice?: number;
  timestamp: number;
  openTimestamp?: number;
  leverage?: number;
}

export interface AgentConfig {
  symbols: string[];
  leverage: number;
  capitalPerTrade: number;
  tpPercent: number;
  slPercent: number;
  maxHoldHours: number;
  maxTradesPerDay: number;
  maxDailyLossUsdc: number;
  fundingThreshold: number;
  fundingPercentileMin?: number; // 0=off; fade only when funding is ≥ this percentile vs its history
  volTargetPct?: number; // 0=off; volatility-targeted sizing — scale capital inversely to recent realized vol
  // BASIS_FADE is the scoreboard's PREDICTIVE spot-perp read, traded. EXPERIMENTAL/paper.
  // LEVEL_RECLAIM: the registered level_reclaim read, PAPER only, loaded only by its hidden setup link (no mode button).
  // OI_DIV_4H: the registered oi_div_reversal_4h read, PAPER only, loaded only by its hidden setup link (no mode button).
  // REGISTERED_READ: any registered read, named by `read` (the scoreboard axis), PAPER only; house paper runs, no mode button.
  signalMode: "CONFLUENCE" | "FUNDING_ONLY" | "OI_ONLY" | "MOMENTUM" | "MEAN_REVERSION" | "BASIS_FADE" | "LEVEL_RECLAIM" | "OI_DIV_4H" | "REGISTERED_READ";
  read?: string; // REGISTERED_READ only: the registered read it trades (e.g. "session_fade")
  oiChangeThreshold: number; // % min OI move for the OI-divergence rule to count (0 = any)
  priceChangeThreshold: number; // % price move on the tick that triggers MOMENTUM / MEAN_REVERSION
  respectRegime?: boolean; // opt-in: brain skips NEW entries that fight a strong market regime
  respectSmartMoney?: boolean; // opt-in: brain skips NEW entries that fight strong smart-money consensus
  // BASIS_FADE only — opt-in stack conditioner: take the basis fade ONLY when the same-hour
  // CVD divergence agrees (the scoreboard's basis_x_cvd read; rule in app/lib/basisStack.mjs).
  // "SMART" = same-hour smart-money lean agrees (basis_x_smart).
  // "LIQ" = same-hour liquidation flush reverts to the same side (basis_x_liqflush).
  basisConfirm?: "CVD" | "SMART" | "LIQ";
  // BASIS_FADE only — STAGED (the brain honours it only behind BASIS_TWO_SIDED_LIVE, off):
  // "MEAN" = the two-sided read (basis vs its trailing mean — scoreboard basis_dev /
  // basis_dev_x_cvd). Unset = the zero-anchored basis_extreme read every preset trades.
  basisAnchor?: "MEAN";
  invertSignal?: boolean; // opt-in: flip every entry to the OPPOSITE direction (fade a systematically-wrong signal)
  tradeSessions?: ("ASIA" | "EUROPE" | "US")[]; // opt-in regime gate: only enter in these UTC sessions (unset = all)
  minVolAtrPct?: number; // opt-in regime gate: only enter when recent ATR% ≥ this (fades want high vol)
  maxVolAtrPct?: number; // opt-in regime gate: only enter when recent ATR% ≤ this (mean-rev wants calm)
  maxSignalAgeSec?: number; // opt-in: skip a house signal older than this (fast edges revert — enter fresh or not at all). 0/unset = 10min hard cap only
  volScaledStops?: boolean; // opt-in: TP/SL scaled to each symbol's ATR instead of a flat %
  // "R_CONTRACT" = the scoreboard's graded exit: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h hold.
  // Live only on a registered read; else paper and dry run (app/lib/gradedExit.mjs gradedExitRefusal).
  // "R_CONTRACT_WIDE" = the same exit with the stop at 2.0× H4 ATR-14, a paper test (docs/research/exit-wide-stop-prereg.md).
  // "R_CONTRACT_SNAP" = the same stop, a 0.75R target, 24h: the exit of reads named in app/lib/readExit.mjs.
  exitContract?: "R_CONTRACT" | "R_CONTRACT_WIDE" | "R_CONTRACT_SNAP" | "R_CONTRACT_RUNNER" | "R_CONTRACT_TREND";
  // A fork of a strategy on /proof (app/lib/forkExit.mjs), PAPER only: whose it is, when this version started (the server sets
  // `at`), and its own exits in R when it changed them. Unset on every other agent.
  fork?: { of: string; at: number };
  forkExit?: { stopAtr: number; targetR: number; halfAtR: number; beAtR: number; trailR: number };
  // Fixed-risk sizing: dollars lost at the graded stop (notional = this ÷ the trade's stop %). PAPER + graded exit
  // only (app/lib/riskSizing.mjs); capitalPerTrade stays the margin ceiling. Unset/0 = size by margin.
  riskPerTradeUsd?: number;
  slAtrMult?: number;       // optional: stop = slAtrMult × ATR (default 1.0 in exec)
  // Multi-level take-profit ladder (scale-out). Unset = single 100% TP at tpPercent
  // (legacy). Ascending pct levels; sizePct = fraction of the original position.
  takeProfits?: { pct: number; sizePct: number }[];
  trailingStopPct?: number;  // 0/unset = off; trails the stop this % below peak P&L
  trailActivatePct?: number; // P&L% the trail arms at (default = first TP level)
  // Breakeven / "risk-free trade" stop. Once P&L reaches breakevenTriggerPct, the
  // stop latches up to entry + breakevenBufferPct — the trade can no longer close
  // at a real loss. 0/unset trigger = off.
  breakevenTriggerPct?: number;
  breakevenBufferPct?: number; // % above entry the stop locks to once armed (default 0)
  // DCA / safety-order mode (PRO). The whole ladder fits inside capitalPerTrade;
  // TP is taken off the blended average. dcaEnabled gates the behavior.
  dcaEnabled?: boolean;
  dca?: {
    maxSafetyOrders: number;       // how many averaging orders to allow
    safetyOrderStepPct: number;    // % adverse move to the first safety order
    safetyOrderStepScale: number;  // widen each subsequent step by this factor
    safetyOrderVolumeScale: number;// scale each safety order's size (martingale)
  };
  // "dry_run" (shown as "Dry run", app/lib/dryRun.mjs): every live check on real prices, no order and no key.
  mode: "ASSISTED" | "AUTONOMOUS" | "PAPER" | "dry_run";
  // Autocopy — trustless copy-trading. When enabled, a FLAT agent mirrors a followed
  // leader's currently-open position (symbol+direction), executed at THIS agent's own
  // mode/sizing/guardrails. Written through the normal config path; consumed by exec.
  autocopy?: { enabled: boolean; leaders: string[] };
  // ── Operator features (PRO — 100M $NEXUS / ARCHITECT, the same gate as momentum /
  // mean-reversion / DCA). Validated server-side (lab-api validateOperatorConfig) and
  // enforced in the executor. ──
  // Unified directional risk cap across EVERY open position on the account, in USD of
  // signed notional. 0/unset = off. Rejects a NEW entry that would push net directional
  // exposure past this; a trade that REDUCES net exposure is never blocked.
  maxPortfolioDeltaUsd?: number;
  // Execution push callbacks: the executor POSTs an HMAC-SHA256-signed event the tick an
  // entry / DCA add / partial TP / close lands, so an operator never polls. callbackUrl
  // must be https; webhookSecret (≥16 chars) signs the body (header X-Nexus-Signature).
  callbackUrl?: string;
  webhookSecret?: string;
  // The server never sends those two back (lab-api agentCallback.mjs): true = both are saved. Sending it back keeps
  // them; callbackUrl "" turns callbacks off.
  callbackSet?: boolean;
  // ── Circuit breakers (app/lib/agentGuardrails.mjs, 2026-12-13). All optional, 0/unset = off; bounds checked by lab-api,
  // enforced by exec before any entry (open positions keep their exits). Risk limits, not market reads. ──
  // Daily stop in R: no new entries for the rest of the agent's rolling day once its closes add up to −this R.
  // Needs fixed-risk sizing (riskPerTradeUsd), the only sizing with a known R.
  maxDailyLossR?: number;
  // Losing-streak pause: after this many losing closes in a row, no new entries for cooldownHours.
  maxConsecutiveLosses?: number;
  cooldownHours?: number;
}

/** One line of the skip log, as GET /agent/:address serves it. */
export interface SkipLogRow {
  at: number;
  kind: "skip" | "open" | "add" | "trim" | "close";
  coin: string | null;
  side: "long" | "short" | null;
  text: string;
  detail: string | null;
  pnl: number | null;
}

export interface AgentState {
  active: boolean;
  stopping?: number; // DEACTIVATE asked at this time and not finished yet (app/lib/agentStop.mjs)
  kill_attempts?: number; // a KILL Orderly hasn't confirmed yet
  daily_pnl: number;
  trades_today: number;
  // Exec's breaker counters + why it last held back new entries (agentGuardrails.mjs). Absent on older states.
  last_reset?: number;
  daily_r?: number;
  loss_streak?: number;
  cooldown_from?: number;
  cooldown_until?: number;
  cooldown_losses?: number;
  last_skip?: { by: string; reason: string; at: number; until: number | null } | null;
  skip_log?: SkipLogRow[]; // why it passed on trades, already in words (app/lib/skipLog.mjs); absent on older states
  live_slip?: unknown[]; // exec's record of live fills (app/lib/slippage.mjs); empty = nothing has traded live yet
  paper_trades?: AgentTrade[];
  current_position: {
    symbol: string;
    direction: "LONG" | "SHORT";
    entry_price: number;
    current_price: number;
    pnl_percent: number;
    opened_at: number;
    paper?: boolean;
    dry?: boolean; // a dry run's trade: `paper` is true too, nothing is on Orderly
  } | null;
  last_signal: {
    symbol: string;
    direction: string;
    funding: number;
    confidence: number;
    timestamp: number;
    reason?: string; // why: the fired rule, or the grouped sit-out reasons when nothing fired (brain quietReason)
  } | null;
}

export interface AgentTrade {
  id: string;
  symbol: string;
  direction: string;
  entry_price: number;
  exit_price: number;
  qty?: number;            // base units filled (older trades: absent)
  leverage?: number | null; // leverage used at entry (older trades: absent/null)
  pnl: number;
  pnl_percent?: number;    // P&L as % of margin
  reason: string;
  tp_level?: number | null; // scale-out ladder level (PAPER rows only; older rows: absent)
  strategy?: string | null; // "DAY · FUNDING_ONLY" — stamped at entry (older trades: null)
  opened_at: string;
  closed_at: string;
}

export interface AgentLeaderboardEntry {
  rank: number;
  wallet: string;
  displayName: string | null;
  pfp: string | null;
  trades: number;
  winRate: number;
  netPnl: number;
  profitFactor: number;
  daysActive: number;
  score: number;
  config: Partial<AgentConfig> | null;
  copiers?: number; // how many traders autocopy this agent (public social proof)
}

export interface AgentPendingThesis {
  id: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  confidence: number;
  funding: number;
  source: string;
  generatedAt: number;
  status: string;
}

const BASE_CONFIG: AgentConfig = {
  symbols: ["PERP_BTC_USDC"],
  leverage: 5,
  capitalPerTrade: 50,
  tpPercent: 1.5,
  slPercent: 0.75,
  maxHoldHours: 4,
  maxTradesPerDay: 4, // selectivity wins — backtest showed high-frequency configs bleed out
  maxDailyLossUsdc: 5,
  fundingThreshold: 0.01,
  // ⭐ The one BACKTESTED net-positive config (60d BTC/ETH/SOL): FUNDING_ONLY +
  // fundingPercentileMin 95 → fade the crowd ONLY when funding is in its top 5%
  // most extreme vs history. Flipped the strategy from -$55 to +$22 (PF ~1.45,
  // 56% win). CONFLUENCE stays available (the flagship) and becomes backtestable
  // automatically once recorded oi:hist matures — the engine gates on OI coverage.
  fundingPercentileMin: 95,
  volTargetPct: 0, // off by default; >0 enables vol-targeted sizing (exec computes realized vol)
  signalMode: "FUNDING_ONLY",
  oiChangeThreshold: 0, // any OI move counts by default
  priceChangeThreshold: 0.5, // % tick move to trigger momentum / mean-reversion
  mode: "PAPER", // new users start in risk-free simulation by default
};

// What fills the fields another strategy leaves out: a style, a preset, a sweep row, a copied or saved strategy, a hand-off
// from another screen. It is the default new agents had from 2026-09-25 to 2027-01-01, unchanged, so a strategy saved then
// loads exactly as it did. BASE_CONFIG keeps sane values for the fields the preset doesn't set.
export const PLAIN_CONFIG: AgentConfig = {
  ...BASE_CONFIG,
  ...(presetById("basis-cvd-stack")?.config ?? {}),
  mode: "PAPER",
};

// New agents start on Quiet reclaim, at its own public run's exact config (app/lib/defaultAgent.mjs, borst 2027-01-01).
export const DEFAULT_CONFIG: AgentConfig = {
  ...BASE_CONFIG,
  ...((defaultStrategyConfig() as Partial<AgentConfig> | null) ?? PLAIN_CONFIG),
  mode: "PAPER", // always: a new agent never starts with real money
};
