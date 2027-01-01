// Dry run through lab-api: what may be stored, and that every route that stores an agent asks. index.js isn't importable without the
// worker runtime, so its routes are read by source position (as liveArmingRoutes.test.mjs); the rules run for real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dryRunRefusal, withStoredMode } from "./dryRunGate.mjs";
import * as push from "./push.mjs";
import { PAPER_AND_DRY_NOTE, isDryRunMode, modeLabel, placesNoOrders, startDryRun, endDryRun } from "../../app/lib/dryRun.mjs";
import { haltBlocksEntry } from "../../app/lib/liveHalt.mjs";
import { activationIsLive } from "../../app/lib/agentSession.mjs";
import { capsRefusal, liveArmingRefusal, needsLiveConfirm, paperAndDryOnly, paperOnlyStoreRefusal } from "../../app/lib/liveArming.mjs";
import { gradedExitRefusal } from "../../app/lib/gradedExit.mjs";
import { forkExitRefusal } from "../../app/lib/forkExit.mjs";
import { riskSizingRefusal } from "../../app/lib/riskSizing.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { readPaperConfig } from "../../app/lib/housePaper.mjs";
import { defaultPicks, forkAgentConfig, styleExit } from "../../app/lib/forkConfig.mjs";
import { configChallengeNeeded } from "./agentAuth.mjs";
import { walletLegs } from "../../app/lib/paperTape.mjs";
import { formatAgentBlueprint } from "../../app/lib/agentBlueprint.mjs";
import { agentForCopilot } from "../../app/lib/copilotLive.mjs";

const A = "0x" + "a1".repeat(20), CFG = { mode: "dry_run", signalMode: "FUNDING_ONLY", symbols: ["PERP_ETH_USDC"], capitalPerTrade: 100, leverage: 5, slPercent: 2, tpPercent: 3, maxHoldHours: 24, maxDailyLossUsdc: 50, maxTradesPerDay: 5 };
const kvOf = (o, down) => ({ reads: 0, async get(k) { this.reads++; if (down) throw new Error("KV down"); return o[k] ?? null; } });
const ask = async (o, config = CFG, down = false) => dryRunRefusal(kvOf(o, down), A, config);

test("what may be stored as a dry run: real limits, and nothing live still under way", async () => {
  assert.equal(await ask({}), null);
  const caps = await ask({}, { ...CFG, maxDailyLossUsdc: 0 }); assert.equal(caps.status, 400); assert.equal(caps.body.error, "caps_invalid");
  const pos = (p) => ({ [`agent:state:${A}`]: JSON.stringify({ current_position: { symbol: "PERP_ETH_USDC", direction: "SHORT", ...p } }) });
  const live = await ask(pos({ paper: false })); assert.equal(live.status, 409); assert.match(live.body.hint, /still holds a live short on ETH/);
  assert.equal(await ask(pos({ paper: true })), null); assert.equal(await ask(pos({ paper: true, dry: true })), null);
  assert.equal((await ask({ [`agent:entry:${A}`]: "{}" })).body.error, "live_order_settling");
  assert.equal((await ask({}, CFG, true)).status, 503, "unread is never 'nothing open'");
  for (const mode of ["PAPER", "ASSISTED", "AUTONOMOUS", undefined]) { const kv = kvOf({}, true); assert.equal(await dryRunRefusal(kv, A, { ...CFG, mode, maxDailyLossUsdc: 0 }), null); assert.equal(kv.reads, 0, "every other mode: not asked, nothing read"); }
});

test("one spelling is stored; every other config passes through as the same object", () => {
  for (const mode of ["DRY_RUN", "Dry run", "dryrun"]) assert.equal(withStoredMode({ mode }).mode, "dry_run");
  for (const c of [{ mode: "PAPER" }, { mode: "AUTONOMOUS" }, {}, null, undefined, { mode: "dry_run" }]) assert.equal(withStoredMode(c), c);
  for (const m of [undefined, null, "", "PAPER", "AUTONOMOUS", "ASSISTED", "dry", 5]) assert.equal(isDryRunMode(m), false);
  assert.deepEqual(["dry_run", "PAPER", "ASSISTED", "AUTONOMOUS", undefined].map(modeLabel), ["Dry run", "Paper", "Assisted", "Autonomous", "Paper"]);
});

