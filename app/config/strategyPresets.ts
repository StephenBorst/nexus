// Deployable agent-strategy presets — the "Strategy Library", but executable.
// Each preset is a Partial<AgentConfig> a user can one-click load into the agent,
// review, and save. Presets set strategy + risk params only — they do NOT set
// `mode`, so loading preserves the user's current mode (PAPER / ASSISTED /
// AUTONOMOUS). PRO presets use advanced signal modes and are gated by useSubscription.
import type { AgentConfig } from "@/pages/lab/types";

export interface StrategyPreset {
  id: string;
  name: string;
  tag: string;       // risk/style label
  accent: string;
  blurb: string;
  pro?: boolean;
  config: Partial<AgentConfig>;
}

// ── STAGED for the Oct-15 re-validation (OFF) ─────────────────────────────────────────────
// Basis × Smart Money: the same fade as the Basis × CVD Stack, confirmed by the same-hour
// smart-money lean (scoreboard axis basis_x_smart; rule in app/lib/basisStack.mjs, parity-tested).
// Kept OUT of the preset list and the /proof one-tap Load until the verdict: on Sept 25 the read
// slipped PREDICTIVE → PROMISING (R +0.14, n141, NOT stable). Turn on ONLY if Oct-15 grades it
// PREDICTIVE and stable, in one reviewed PR that:
//   1. flips OCT15_BASIS_SMART_LIVE to true (adds the preset + the basis_x_smart → preset mapping);
//   2. adds a matching `basis_x_smart` contract to AXIS_EXITS in app/lib/axisExits.mjs (the
//      scoreboard's "as the preset trades it" grade; axisExits.test.mjs then pins the two together).
// Until then the SMART confirm stays a manual option in the Agent config, as today.
export const OCT15_BASIS_SMART_LIVE = false;
export const STAGED_BASIS_SMART: StrategyPreset = {
  id: "basis-smart-stack",
  name: "Basis × Smart Money Stack",
  tag: "EXPERIMENTAL · PAPER",
  accent: "#e0a458",
  blurb: "Fades extreme perp-spot basis when smart money leans the same way. 12h hold, paper only.",
  config: {
    symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"],
    signalMode: "BASIS_FADE", basisConfirm: "SMART",
    mode: "PAPER",
    leverage: 5, capitalPerTrade: 50,
    tpPercent: 2.5, slPercent: 2, maxHoldHours: 12,
    maxTradesPerDay: 3, maxDailyLossUsdc: 10,
  },
};

