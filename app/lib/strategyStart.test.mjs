import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FILTERS_OFF, START_FIELDS, onto, planStart, strategyByName } from "./strategyStart.mjs";
import { STRATEGIES } from "./agentSentence.mjs";
import { defaultPicks, forkAgentConfig, forkCoins, forkHref, parseForkLink } from "./forkConfig.mjs";
import { draftRefusal } from "./agentDraft.mjs";
import { placesNoOrders } from "./dryRun.mjs";

const RUNNING = STRATEGIES.filter((s) => !s.stopped);
const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a strategy answers to its name, its slug and the ways people type them, and to nothing else's", () => {
  for (const s of STRATEGIES) for (const said of [s.name, s.id, s.name.toUpperCase(), s.id.replaceAll("_", "-"), `  ${s.name.toLowerCase()} `]) {
    const r = strategyByName(said);
    if (s.stopped) assert.equal(r.body.error, "strategy_stopped", said); else assert.deepEqual(r, { ok: true, id: s.id }, said);
  }
  const ids = (q) => strategyByName(q).body.options.map((o) => o.strategy);
  assert.ok(ids("reclaim").includes("quiet_reclaim") && ids("reclaim").length >= 3); assert.deepEqual(ids("quiet reclaim on SOL"), ["quiet_reclaim"]);
  assert.equal(ids("nothing like it").length, RUNNING.length); assert.ok(!ids("momentum").includes("xs_regime_momo"), "a stopped one is never offered");
});
test("2,000 made-up asks: what starts is a config the sheet can make and the server takes, on Paper or Dry run", () => {
  let seed = 7, ok = 0; const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), pick = (xs) => xs[Math.floor(r() * xs.length)];
  const coins = ["BTC", "eth", "$SOL", "PERP_DOGE_USDC", "WLD", "ZEC", "ONDO", "FAKE", ""];
  for (let i = 0; i < 2000; i++) {
    const s = pick(RUNNING), body = { strategy: pick([s.id, s.name]) };
    if (r() < 0.7) body.mode = pick(["paper", "PAPER", "dry run", "dry_run", "Dry-Run", null, "live", "ASSISTED"]);
    if (r() < 0.5) body.margin = pick([10, 50, 1000, "75", 9, 5000, "x"]);
    if (r() < 0.5) body.leverage = pick([1, 5, 10, "3", 11, 2.5]);
    if (r() < 0.5) body.coins = r() < 0.5 ? Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(coins)) : pick(["BTC", "BTC, ETH", "btc eth sol"]);
    const p = planStart(body), at = JSON.stringify(body);
    if (!p.ok) { assert.ok(p.status >= 400 && p.body.hint, at); continue; }
    ok++;
    assert.ok(placesNoOrders(p.config.mode), at); assert.equal(draftRefusal(p.config), null, at); assert.notEqual(p.config.invertSignal, true, at);
    const link = parseForkLink(forkHref(s.id, p.picks).split("?")[1]); // the same picks through the sheet's own link
    assert.deepEqual(forkAgentConfig(link.read, link.picks), { config: p.config, changed: p.changed }, at);
    assert.ok(p.about.coins.every((c) => [...forkCoins(s.id).own, ...forkCoins(s.id).more].includes(c)), at);
  }
  assert.ok(ok > 500, String(ok));
});
test("said nothing but the name: the original, exactly, with no fork on it", () => {
  for (const s of RUNNING) { const p = planStart({ strategy: s.id }); assert.deepEqual(p.config, forkAgentConfig(s.id, defaultPicks(s.id)).config); assert.equal(p.config.fork, undefined); assert.equal(p.changed, false); }
  assert.deepEqual(START_FIELDS, ["strategy", "mode", "margin", "leverage", "coins"]);
});
test("laid over saved settings as the Agent tab does it: the same filters off, the same three exceptions", () => {
  const block = src("utils/agentPrefill.ts").split("EXPERIMENTAL_FILTERS_OFF: Partial<AgentConfig> = {")[1].split("\n};")[0].replace(/\/\/.*$/gm, "");
  assert.deepEqual({ ...FILTERS_OFF }, Function(`return {${block}}`)());
  const view = src("pages/lab/AgentView.tsx").split("const onto = (prev: AgentConfig) => {")[1].split("};\n              setConfig(onto);")[0]
    .replace(" as AgentConfig", "");
  const theirs = Function("prev", "p", "EXPERIMENTAL_FILTERS_OFF", view);
  const saved = [null, {}, { riskPerTradeUsd: 5, maxDailyLossR: 2, invertSignal: true }, { maxDailyLossR: 2, autocopy: { enabled: true, leaders: ["0x1"] }, maxConsecutiveLosses: 3, callbackUrl: "https://x" }, { fork: { of: "a", at: 1 }, forkExit: {}, basisConfirm: "CVD", takeProfits: [{ pct: 1, sizePct: 100 }], dcaEnabled: true }];
  for (const prev of saved) for (const body of [{ strategy: "quiet_reclaim" }, { strategy: "quiet_reclaim", coins: "BTC", mode: "dry run" }, { strategy: "basis_cvd", margin: 100 }, { strategy: "oi_flush_snap" }]) {
    const { config } = planStart(body);
    assert.deepEqual(onto(prev, config), theirs(prev || {}, { config, replaceFilters: true, start: true }, FILTERS_OFF), JSON.stringify([prev, body]));
  }
});
