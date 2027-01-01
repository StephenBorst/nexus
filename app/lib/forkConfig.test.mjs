import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { shelfConfig } from "./strategyShelf.mjs";
import { readPaperConfig, HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, housePaperWideConfig, YARDSTICK_IDS, yardstickConfig } from "./housePaper.mjs";
import { gradedExitRefusal, gradedExitLevels, gradedContractOf } from "./gradedExit.mjs";
import { paperConfigMismatch, PAPER_SETUPS } from "./paperClaim.mjs";
import { parsePaperLink } from "./callLink.mjs";
import { fixedExits, forkCoins, defaultPicks, styleExit, styleOf, picksProblem, forkAgentConfig, forkChanges, exitWords, forkHref, parseForkLink, picksOf, EXIT_STYLES } from "./forkConfig.mjs";
import { cleanForkExit, forkExitProblem, forkExitRefusal, forkContractOf, forkPlanAt, exitConfigOf, isFork, settleFork, keepFork, forkRule, forkStamp } from "./forkExit.mjs";

const RUNNING = REGISTERED_READS.filter((r) => r.status !== "stopped").map((r) => r.axis);
const X = "range_z_fade", T = 1_800_000_000_000;
const make = (read, change = {}) => forkAgentConfig(read, { ...defaultPicks(read), ...change });

test("nothing changed = the original's exact config, with no fork on it (every running strategy)", () => {
  assert.ok(RUNNING.length > 25);
  for (const r of RUNNING) {
    const f = make(r);
    assert.equal(f.changed, false); assert.deepEqual(f.config, shelfConfig({ kind: "read", id: r }), r); assert.equal(isFork(f.config), false);
  }
  assert.equal(defaultPicks("xs_regime_momo"), null, "a stopped strategy can't be forked");
  assert.equal(forkAgentConfig("nope", {}), null);
});

test("every style on every strategy is a valid paper config, and only a registered read may take its exits live", () => {
  for (const r of RUNNING.filter((x) => !fixedExits(x))) for (const s of ["scale", "trail"]) { // the slow trend keeps its own exit: slowTrend.test.mjs
    const { config, changed } = make(r, { exit: styleExit(r, s) });
    assert.equal(changed, true); assert.equal(config.mode, "PAPER"); assert.equal(config.invertSignal, false); assert.equal(config.read, r);
    assert.equal(config.exitContract, undefined); assert.equal(gradedExitRefusal(config, true), null);
    assert.equal(forkExitRefusal(config, true), null, `${r} ${s}`); assert.equal(forkExitRefusal(config, false), null); assert.match(forkExitRefusal({ ...config, signalMode: "OI_DIV_4H" }, false), /paper only/);
    assert.equal(styleOf(r, config.forkExit, config.maxHoldHours), s);
  }
  assert.deepEqual(EXIT_STYLES.map((s) => s.id), ["original", "scale", "trail", "custom"]);
  assert.deepEqual(styleExit(X, "scale"), { stopAtr: 1.2, targetR: 2, halfAtR: 1, beAtR: 1, trailR: 0 });
  assert.deepEqual(styleExit(X, "trail"), { stopAtr: 1.2, targetR: 5, halfAtR: 1.5, beAtR: 0, trailR: 1 });
  assert.equal(styleExit("oi_flush_snap", "scale").targetR, 1, "scaled to its own 0.75R target");
});

test("coins or size only keep the original's exit; the coin list is its own plus what it is recorded on", () => {
  const { config } = make(X, { coins: ["BTC", "ZEC"], margin: 100, leverage: 5 });
  assert.deepEqual(config.symbols, ["PERP_BTC_USDC", "PERP_ZEC_USDC"]); assert.equal(config.exitContract, "R_CONTRACT"); assert.equal(config.forkExit, undefined);
  assert.equal(config.capitalPerTrade, 100); assert.equal(config.leverage, 5); assert.deepEqual(config.fork, { of: X, at: 0 });
  assert.ok(!forkCoins(X).own.includes("WLD") && forkCoins(X).own.length === 10 && forkCoins(X).more.length === 8);
  assert.deepEqual(forkCoins("quiet_reclaim"), { own: ["BTC", "ETH", "SOL"], more: [] });
  const all = make(X, { exit: styleExit(X, "scale") }).config;
  assert.deepEqual(all.symbols, readPaperConfig(X).symbols, "coins untouched = the original's own list, letter for letter");
});

