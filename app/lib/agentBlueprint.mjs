// ── Agent blueprint: the config in plain words, the worst 3-loss streak, and 1-tap presets ──────────────────────────
// DISPLAY ONLY (Agent tab, UI overhaul). Reads the agent's EXISTING config fields and writes none of its own: a preset is
// a patch of fields the config already has, applied by the form like any hand edit and saved by the same Update / Save
// config buttons through the same checks (gradedExitRefusal, riskSizingRefusal). Pure; tested (agentBlueprint.test.mjs).
//
// What it says is arithmetic and config, nothing else: no grade, no edge, no advice. Dollars are BEFORE fees, funding and
// slippage, and a stop that gaps loses more than its level. A graded exit (stop from each coin's own H4 ATR at entry) has no
// fixed stop % to multiply, so its dollars are known only with fixed-risk sizing; without it they are said "not fixed".
import { usesForkExit, exitWords } from "./forkExit.mjs";
import { R_CONTRACT, R_CONTRACT_WIDE, R_CONTRACT_SNAP, R_CONTRACT_RUNNER, R_CONTRACT_TREND } from "./rContract.mjs";
import { coinLabel } from "./ticker.mjs";
import { guardrailBlueprintLine } from "./agentGuardrails.mjs";
import { paperAndDryOnly } from "./liveArming.mjs";
import { isDryRunMode, modeLabel, placesNoOrders } from "./dryRun.mjs";
import { signalModeLabel } from "./strategyNames.mjs";

/** The stress streak the card prints. */
export const STRESS_STREAK = 3;
/** Said once under the stress line: what the dollars leave out. */
export const STRESS_NOTE = "Before fees, funding and slippage. A gap can fill past the stop.";
const CONTRACTS = { R_CONTRACT, R_CONTRACT_WIDE, R_CONTRACT_SNAP, R_CONTRACT_RUNNER, R_CONTRACT_TREND };
const CONTRACT_NAMES = { R_CONTRACT: "House", R_CONTRACT_WIDE: "Wide", R_CONTRACT_SNAP: "Snap", R_CONTRACT_RUNNER: "Runner", R_CONTRACT_TREND: "Trend" };

