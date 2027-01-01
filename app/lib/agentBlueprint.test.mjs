// app/lib/agentBlueprint.mjs. Run: node --test app/lib/agentBlueprint.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  formatAgentBlueprint, stressTest, AGENT_PRESETS, AGENT_PRESET_ORDER, detectAgentPreset, applyAgentPreset, presetModeNote, STRESS_NOTE,
} from "./agentBlueprint.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { riskSizingRefusal } from "./riskSizing.mjs";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { readPaperConfig } from "./housePaper.mjs";
import { paperAndDryOnly } from "./liveArming.mjs";

// A stand-in for the form's starting config: other numbers, a ladder-free flat exit, the graded exit off.
const DEFAULT_CONFIG_FOR_TEST = { mode: "PAPER", signalMode: "BASIS_FADE", symbols: ["PERP_ETH_USDC"], leverage: 4, capitalPerTrade: 70, slPercent: 1.5,
  tpPercent: 2.5, maxHoldHours: 12, maxTradesPerDay: 6, maxDailyLossUsdc: 20 };
const flat = { mode: "PAPER", signalMode: "FUNDING_ONLY", symbols: ["PERP_ETH_USDC", "PERP_BTC_USDC"], leverage: 3, capitalPerTrade: 100,
  slPercent: 2, tpPercent: 3, maxHoldHours: 48, maxTradesPerDay: 5, maxDailyLossUsdc: 30 };

test("flat exit: four plain lines, arithmetic from the config", () => {
  const b = formatAgentBlueprint(flat);
  assert.equal(b.lines.length, 4);
  assert.equal(b.lines[3], "Breakers: none on.");
  assert.equal(b.lines[0], "Paper: Funding signal on 2 markets (ETH, BTC).");
  assert.equal(b.lines[1], "Exit: stop 2%, target 3% (1.5R), 48h max hold.");
  assert.equal(b.lines[2], "Size: $300 notional a trade, 3× leverage, margin $100, up to 5 trades a day, daily stop $30.");
});

test("stress, flat: notional × stop % × 3, and −3R", () => {
  const s = stressTest(flat);
  assert.equal(s.basis, "flat");
  assert.equal(s.perTradeUsd, 6); // 100 × 3 × 2%
  assert.equal(s.usd, 18);
  assert.equal(s.r, 3);
  assert.equal(s.line, "3 stops in a row = −$18 (−3R).");
  assert.equal(s.note, STRESS_NOTE);
});

test("stress, graded exit + fixed risk: 3 × the risk, said 'at most'", () => {
  const s = stressTest({ ...flat, exitContract: "R_CONTRACT", riskPerTradeUsd: 10 });
  assert.equal(s.basis, "fixed");
  assert.equal(s.usd, 30);
  assert.equal(s.line, "3 stops in a row = −$30 (−3R), at most.");
});

test("stress, graded exit without fixed risk: dollars are not invented", () => {
  const s = stressTest({ ...flat, exitContract: "R_CONTRACT" });
  assert.equal(s.basis, "unsized");
  assert.equal(s.usd, null);
  assert.match(s.line, /−3R\. Dollars are not fixed/);
  assert.equal(stressTest({}).usd, null); // missing numbers: null, never 0 or NaN
  assert.equal(stressTest({ ...flat, slPercent: "x" }).usd, null);
  assert.equal(stressTest(flat, 5).usd, 30);
});

test("graded blueprint reads the contract numbers from the frozen objects", () => {
  const h = formatAgentBlueprint({ ...flat, ...AGENT_PRESETS["house-tight"].set });
  assert.equal(h.lines[1], "Exit: house contract, stop 1.2× H4 ATR-14, target 1.5R, 168h hold. Paper & Dry run only.");
  assert.equal(h.lines[2], "Size: risks up to $10 a trade, 3× leverage, margin ceiling $300, up to 4 trades a day, daily stop $30.");
  const w = formatAgentBlueprint({ ...flat, ...AGENT_PRESETS["wide-stop"].set });
  assert.equal(w.lines[1], "Exit: wide contract, stop 2× H4 ATR-14, target 1.5R, 168h hold. Paper & Dry run only.");
});

test("'Paper & Dry run only' is said exactly where live is refused, on every strategy and every exit", () => {
  const note = (c) => /Paper & Dry run only\.$/.test(formatAgentBlueprint(c).lines[1]);
  for (const { axis } of REGISTERED_READS) { const c = readPaperConfig(axis); assert.equal(note(c), paperAndDryOnly(c), axis); }
  assert.equal(note(readPaperConfig("quiet_reclaim")), false, "open for Assisted and Live since 2026-12-29");
  for (const c of [{ ...readPaperConfig("quiet_reclaim"), exitContract: "R_CONTRACT_WIDE" }, readPaperConfig("quiet_runner_btc"), { ...flat, exitContract: "R_CONTRACT", maxHoldHours: 168 }]) assert.equal(note(c), true, JSON.stringify(c.exitContract));
  const src = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /never trades live|never runs live|HOUSE EXIT — PAPER/);
});