test("bad picks are refused in plain words, and build nothing", () => {
  const bad = (change, re) => { const p = { ...defaultPicks(X), ...change }; assert.match(picksProblem(X, p), re); assert.equal(forkAgentConfig(X, p), null); assert.equal(forkHref(X, p), null); };
  bad({ coins: [] }, /at least one coin/); bad({ coins: ["FAKE"] }, /isn’t recorded/);
  bad({ margin: 5 }, /Margin/); bad({ margin: NaN }, /Margin/); bad({ leverage: 2.5 }, /whole number/); bad({ leverage: 50 }, /Leverage/); bad({ margin: 10, leverage: 2 }, /worth at least/);
  const e = styleExit(X, "scale");
  bad({ exit: { ...e, stopAtr: 0 } }, /stop/); bad({ exit: { ...e, targetR: 50 } }, /target/); bad({ exit: { ...e, halfAtR: 2 } }, /Half/);
  bad({ exit: { ...e, beAtR: 3 } }, /break-even/); bad({ exit: { ...e, trailR: 9 } }, /trail/i); bad({ exit: { ...e, halfAtR: 0, trailR: 2 } }, /only start at the last target/);
  bad({ hold: 0 }, /hold/); bad({ hold: 500 }, /hold/); bad({ hold: 4.5 }, /hold/);
  assert.match(forkExitProblem(null, 5), /can’t be read/); assert.equal(cleanForkExit([1]), null);
});

test("a fork's exits never mix with another exit system", () => {
  const { config } = make(X, { exit: styleExit(X, "scale") });
  for (const more of [{ exitContract: "R_CONTRACT" }, { dcaEnabled: true }, { volScaledStops: true }, { takeProfits: [{ pct: 1, sizePct: 100 }] }, { trailingStopPct: 1 }, { breakevenTriggerPct: 1 }]) {
    assert.ok(forkExitRefusal({ ...config, ...more }, true), JSON.stringify(more));
  }
  assert.equal(forkExitRefusal({ mode: "AUTONOMOUS" }, false), null, "an agent with no fork exits is never asked");
});

test("R to %: one ruler with the house exit, and an original exit written as a fork gives the original's levels", () => {
  const plain = { ...make(X, { exit: styleExit(X, "scale") }).config, forkExit: styleExit(X, "original") };
  for (const atr of [0.004, 0.02, 0.055]) {
    const lv = gradedExitLevels(atr, forkContractOf(plain));
    assert.deepEqual(lv, gradedExitLevels(atr, gradedContractOf(readPaperConfig(X))));
    assert.deepEqual(forkPlanAt(plain, lv).takeProfits, [{ pct: lv.tpPercent, sizePct: 100 }]);
    const plan = forkPlanAt(make(X, { exit: { stopAtr: 1.2, targetR: 5, halfAtR: 0, beAtR: 0.25, trailR: 1 } }).config, lv).exit_plan;
    assert.ok(plan.breakevenBufferPct < plan.breakevenTriggerPct, "break-even always sits under its own trigger");
    assert.equal(plan.trailActivatePct, plan.trailingStopPct, "with no half, the trail starts where it would sit at the entry");
  }
  assert.equal(forkPlanAt(plain, null), null); assert.equal(forkPlanAt(readPaperConfig(X), { slPercent: 2, tpPercent: 3 }), null);
  const cfg = { maxHoldHours: 5 }; assert.equal(exitConfigOf({ symbol: "x" }, cfg), cfg, "any other position reads the agent's settings, untouched");
});