const num = (x) => {
  if (x === undefined || x === null || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const r2 = (x) => Math.round(x * 100) / 100;
/** 10 → "10", 2.5 → "2.5", 1.2 → "1.2" (no trailing zeros). */
const plain = (x) => String(r2(x));
const usd = (x) => `$${r2(Math.abs(x)).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const gradedKey = (config) => (Object.hasOwn(CONTRACTS, config?.exitContract) ? config.exitContract : null);

/** "ETH, BTC, SOL" (first 4, then "+N"). */
function universeWords(symbols) {
  const names = [...new Set((Array.isArray(symbols) ? symbols : []).map(coinLabel).filter(Boolean))];
  if (!names.length) return null;
  return { count: names.length, text: names.length > 4 ? `${names.slice(0, 4).join(", ")} +${names.length - 4}` : names.join(", ") };
}

/**
 * Worst case for `streak` stops in a row at the config's own numbers.
 *   basis "fixed"  – graded exit + riskPerTradeUsd: each stop loses up to that many dollars (a margin ceiling can make it less).
 *   basis "flat"   – a flat stop %: notional (capital × leverage) × stop %.
 *   basis "unsized"– a graded exit without fixed risk, or missing numbers: the dollars are not fixed, so null.
 * R is by definition the loss at the stop, so `streak` stops are `streak` R. Pure.
 */
export function stressTest(config, streak = STRESS_STREAK) {
  const cfg = config ?? {};
  const n = Math.max(1, Math.floor(Number(streak)) || STRESS_STREAK);
  const risk = num(cfg.riskPerTradeUsd);
  let perTrade = null, basis = "unsized";
  if (gradedKey(cfg)) {
    if (risk > 0) { perTrade = risk; basis = "fixed"; }
  } else if (!usesForkExit(cfg)) { // a fork's stop comes from each coin's ATR, so its dollars aren't fixed either
    const cap = num(cfg.capitalPerTrade), lev = num(cfg.leverage), sl = num(cfg.slPercent);
    if (cap > 0 && lev > 0 && sl > 0) { perTrade = cap * lev * (sl / 100); basis = "flat"; }
  }
  const total = perTrade === null ? null : r2(perTrade * n);
  const line = total === null
    ? `${n} stops in a row = −${n}R. Dollars are not fixed: the stop is set from each coin’s ATR at entry.`
    : `${n} stops in a row = −${usd(total)} (−${n}R)${basis === "fixed" ? ", at most" : ""}.`;
  return { streak: n, basis, perTradeUsd: perTrade === null ? null : r2(perTrade), usd: total, r: n, line, note: STRESS_NOTE };
}

/** Line 2: the exit, as the agent will trade it. */
function exitLine(config) {
  const key = gradedKey(config);
  const paper = paperAndDryOnly(config) ? " Paper & Dry run only." : ""; // asked of the live gates themselves, never typed here
  if (key) {
    const c = CONTRACTS[key];
    return `Exit: ${CONTRACT_NAMES[key].toLowerCase()} contract, stop ${plain(c.atrMult)}× H4 ATR-14, ${c.turn ? "no target, out when the daily trend turns" : c.halfAtR > 0 ? `half off at ${plain(c.halfAtR)}R and the stop to break-even, the rest at ${plain(c.rMultiple)}R` : `target ${plain(c.rMultiple)}R`}, ${c.maxHoldH}h hold.${paper}`;
  }
  if (usesForkExit(config)) return `Exit: your fork’s own. ${exitWords(config.forkExit, config.maxHoldHours)}${paper}`;
  const sl = num(config.slPercent), tp = num(config.tpPercent), hold = num(config.maxHoldHours);
  const parts = [];
  parts.push(config.volScaledStops ? "stop and target scaled to each coin’s ATR" : `stop ${sl > 0 ? `${plain(sl)}%` : "—"}, target ${tp > 0 ? `${plain(tp)}%` : "—"}${sl > 0 && tp > 0 ? ` (${plain(tp / sl)}R)` : ""}`);
  parts.push(hold > 0 ? `${plain(hold)}h max hold` : "no max hold set");
  const extras = [];
  if (Array.isArray(config.takeProfits) && config.takeProfits.length > 1) extras.push("scale-out ladder");
  if (num(config.trailingStopPct) > 0) extras.push("trailing stop");
  if (num(config.breakevenTriggerPct) > 0) extras.push("breakeven stop");
  if (config.dcaEnabled) extras.push("DCA ladder");
  return `Exit: ${parts.join(", ")}${extras.length ? `; ${extras.join(", ")} on` : ""}.`;
}

/** Line 3: the size and the caps. */
function riskLine(config) {
  const lev = num(config.leverage), cap = num(config.capitalPerTrade), tr = num(config.maxTradesPerDay), dl = num(config.maxDailyLossUsdc), risk = num(config.riskPerTradeUsd);
  const parts = [];
  if (gradedKey(config) && risk > 0) parts.push(`risks up to ${usd(risk)} a trade`);
  else if (cap > 0 && lev > 0) parts.push(`${usd(cap * lev)} notional a trade`);
  if (lev > 0) parts.push(`${plain(lev)}× leverage`);
  if (cap > 0) parts.push(`${gradedKey(config) && risk > 0 ? "margin ceiling" : "margin"} ${usd(cap)}`);
  if (tr > 0) parts.push(`up to ${plain(tr)} trades a day`);
  if (dl > 0) parts.push(`daily stop ${usd(dl)}`);
  return parts.length ? `Size: ${parts.join(", ")}.` : "Size: not set.";
}

/**
 * The config in 4 plain lines + the worst-streak stress. Facts and arithmetic only.
 * Returns { lines: [mode+universe, exit, size, circuit breakers], stress, text }.
 */
export function formatAgentBlueprint(config) {
  const cfg = config ?? {};
  const uni = universeWords(cfg.symbols);
  const mode = modeLabel(cfg.mode);
  const sig = signalModeLabel(cfg.signalMode, cfg.read);
  const line1 = `${mode}: ${sig} signal on ${uni ? `${uni.count} market${uni.count === 1 ? "" : "s"} (${uni.text})` : "no markets yet, so it evaluates nothing"}.`;
  const lines = [line1, exitLine(cfg), riskLine(cfg), guardrailBlueprintLine(cfg)];
  const stress = stressTest(cfg);
  return { lines, stress, text: [...lines, stress.line].join("\n") };
}

// ── Presets ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Each preset = `set` (existing config fields it writes, all matched by detectAgentPreset) + `off` (existing fields it
// switches off so the pair stays valid: the graded exit refuses a ladder / trail / breakeven / DCA / vol-scaled stop /
// vol-target / a hold other than 168h). Universe, signal mode and thresholds are never touched.
const GRADED_OFF = ["takeProfits", "trailingStopPct", "breakevenTriggerPct", "dcaEnabled", "volScaledStops", "volTargetPct"];
// A flat exit has no fixed risk, so the daily stop in R (agentGuardrails.mjs, needs riskPerTradeUsd) goes with it.
const FLAT_OFF = ["riskPerTradeUsd", "maxDailyLossR"];
// The live plan's house numbers (live-money-review.md) as a PAPER profile: $10 a trade, 3×, $300 margin ceiling, 4 a day, $30 a day.
const GRADED_SET = { riskPerTradeUsd: 10, leverage: 3, capitalPerTrade: 300, maxTradesPerDay: 4, maxDailyLossUsdc: 30, maxHoldHours: R_CONTRACT.maxHoldH };

export const AGENT_PRESETS = Object.freeze({
  "house-tight": Object.freeze({ key: "house-tight", label: "House Tight", hint: "1.2× ATR stop, 1.5R target, 168h. $10 a trade. Paper.", paperOnly: true,
    set: Object.freeze({ ...GRADED_SET, exitContract: "R_CONTRACT" }), off: GRADED_OFF }),
  "wide-stop": Object.freeze({ key: "wide-stop", label: "Wide Stop", hint: "2.0× ATR stop, 1.5R target, 168h. $10 a trade. Paper.", paperOnly: true,
    set: Object.freeze({ ...GRADED_SET, exitContract: "R_CONTRACT_WIDE" }), off: GRADED_OFF }),
  conservative: Object.freeze({ key: "conservative", label: "Conservative", hint: "2×, 1% stop, 1.5% target, 3 trades and $10 a day.",
    set: Object.freeze({ leverage: 2, capitalPerTrade: 50, slPercent: 1, tpPercent: 1.5, maxHoldHours: 24, maxTradesPerDay: 3, maxDailyLossUsdc: 10 }), off: FLAT_OFF }),
  balanced: Object.freeze({ key: "balanced", label: "Balanced", hint: "3×, 2% stop, 3% target, 5 trades and $30 a day.",
    set: Object.freeze({ leverage: 3, capitalPerTrade: 100, slPercent: 2, tpPercent: 3, maxHoldHours: 48, maxTradesPerDay: 5, maxDailyLossUsdc: 30 }), off: FLAT_OFF }),
  aggressive: Object.freeze({ key: "aggressive", label: "Aggressive", hint: "5×, 2.5% stop, 5% target, 8 trades and $75 a day.",
    set: Object.freeze({ leverage: 5, capitalPerTrade: 200, slPercent: 2.5, tpPercent: 5, maxHoldHours: 72, maxTradesPerDay: 8, maxDailyLossUsdc: 75 }), off: FLAT_OFF }),
});
/** Strip order. */
export const AGENT_PRESET_ORDER = Object.freeze(["house-tight", "wide-stop", "conservative", "balanced", "aggressive"]);

// "Off" for a field a preset switches off: unset, 0, false, or an empty ladder.
const isOff = (v) => v === undefined || v === null || v === false || v === 0 || v === "" || (Array.isArray(v) && v.length === 0);

/** The key of the preset this config matches exactly, else "custom". A hand edit of any field the preset owns = "custom". */
export function detectAgentPreset(config) {
  const cfg = config ?? {};
  for (const key of AGENT_PRESET_ORDER) {
    const p = AGENT_PRESETS[key];
    const setOk = Object.entries(p.set).every(([k, v]) => (typeof v === "string" ? cfg[k] === v : num(cfg[k]) === v));
    if (!setOk) continue;
    if (!Object.hasOwn(p.set, "exitContract") && (gradedKey(cfg) || usesForkExit(cfg))) continue; // a flat preset is not the graded exit, nor a fork's own
    if (p.off.every((k) => isOff(cfg[k]))) return key;
  }
  return "custom";
}

/**
 * The config after tapping a preset: its fields written, its `off` fields switched off, nothing else moved. A flat preset
 * also drops the graded exit (it is the exit it replaces); a graded preset leaves a live mode for PAPER (the graded exit never trades live).
 * Unknown key = the config unchanged. Pure: returns a new object.
 */
export function applyAgentPreset(config, key) {
  const p = Object.hasOwn(AGENT_PRESETS, key) ? AGENT_PRESETS[key] : null;
  if (!p) return { ...config };
  const next = { ...config, ...p.set };
  delete next.fork; delete next.forkExit; // a preset is its own exit and size: no longer that fork
  for (const k of p.off) next[k] = k === "takeProfits" ? undefined : k === "dcaEnabled" || k === "volScaledStops" ? false : 0;
  if (p.paperOnly) next.mode = isDryRunMode(next.mode) ? next.mode : "PAPER"; // a dry run may trade it too
  else next.exitContract = undefined;
  return next;
}

/** One plain line when a tap changed the mode, else null. */
export function presetModeNote(key, mode) {
  const p = Object.hasOwn(AGENT_PRESETS, key) ? AGENT_PRESETS[key] : null;
  return p?.paperOnly && mode && !placesNoOrders(mode) ? `Mode set to Paper: the ${p.label} exit is paper-only.` : null;
}