test("no markets, one market, many markets, other signal names", () => {
  assert.equal(formatAgentBlueprint({ ...flat, symbols: [] }).lines[0], "Paper: Funding signal on no markets yet, so it evaluates nothing.");
  assert.match(formatAgentBlueprint({ ...flat, symbols: ["PERP_SOL_USDC"] }).lines[0], /on 1 market \(SOL\)/);
  const many = formatAgentBlueprint({ ...flat, symbols: ["ETH", "BTC", "SOL", "ARB", "WLD", "OP"] }).lines[0];
  assert.match(many, /6 markets \(ETH, BTC, SOL, ARB \+2\)/);
  assert.match(formatAgentBlueprint({ ...flat, signalMode: "REGISTERED_READ", read: "session_fade", mode: "ASSISTED" }).lines[0], /^Assisted: NY open fade signal/);
  assert.match(formatAgentBlueprint({ ...flat, signalMode: "LEVEL_RECLAIM", mode: "PAPER" }).lines[0], /^Paper: Level reclaim signal/);
  assert.match(formatAgentBlueprint({ ...flat, signalMode: "OI_DIV_4H", mode: "PAPER" }).lines[0], /^Paper: OI divergence 4h signal/);
  assert.match(formatAgentBlueprint({ ...flat, signalMode: "REGISTERED_READ", read: "quiet_reclaim", mode: "PAPER" }).lines[0], /^Paper: Quiet reclaim signal/);
});

test("extras on a flat exit are named, not hidden", () => {
  const t = formatAgentBlueprint({ ...flat, takeProfits: [{ pct: 2, sizePct: 50 }, { pct: 4, sizePct: 50 }], trailingStopPct: 1, dcaEnabled: true }).lines[1];
  assert.match(t, /; scale-out ladder, trailing stop, DCA ladder on\.$/);
  assert.match(formatAgentBlueprint({ ...flat, volScaledStops: true }).lines[1], /scaled to each coin’s ATR/);
});

test("words: facts only, no hype and no advice", () => {
  const all = [formatAgentBlueprint(flat).text, formatAgentBlueprint({ ...flat, ...AGENT_PRESETS["house-tight"].set }).text, ...AGENT_PRESET_ORDER.map((k) => AGENT_PRESETS[k].hint)].join("\n");
  assert.doesNotMatch(all, /proven|edge|alpha|safe|recommend|should|best|profit|guarantee|\+EV/i);
});

test("every preset round-trips: apply → detect gives the same key; a hand edit gives custom", () => {
  for (const key of AGENT_PRESET_ORDER) {
    const next = applyAgentPreset(DEFAULT_CONFIG_FOR_TEST, key);
    assert.equal(detectAgentPreset(next), key, key);
    for (const field of Object.keys(AGENT_PRESETS[key].set)) {
      const v = next[field];
      const edited = { ...next, [field]: typeof v === "string" ? "R_CONTRACT_X" : v + 1 };
      assert.equal(detectAgentPreset(edited), "custom", `${key}.${field}`);
    }
  }
  assert.equal(detectAgentPreset(DEFAULT_CONFIG_FOR_TEST), "custom");
  assert.equal(detectAgentPreset(undefined), "custom");
});

test("presets touch only existing numeric config fields, never the universe or the signal", () => {
  const known = new Set(["leverage", "capitalPerTrade", "slPercent", "tpPercent", "maxHoldHours", "maxTradesPerDay", "maxDailyLossUsdc", "riskPerTradeUsd", "exitContract"]);
  for (const key of AGENT_PRESET_ORDER) for (const f of Object.keys(AGENT_PRESETS[key].set)) assert.ok(known.has(f), `${key}.${f}`);
  const before = { ...DEFAULT_CONFIG_FOR_TEST, symbols: ["PERP_ETH_USDC"], signalMode: "MOMENTUM", priceChangeThreshold: 1.1, invertSignal: true };
  for (const key of AGENT_PRESET_ORDER) {
    const next = applyAgentPreset(before, key);
    assert.deepEqual(next.symbols, ["PERP_ETH_USDC"]);
    assert.equal(next.signalMode, "MOMENTUM");
    assert.equal(next.priceChangeThreshold, 1.1);
    assert.equal(next.invertSignal, true);
    assert.equal(before.leverage, DEFAULT_CONFIG_FOR_TEST.leverage); // input never mutated
  }
});