test("every route that stores an agent asks before it writes, and none asks a dry run for a key", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const routes = ['if (request.method === "PUT" && !parts[2]) {', 'if (request.method === "PUT" && parts[2] === "config") {', 'if (request.method === "POST" && parts[2] === "directive") {', 'if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "activate") {', 'if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "mode") {'];
  for (const cond of routes) {
    const at = src.indexOf(cond); assert.ok(at > 0, cond);
    const body = src.slice(at, src.indexOf("\n      }\n", at)), i = body.indexOf("dryRunRefusal("), first = body.search(/AGENT_KV\.(put|delete)\(/);
    assert.ok(i > 0 && first > i, cond); assert.match(body, /withStoredMode\(|storedMode\(|DRY_RUN/, cond);
  }
  assert.equal((src.match(/AGENT_KV\.put\(`agent:config:/g) || []).length, 5, "a new route that stores a config joins this list");
  assert.equal((src.match(/dryRunRefusal\(/g) || []).length, 5);
  assert.match(src, /const isPaper = placesNoOrders\(config\?\.mode\);/);
  const get = src.slice(src.indexOf('if (request.method === "GET" && !parts[2]) {'), src.indexOf("tgLinked, liveHalt }"));
  assert.match(get, /state\.skip_log = skipLogView\(state\.skip_log\); delete state\.before_dry;/, "served in words");
});

// What the config routes ask, in one: null = stored.
const refusal = async (stored, next) => {
  const quiet = placesNoOrders(next.mode);
  return gradedExitRefusal(next, quiet) ?? riskSizingRefusal(next, quiet) ?? forkExitRefusal(next, quiet) ?? paperOnlyStoreRefusal(stored, next) ?? (await ask({}, next))?.body.hint ?? null;
};
const PAPER_ONLY = [
  ...REGISTERED_READS.map((r) => readPaperConfig(r.axis)), { ...readPaperConfig("quiet_reclaim"), exitContract: "R_CONTRACT_WIDE" },
  ...REGISTERED_READS.filter((r) => r.status !== "stopped").flatMap((r) => ["scale", "trail"].map((s) => forkAgentConfig(r.axis, { ...defaultPicks(r.axis), exit: styleExit(r.axis, s) }).config)),
  { ...CFG, signalMode: "BASIS_FADE" }, { ...CFG, signalMode: "OI_DIV_4H" }, { ...CFG, exitContract: "R_CONTRACT", maxHoldHours: 168, riskPerTradeUsd: 10 },
];

const stillPaper = (c) => !(c.signalMode === "BASIS_FADE" || (c.signalMode === "REGISTERED_READ" && !["R_CONTRACT_WIDE", "R_CONTRACT_RUNNER", "R_CONTRACT_TREND"].includes(c.exitContract)));

test("every strategy and every fork can be stored as a dry run, wherever Paper can; live only for /proof ones", async () => {
  assert.ok(PAPER_ONLY.length > 100);
  const open = { killPending: false, halt: { on: false }, twapActive: false };
  for (const c of PAPER_ONLY) {
    const name = `${c.read ?? c.signalMode} ${c.exitContract ?? "own exits"}`, dry = { ...c, mode: "dry_run" };
    for (const from of [null, { ...c, mode: "PAPER" }]) assert.equal(await refusal(from, dry), null, name);
    assert.equal(await refusal(dry, { ...c, mode: "PAPER" }), null, name); assert.equal(capsRefusal(dry), null, name);
    for (const mode of ["AUTONOMOUS", "ASSISTED"]) for (const from of [null, dry, { ...c, mode: "PAPER" }]) assert.equal(!!(await refusal(from, { ...c, mode })), stillPaper(c), `${name}: ${from?.mode} to ${mode}`);
    if (c.signalMode === "OI_DIV_4H") assert.equal(liveArmingRefusal({ ...c, mode: "AUTONOMOUS" }, open).code, "paper_only_strategy", name);
    assert.equal(paperAndDryOnly(dry), stillPaper(c), `${name}: the screen says so`);
  }
  for (const c of [CFG, { ...CFG, signalMode: "CONFLUENCE" }, { ...CFG, signalMode: "OI_ONLY" }, { ...CFG, signalMode: "MOMENTUM" }]) assert.equal(paperAndDryOnly(c), false, c.signalMode);
  assert.equal(paperAndDryOnly({ ...CFG, signalMode: "LEVEL_RECLAIM" }), true);
  assert.ok(gradedExitRefusal({ ...readPaperConfig("quiet_reclaim"), trailingStopPct: 1 }, true), "an exit that can't be put together is still refused");
});

test("the routes ask by 'places no orders', and the screen only leaves a note", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const asks = src.match(/(?:gradedExit|riskSizing|forkExit)Refusal\((?:cfgL|config), [^,;]*\)?/g); assert.equal(asks.length, 12);
  for (const a of asks) assert.match(a, /, placesNoOrders\((config\.)?mode\)/, a);
  const ui = readFileSync(new URL("../../app/pages/lab/DryRunMode.tsx", import.meta.url), "utf8");
  assert.match(ui, /\{paperAndDryOnly\(config\) && <p [^>]*C\.text\.muted[^>]*>\{PAPER_AND_DRY_NOTE\}<\/p>\}/); assert.doesNotMatch(ui, /disabled|SIGNAL|Refusal/);
  assert.equal(PAPER_AND_DRY_NOTE, "Paper & Dry run only. Live not enabled yet.");
});

test("nothing else takes a dry run for a live agent", async () => {
  assert.equal(placesNoOrders("dry_run"), true); assert.equal(placesNoOrders(undefined), false);
  assert.equal(haltBlocksEntry({ on: true }, "dry_run"), false); assert.equal(haltBlocksEntry({ on: true }, "AUTONOMOUS"), true); assert.equal(haltBlocksEntry({ on: true }, undefined), true);
  assert.equal(activationIsLive(CFG), false); assert.equal(activationIsLive({ mode: "ASSISTED" }), true);
  assert.equal(needsLiveConfirm(null, CFG), false); assert.equal(configChallengeNeeded(null, CFG), false);
  assert.equal(needsLiveConfirm(CFG, { ...CFG, mode: "AUTONOMOUS" }), true, "going live from a dry run is going live"); assert.equal(configChallengeNeeded(CFG, { ...CFG, mode: "AUTONOMOUS" }), true);
  const at = Date.UTC(2026, 11, 26), position = { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 2000, opened_at: at, paper: true, dry: true };
  assert.deepEqual(walletLegs({ current_position: position }), [], "no tape check: it is on no record");
  assert.match(formatAgentBlueprint(CFG).lines[0], /^Dry run: /);
  const said = JSON.stringify(agentForCopilot({ config: CFG, state: { active: true, current_position: position, skip_log: [{ at, kind: "skip", by: "spread", symbol: "PERP_ETH_USDC", n: { bps: 19 } }], before_dry: { day: { daily_pnl: 5 } } }, trades: [] }, at + 60_000));
  assert.match(said, /spread too wide \(19 bps\)/); assert.match(said, /dry run/); assert.doesNotMatch(said, /before_dry|"by"/);
  assert.match(push.agentEventMessage({ kind: "open", symbol: "PERP_ETH_USDC", direction: "LONG", paper: true, dry: true, entry: 2000 }), /would have opened ETH long.*dry run, no order placed/i);
});

test("the day's counts: set aside, then back exactly, whatever was missing", () => {
  for (const day of [{ daily_pnl: -3, trades_today: 2, last_reset: 9, cooldown_until: 77 }, { last_reset: 1 }, {}]) {
    const s = { active: true, paper_trades: [1], ...day }; startDryRun(s, 100);
    assert.deepEqual([s.daily_pnl, s.trades_today, s.last_reset, s.cooldown_until], [0, 0, 100, undefined]);
    s.daily_pnl = 999; s.loss_streak = 4; s.current_position = { dry: true, symbol: "x" };
    assert.equal(endDryRun(s).symbol, "x"); assert.deepEqual(JSON.parse(JSON.stringify(s)), { active: true, paper_trades: [1], ...day, current_position: null, last_skip: null });
  }
  const real = { current_position: { paper: false } }; assert.equal(endDryRun(real), null); assert.ok(real.current_position, "a real trade is never dropped");
});