export const STRATEGY_PRESETS: StrategyPreset[] = [
  {
    id: "basis-extreme-fade",
    name: "Basis Extreme Fade",
    tag: "EXPERIMENTAL · PAPER",
    accent: "#e0a458",
    blurb: "Fades perp prices stretched far from spot vs. their trailing week. 12h hold, paper only.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"],
      signalMode: "BASIS_FADE",
      mode: "PAPER",
      leverage: 5, capitalPerTrade: 50,
      tpPercent: 2.5, slPercent: 2, maxHoldHours: 12,
      // Hard stops: at most 3 entries a day, and the day ends after ~2 full losers.
      maxTradesPerDay: 3, maxDailyLossUsdc: 10,
    },
  },
  {
    id: "basis-cvd-stack",
    name: "Basis × CVD Stack",
    tag: "EXPERIMENTAL · PAPER",
    accent: "#e0a458",
    blurb: "Fades extreme perp-spot basis only when aggressor flow diverges. 12h hold, paper only.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"],
      signalMode: "BASIS_FADE", basisConfirm: "CVD",
      mode: "PAPER",
      leverage: 5, capitalPerTrade: 50,
      tpPercent: 2.5, slPercent: 2, maxHoldHours: 12,
      maxTradesPerDay: 3, maxDailyLossUsdc: 10,
    },
  },
  {
    id: "regime-gated-invert",
    name: "Regime-Gated Invert",
    tag: "LOSING SO FAR",
    accent: "#e0a458",
    blurb: "Inverts funding + OI confluence in volatile US/Europe sessions. Fresh signals only.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_HYPE_USDC"],
      signalMode: "CONFLUENCE", invertSignal: true,
      fundingThreshold: 0.01, oiChangeThreshold: 1,
      minVolAtrPct: 0.7, tradeSessions: ["US", "EUROPE"],
      leverage: 5, capitalPerTrade: 50, tpPercent: 2, slPercent: 1, maxHoldHours: 4,
      maxTradesPerDay: 4, maxDailyLossUsdc: 5,
      // This edge reverts fast (hunt6) — only enter on a FRESH signal (≤3min), never a
      // stale one, so live execution latency doesn't turn a right call into a late one.
      maxSignalAgeSec: 180,
    },
  },
  {
    id: "proven-edge",
    name: "BTC Funding Fade",
    tag: "EXPERIMENTAL",
    accent: "#a1a1aa",
    blurb: "Fades top-5% BTC funding extremes with a late breakeven stop. Paper only.",
    config: {
      symbols: ["PERP_BTC_USDC"], signalMode: "FUNDING_ONLY", leverage: 5, capitalPerTrade: 50,
      tpPercent: 1.5, slPercent: 0.75, maxHoldHours: 4, maxTradesPerDay: 4, maxDailyLossUsdc: 5,
      fundingThreshold: 0.01, fundingPercentileMin: 95,
      // Breakeven at a LATE trigger (1.0% ≈ 0.66× the TP distance) — backtest showed
      // it lifts BTC net +3.5→+6.6 / PF 1.1→1.21 vs the flat exit and never hurt
      // in-sample (early triggers choke the fade like trailing does — 1.0 is the floor).
      breakevenTriggerPct: 1.0,
    },
  },
  {
    id: "funding-harvester",
    name: "Funding Harvester",
    tag: "CONSERVATIVE",
    accent: "#a1a1aa",
    blurb: "Fades funding + OI extremes on BTC with low leverage and tight caps.",
    config: {
      symbols: ["PERP_BTC_USDC"], signalMode: "CONFLUENCE", leverage: 3, capitalPerTrade: 30,
      tpPercent: 1.2, slPercent: 0.6, maxHoldHours: 6, maxTradesPerDay: 6, maxDailyLossUsdc: 10,
      fundingThreshold: 0.015, oiChangeThreshold: 0,
    },
  },
  {
    id: "blue-chip-confluence",
    name: "Blue-Chip Confluence",
    tag: "BALANCED",
    accent: "#a1a1aa",
    blurb: "BTC + ETH confluence — waits for funding and OI to agree.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC"], signalMode: "CONFLUENCE", leverage: 5, capitalPerTrade: 40,
      tpPercent: 1.5, slPercent: 0.75, maxHoldHours: 4, maxTradesPerDay: 8, maxDailyLossUsdc: 12,
      fundingThreshold: 0.01,
    },
  },
  {
    id: "oi-divergence-hunter",
    name: "OI Divergence Hunter",
    tag: "BALANCED",
    accent: "#a1a1aa",
    blurb: "Trades open-interest unwinds on BTC + ETH that funding misses.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC"], signalMode: "OI_ONLY", leverage: 5, capitalPerTrade: 40,
      tpPercent: 1.5, slPercent: 0.8, maxHoldHours: 4, maxTradesPerDay: 8, maxDailyLossUsdc: 12,
      oiChangeThreshold: 0.5,
    },
  },
  {
    id: "funding-scalper",
    name: "Funding Scalper",
    tag: "AGGRESSIVE",
    accent: "#a1a1aa",
    blurb: "Fast funding-only entries across BTC, ETH, and SOL with tight stops.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"], signalMode: "FUNDING_ONLY", leverage: 8,
      capitalPerTrade: 30, tpPercent: 0.8, slPercent: 0.5, maxHoldHours: 2, maxTradesPerDay: 14,
      maxDailyLossUsdc: 12, fundingThreshold: 0.008,
    },
  },
  {
    id: "momentum-rider",
    name: "Momentum Rider",
    tag: "PRO · TREND",
    accent: "#ededf0",
    pro: true,
    blurb: "Rides strong price moves across BTC, ETH, and SOL. Test in paper.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"], signalMode: "MOMENTUM", leverage: 8,
      capitalPerTrade: 40, tpPercent: 2, slPercent: 1, maxHoldHours: 4, maxTradesPerDay: 10,
      maxDailyLossUsdc: 15, priceChangeThreshold: 0.6,
    },
  },
  {
    id: "mean-reversion-fade",
    name: "Mean Reversion Fade",
    tag: "PRO · FADE",
    accent: "#ededf0",
    pro: true,
    blurb: "Fades sharp dips and rips on BTC + ETH beyond your threshold.",
    config: {
      symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC"], signalMode: "MEAN_REVERSION", leverage: 6, capitalPerTrade: 30,
      tpPercent: 1.5, slPercent: 1, maxHoldHours: 3, maxTradesPerDay: 10, maxDailyLossUsdc: 12,
      priceChangeThreshold: 0.7,
    },
  },
];

// Scoreboard read (axisbt axis `name`) → the preset that trades THAT SAME rule. Only reads
// whose live signal is literally the graded rule belong here (shared module + parity test);
// a read without an agent mode stays research-only rather than borrowing a look-alike.
export const AXIS_PRESET: Record<string, string> = {
  basis_extreme: "basis-extreme-fade",   // app/lib/basisFade.mjs
  basis_x_cvd: "basis-cvd-stack",        // app/lib/basisStack.mjs
};
// STAGED (off) — see OCT15_BASIS_SMART_LIVE above. Joined here, not in the literal, so the
// axisExits contract test only demands an exit contract for mappings that are actually live.
if (OCT15_BASIS_SMART_LIVE) {
  STRATEGY_PRESETS.splice(2, 0, STAGED_BASIS_SMART);
  AXIS_PRESET.basis_x_smart = STAGED_BASIS_SMART.id;
}
// Reads whose preset is PAUSED: the scoreboard keeps grading them (the exit grade still feeds the
// Oct-15 re-validation), but /proof stops offering the one-tap Load. Reversible — delete the line.
export const AXIS_PAUSED: Record<string, string> = {
  basis_extreme: "preset paused Sept 25 — its 12h exit reads NOISE (−10 bps, n148); 24h only PROMISING. Still measured.",
  // Oct 15 if/then §1 (docs/routines/oct15-results.md): both out-of-sample exit lines negative with ≥20 trades each.
  basis_x_cvd: "off the lead Oct 15 · as the agent trades it since Sept 25: 12h −33.9 bps (n20) · 24h −30.2 bps (n20). Still measured.",
};
export const presetById = (id: string) => STRATEGY_PRESETS.find((p) => p.id === id);