test("graded presets pass the server's own checks, even over a ladder / trail / DCA / live mode", () => {
  const messy = { ...flat, mode: "AUTONOMOUS", takeProfits: [{ pct: 2, sizePct: 50 }, { pct: 4, sizePct: 50 }], trailingStopPct: 1, breakevenTriggerPct: 1,
    dcaEnabled: true, volScaledStops: true, volTargetPct: 2, maxHoldHours: 12 };
  for (const key of ["house-tight", "wide-stop"]) {
    const next = applyAgentPreset(messy, key);
    assert.equal(next.mode, "PAPER");
    assert.equal(gradedExitRefusal(next, next.mode === "PAPER"), null, key);
    assert.equal(riskSizingRefusal(next, true), null, key);
    assert.equal(detectAgentPreset(next), key);
  }
  assert.equal(AGENT_PRESETS["house-tight"].set.exitContract, "R_CONTRACT");
  assert.equal(AGENT_PRESETS["wide-stop"].set.exitContract, "R_CONTRACT_WIDE");
});

test("flat presets drop the graded exit + fixed risk, keep the mode, and need no refusal", () => {
  const graded = applyAgentPreset({ ...flat, mode: "ASSISTED" }, "house-tight");
  const back = applyAgentPreset(graded, "balanced");
  assert.equal(back.exitContract, undefined);
  assert.equal(back.riskPerTradeUsd, 0);
  assert.equal(gradedExitRefusal(back, false), null);
  assert.equal(riskSizingRefusal(back, false), null);
  const live = applyAgentPreset({ ...flat, mode: "AUTONOMOUS" }, "conservative");
  assert.equal(live.mode, "AUTONOMOUS"); // a flat preset never changes the mode
  assert.equal(detectAgentPreset(back), "balanced");
});

test("a flat preset is not detected while the graded exit is on", () => {
  assert.equal(detectAgentPreset({ ...applyAgentPreset(flat, "balanced"), exitContract: "R_CONTRACT" }), "custom");
});

test("preset values sit inside the form's own bounds (NumberField min / max)", () => {
  const bounds = { leverage: [1, 20], capitalPerTrade: [10, 10000], tpPercent: [0.25, 10], slPercent: [0.25, 5], maxHoldHours: [1, 336], maxTradesPerDay: [1, 50], maxDailyLossUsdc: [1, 500] };
  for (const key of AGENT_PRESET_ORDER) for (const [f, [lo, hi]] of Object.entries(bounds)) {
    const v = AGENT_PRESETS[key].set[f];
    if (v !== undefined) assert.ok(v >= lo && v <= hi, `${key}.${f}=${v}`);
  }
});

test("a dry run keeps its mode under every preset: it may trade the house exits too", () => {
  for (const key of Object.keys(AGENT_PRESETS)) {
    assert.equal(applyAgentPreset({ mode: "dry_run" }, key).mode, "dry_run", key); assert.equal(presetModeNote(key, "dry_run"), null, key);
    if (AGENT_PRESETS[key].paperOnly) assert.equal(applyAgentPreset({ mode: "AUTONOMOUS" }, key).mode, "PAPER", key);
  }
});

test("mode note: only when a paper-only preset changed the mode", () => {
  assert.equal(presetModeNote("house-tight", "AUTONOMOUS"), "Mode set to Paper: the House Tight exit is paper-only.");
  assert.equal(presetModeNote("house-tight", "PAPER"), null);
  assert.equal(presetModeNote("balanced", "AUTONOMOUS"), null);
  assert.equal(presetModeNote("nope", "AUTONOMOUS"), null);
});

test("line 4 names the circuit breakers that are on (agentGuardrails.mjs)", () => {
  const house = applyAgentPreset(flat, "house-tight");
  const on = formatAgentBlueprint({ ...house, maxDailyLossR: 3, maxConsecutiveLosses: 3, cooldownHours: 12 });
  assert.equal(on.lines[3], "Breakers: −3R daily stop, 12h pause after 3 losses in a row.");
  assert.match(on.text, /Breakers: −3R daily stop/);
  // a flat exit has no R: a flat preset switches the R stop off, the streak pause stays
  const back = applyAgentPreset({ ...house, maxDailyLossR: 3, maxConsecutiveLosses: 3, cooldownHours: 12 }, "balanced");
  assert.equal(back.maxDailyLossR, 0);
  assert.equal(back.maxConsecutiveLosses, 3);
  assert.equal(formatAgentBlueprint(back).lines[3], "Breakers: 12h pause after 3 losses in a row.");
  assert.equal(detectAgentPreset(back), "balanced", "breakers don't make a preset custom");
});