test("the server owns the start: kept while coins and exits hold, new when they change, never the request's", () => {
  const scale = make(X, { exit: styleExit(X, "scale") }).config;
  const a = settleFork({ ...scale, fork: { of: X, at: 5, extra: 1 } }, null, T); assert.deepEqual(a.fork, { of: X, at: T });
  assert.equal(settleFork({ ...scale, capitalPerTrade: 500, fork: { of: X, at: 1 } }, a, T + 9).fork.at, T, "size doesn't restart it");
  assert.equal(settleFork({ ...scale, symbols: [...scale.symbols].reverse() }, a, T + 9).fork.at, T);
  assert.equal(settleFork({ ...scale, symbols: ["PERP_BTC_USDC"] }, a, T + 9).fork.at, T + 9);
  assert.equal(settleFork(make(X, { exit: styleExit(X, "trail") }).config, a, T + 9).fork.at, T + 9);
  assert.equal(settleFork(make("level_reclaim", { exit: styleExit("level_reclaim", "scale") }).config, a, T + 9).fork.at, T + 9);
  assert.equal(settleFork(scale, { ...a, fork: { of: X, at: T + 100 } }, T + 9).fork.at, T + 9, "a start in the future isn't kept");
  // no longer that fork: the fork fields go, the rest stays
  for (const off of [{ signalMode: "FUNDING_ONLY" }, { read: "level_reclaim" }, { fork: undefined }, { fork: "x" }]) {
    const b = settleFork({ ...a, ...off }, a, T); assert.equal("fork" in b || "forkExit" in b, false, JSON.stringify(off)); assert.equal(b.capitalPerTrade, 50);
  }
  const other = { signalMode: "FUNDING_ONLY", symbols: [] }; assert.equal(settleFork(other, a, T), other, "any other agent's config comes back untouched");
  assert.equal(forkRule(other), null);
  assert.deepEqual(forkStamp(a, "k"), { fork_of: X, fork_at: T }); assert.deepEqual(forkStamp(a, null), {}); assert.deepEqual(forkStamp(scale, "k"), {}, "no start = no name"); assert.deepEqual(forkStamp(other, "k"), {});
});

test("no house, wide or yardstick run is a fork or carries a fork's exits", () => {
  const all = [...Object.keys(HOUSE_PAPER_IDS).map(readPaperConfig), ...Object.keys(HOUSE_PAPER_WIDE_IDS).map(housePaperWideConfig), ...Object.keys(YARDSTICK_IDS).map(yardstickConfig)];
  for (const c of all) { assert.equal(isFork(c), false); assert.equal("forkExit" in c || "fork" in c, false); assert.equal(settleFork(c, null, T), c); }
});

test("a fork can't be claimed as a strategy's own paper wallet", () => {
  for (const change of [{ exit: styleExit(X, "scale") }, { coins: ["BTC"] }, { margin: 60 }]) assert.ok(paperConfigMismatch(make(X, change).config, PAPER_SETUPS[X].config).length, JSON.stringify(change));
});

test("editing the agent form: another strategy or another exit ends the fork; coins, size and limits don't", () => {
  const own = make(X, { exit: styleExit(X, "scale") }).config, coins = make(X, { coins: ["BTC"] }).config;
  for (const c of [own, coins]) {
    for (const edit of [{ symbols: ["PERP_ETH_USDC"] }, { leverage: 7 }, { maxDailyLossUsdc: 5 }, { tpPercent: 9 }]) { const n = { ...c, ...edit }; assert.equal(keepFork(n), n); }
    for (const edit of [{ signalMode: "OI_ONLY" }, { read: "spot_absorb" }]) { const n = keepFork({ ...c, ...edit }); assert.equal("fork" in n || "forkExit" in n, false); }
  }
  for (const edit of [{ exitContract: "R_CONTRACT" }, { trailingStopPct: 2 }, { dcaEnabled: true }, { takeProfits: [{ pct: 1, sizePct: 50 }] }]) assert.equal(isFork(keepFork({ ...own, ...edit })), false);
  assert.equal(isFork(keepFork({ ...coins, exitContract: undefined })), false);
  const plain = { signalMode: "OI_ONLY" }; assert.equal(keepFork(plain), plain);
});

test("the sheet opens again on what the agent runs", () => {
  for (const change of [{}, { coins: ["BTC", "ZEC"], margin: 80, leverage: 2 }, { exit: styleExit(X, "trail"), hold: 72 }]) {
    const p = { ...defaultPicks(X), ...change }; assert.deepEqual(picksOf(forkAgentConfig(X, p).config), p);
  }
  assert.equal(picksOf({ signalMode: "OI_ONLY" }), null); assert.equal(picksOf(null), null);
});

