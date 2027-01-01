// What a new agent starts on (defaultAgent.mjs, borst 2027-01-01): Quiet reclaim on paper, exactly as its public run trades it;
// saved agents untouched; everything else picked from there gets the plain config, never the strategy's exit or caps.
// Run: node --test app/lib/defaultAgent.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_STRATEGY, defaultStrategyConfig, onDefaultStrategy, stepOff } from "./defaultAgent.mjs";
import { housePaperConfig } from "./housePaper.mjs";
import { isStopped } from "./readPipeline.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { BASIS_STRATEGIES } from "./basisAgent.mjs";

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const VIEW = src("pages/lab/AgentView.tsx"), TYPES = src("pages/lab/types.ts"), PRESETS = src("config/strategyPresets.ts");

// types.ts's own objects, evaluated from its text (its "@/…" imports don't load in node): BASE_CONFIG, PLAIN_CONFIG, DEFAULT_CONFIG.
function configs(strategy = defaultStrategyConfig) {
  const body = TYPES.slice(TYPES.indexOf("const BASE_CONFIG"))
    .replace(/export const/g, "const").replace(/: AgentConfig =/g, " =").replace(/ as Partial<AgentConfig> \| null/g, "");
  const block = PRESETS.slice(PRESETS.indexOf('id: "basis-cvd-stack"'));
  const cfg = new Function(`return ({${block.slice(block.indexOf("config: {") + 9, block.indexOf("\n    },"))}})`)();
  return new Function("presetById", "defaultStrategyConfig", `${body}\nreturn { BASE_CONFIG, PLAIN_CONFIG, DEFAULT_CONFIG };`)((id) => (id === "basis-cvd-stack" ? { config: cfg } : undefined), strategy);
}
const { PLAIN_CONFIG, DEFAULT_CONFIG } = configs();

test("a new agent starts on Quiet reclaim, on paper, at its public run's exact config", () => {
  assert.equal(DEFAULT_STRATEGY, "quiet_reclaim");
  assert.equal(isStopped(DEFAULT_STRATEGY), false, "the starting strategy must be running");
  for (const [k, v] of Object.entries(housePaperConfig("quiet_reclaim"))) assert.deepEqual(DEFAULT_CONFIG[k], v, k);
  assert.equal(DEFAULT_CONFIG.mode, "PAPER");
  assert.deepEqual(DEFAULT_CONFIG.symbols, ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]);
  assert.equal(DEFAULT_CONFIG.basisConfirm, undefined, "nothing of the old default rides along");
  assert.equal(gradedExitRefusal(DEFAULT_CONFIG), null, "it can be saved as it stands");
  assert.ok(onDefaultStrategy(DEFAULT_CONFIG));
});

test("if the owner stops it, a new agent starts on the plain config, never on a stopped strategy", () => {
  assert.deepEqual(configs(() => null).DEFAULT_CONFIG, PLAIN_CONFIG);
});

test("the plain config is the old default, number for number", () => {
  const b = BASIS_STRATEGIES.basis_cvd.config;
  for (const k of ["signalMode", "basisConfirm", "symbols", "leverage", "capitalPerTrade", "tpPercent", "slPercent", "maxHoldHours", "maxTradesPerDay", "maxDailyLossUsdc"]) assert.deepEqual(PLAIN_CONFIG[k], b[k], k);
  assert.deepEqual([PLAIN_CONFIG.mode, PLAIN_CONFIG.fundingThreshold, PLAIN_CONFIG.fundingPercentileMin, PLAIN_CONFIG.priceChangeThreshold], ["PAPER", 0.01, 95, 0.5]);
});

test("stepping off: the strategy's exit, hold and wide caps go; the owner's mode, coins and margin stay", () => {
  const mine = { ...DEFAULT_CONFIG, mode: "ASSISTED", symbols: ["PERP_ETH_USDC"], capitalPerTrade: 120, riskPerTradeUsd: 10, maxDailyLossR: 3 };
  const c = stepOff(mine, PLAIN_CONFIG);
  assert.deepEqual([c.mode, c.symbols, c.capitalPerTrade], ["ASSISTED", ["PERP_ETH_USDC"], 120]);
  for (const k of ["read", "exitContract", "riskPerTradeUsd", "maxDailyLossR"]) assert.ok(!(k in c), k);
  assert.deepEqual([c.signalMode, c.maxHoldHours, c.maxDailyLossUsdc, c.maxTradesPerDay, c.leverage], ["BASIS_FADE", 12, 10, 3, 5]);
  assert.equal(mine.read, "quiet_reclaim", "the input is never changed");
});