test("what it changed, said plainly", () => {
  assert.deepEqual(forkChanges(readPaperConfig(X)), []);
  assert.deepEqual(forkChanges(make(X, { coins: ["BTC", "ETH", "SOL"], margin: 100, leverage: 5 }).config), ["Coins: BTC, ETH and SOL (the original trades 10)", "Size: $500 a trade (the original $150)"]);
  assert.deepEqual(forkChanges({ ...make(X, { exit: styleExit(X, "scale") }).config, maxConsecutiveLosses: 3 }), [
    "Exits: Stop at 1.2× the 4h ATR (that is 1R). Half comes off at 1R and the stop moves to break-even. The rest closes at 2R. Closed after 168h at the latest.",
    "Pauses after 3 losses in a row (your circuit breaker)",
  ]);
  assert.equal(exitWords(styleExit(X, "trail"), 168), "Stop at 1.2× the 4h ATR (that is 1R). Half comes off at 1.5R. From 1.5R the stop follows 1R behind the best price, out at 5R at the latest. Closed after 168h at the latest.");
  assert.match(exitWords({ stopAtr: 1, targetR: 3, halfAtR: 0, beAtR: 1, trailR: 0 }, 24), /The stop moves to break-even at 1R\. It closes at 3R\./);
});

test("the link carries every pick there and back, and nothing it can't run", () => {
  for (const r of RUNNING) for (const s of fixedExits(r) ? ["original"] : ["original", "scale", "trail"]) {
    const p = { ...defaultPicks(r), exit: fixedExits(r) ? null : styleExit(r, s), margin: 75, leverage: 4 }, href = forkHref(r, p);
    assert.deepEqual(parseForkLink(href.split("?")[1]), { read: r, picks: p }); assert.equal(parsePaperLink(href.split("?")[1]), null, "never also the run-as-is link");
  }
  assert.deepEqual(parseForkLink("tab=agent&fork=range_z_fade").picks, defaultPicks(X));
  for (const q of ["", "fork=nope", "fork=xs_regime_momo", "fork=range_z_fade&coins=FAKE", "fork=range_z_fade&m=1e9", "fork=range_z_fade&x=1_2", "fork=range_z_fade&coins=", "fork=../x"]) assert.equal(parseForkLink(q), null, q);
});

test("lab-api asks on every route that stores an agent's strategy, before it stores it", () => {
  const src = readFileSync(new URL("../../workers/nexus-lab-api/index.js", import.meta.url), "utf8");
  const stores = [...src.matchAll(/AGENT_KV\.put\(`agent:config:\$\{address\}`, JSON\.stringify\((\w+)\)/g)];
  // orderCfg = a direct order on the saved agent: it brings its own levels, so exec never asks a fork's exits for one
  assert.deepEqual(stores.map((m) => m[1]), ["config", "config", "orderCfg", "config", "config"]);
  let from = 0;
  for (const m of stores) { if (m[1] === "config") assert.ok(src.slice(from, m.index).includes("forkExitRefusal("), `store at ${m.index}`); from = m.index; }
  assert.equal([...src.matchAll(/await settledFork\(AGENT_KV, address, config\)/g)].length, 3, "the last one only changes the mode of a stored config");
});

// borst 2026-12-29: the sheet offers Assisted and Live. They travel on the link and only ever load; the server still decides.
test("Assisted and Live picks keep their mode through the config and the link", () => {
  for (const [mode, as] of [["ASSISTED", "assisted"], ["AUTONOMOUS", "live"]]) {
    const p = { ...defaultPicks(X), mode }, href = forkHref(X, p);
    assert.equal(forkAgentConfig(X, p).config.mode, mode);
    assert.match(href, new RegExp("as=" + as));
    assert.equal(parseForkLink(href.split("?")[1]).picks.mode, mode);
    assert.equal(picksOf(forkAgentConfig(X, p).config).mode, mode);
  }
  assert.equal(parseForkLink("tab=agent&fork=" + X + "&as=AUTONOMOUS").picks.mode, "PAPER");
});