test("anything that isn't the untouched default is handed back as the same object", () => {
  for (const c of [PLAIN_CONFIG, { signalMode: "CONFLUENCE" }, { ...DEFAULT_CONFIG, read: "level_reclaim" }, { ...DEFAULT_CONFIG, exitContract: "R_CONTRACT_WIDE" },
    { ...DEFAULT_CONFIG, exitContract: undefined, fork: { of: "quiet_reclaim" }, forkExit: { stopAtr: 1.2, targetR: 5 } }, { ...DEFAULT_CONFIG, fork: { of: "quiet_reclaim" } }, {}, null, undefined]) assert.equal(stepOff(c, PLAIN_CONFIG), c);
});

test("a style tapped on a new agent can be saved: no 168h exit under a 6h hold (it would be refused)", () => {
  const day = { maxHoldHours: 6, tpPercent: 1.5, slPercent: 0.75, maxTradesPerDay: 4, fundingThreshold: 0.02, signalMode: "CONFLUENCE" };
  assert.match(src("config/agentStyles.ts"), /maxHoldHours: 6, tpPercent: 1\.5, slPercent: 0\.75, maxTradesPerDay: 4, fundingThreshold: 0\.02, signalMode: "CONFLUENCE"/);
  assert.notEqual(gradedExitRefusal({ ...DEFAULT_CONFIG, ...day }), null, "without stepping off it is refused");
  const c = { ...stepOff(DEFAULT_CONFIG, PLAIN_CONFIG), ...day };
  assert.equal(gradedExitRefusal(c), null);
  assert.deepEqual(c, { ...stepOff(DEFAULT_CONFIG, PLAIN_CONFIG), ...day });
  // the same form a new agent got from that tap before the change
  for (const [k, v] of Object.entries({ ...PLAIN_CONFIG, ...day })) assert.deepEqual(c[k], v, k);
});

test("the Agent tab: saved agents load whole; saved and copied strategies fill gaps from the plain config; every other pick steps off", () => {
  assert.match(VIEW, /if \(data\.config && !serverConfigLoadedRef\.current\) \{\s*setConfig\(data\.config\);/);
  assert.equal(VIEW.split("setConfig({ ...PLAIN_CONFIG, ...EXPERIMENTAL_FILTERS_OFF, ...s.config })").length - 1, 2);
  assert.ok(!VIEW.includes("...DEFAULT_CONFIG"), "nothing is filled from the default strategy");
  assert.match(VIEW, /if \(!data\.config\) setConfig\(\(prev\) => stepOff\(prev, PLAIN_CONFIG\)\);\s*const onto = /, "a hand-off, before it is laid on");
  assert.match(VIEW, /startPaper\(onto\(data\.config \|\| PLAIN_CONFIG\)/, "and the one-tap start sends the same thing");
  for (const s of ["...stepOff(prev, PLAIN_CONFIG), ...EXPERIMENTAL_FILTERS_OFF, ...clean", "...stepOff(prev, PLAIN_CONFIG), ...p.config",
    "...stepOff(prev, PLAIN_CONFIG), ...EXPERIMENTAL_FILTERS_OFF, ...p.config", "const prev = stepOff(from, PLAIN_CONFIG)", "...stepOff(config, PLAIN_CONFIG), signalMode: v"]) assert.ok(VIEW.includes(s), s);
});

test("the CVD preset says its data feed is weak, in the list and where the confirm is picked", () => {
  const b = PRESETS.slice(PRESETS.indexOf('id: "basis-cvd-stack"'), PRESETS.indexOf('id: "regime-gated-invert"'));
  assert.match(b, /tag: "WEAK DATA FEED"/);
  assert.match(b, /last 100 trades each hour/);
  assert.match(VIEW, /Weak data feed: its order flow is only the last 100 trades each hour\./);
  assert.match(VIEW, /p\.tag\.includes\("WEAK"\) \? SIGNAL\.watch/);
});
