// Which entries an agent may open (agentEntryRules.mjs) and the live ranges behind them. The deployed worker's side of the same
// rules is in workers/nexus-agent-exec/liveExecution.test.mjs, section 1f.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketApproved, marketRefusal, directOrderRefusal, directOrderState, directOrderEnd, directOrderLine, orderEndedBefore } from "./agentEntryRules.mjs";
import { CAP_LIMITS, capsRefusal, paperOnlyRefusal, paperOnlyStoreRefusal, liveArmingRefusal, liveConfirmRefusal } from "./liveArming.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const ETH = "PERP_ETH_USDC", cfg = { mode: "AUTONOMOUS", symbols: [ETH, "PERP_BTC_USDC"], leverage: 5, capitalPerTrade: 100, slPercent: 2, maxHoldHours: 24, maxDailyLossUsdc: 20, maxTradesPerDay: 4 };
const OPEN = { killPending: false, halt: { on: false } };

test("markets: on the list only; an empty list trades nothing, except a paper agent on its builder's own signals", () => {
  assert.equal(marketRefusal(cfg, ETH), null);
  assert.match(marketRefusal(cfg, "PERP_SOL_USDC"), /^SOL isn’t in this agent’s markets\. It can trade ETH, BTC\./);
  for (const c of [{}, null, { symbols: [] }, { symbols: "PERP_ETH_USDC", mode: "PAPER" }, { symbols: [], mode: "AUTONOMOUS", signalMode: "EXTERNAL" }]) assert.equal(marketApproved(c, ETH), false);
  assert.equal(marketApproved({ symbols: [], mode: "PAPER", signalMode: "EXTERNAL" }, ETH), true);
});

test("a direct order stays inside the agent's own margin and leverage, and the fixed ranges", () => {
  const ask = (directive, slPercent = 2, config = cfg, atFill = false) => directOrderRefusal({ directive: { symbol: ETH, ...directive }, config, slPercent, atFill });
  assert.equal(ask({}), null); assert.equal(ask({ leverage: 5, capitalPerTrade: 100 }), null); assert.equal(ask({ leverage: 0, capitalPerTrade: 0 }), null, "0 = the agent's own");
  assert.match(ask({ leverage: 6 }), /asks for 6× leverage and the agent’s own limit is 5×/); assert.match(ask({ capitalPerTrade: 101 }), /\$101 margin/);
  for (const bad of [{ leverage: 50 }, { leverage: "abc" }, { leverage: -3 }, { capitalPerTrade: 1e9 }, { leverage: NaN }]) { assert.ok(ask(bad), JSON.stringify(bad)); assert.ok(ask(bad, 2, null), "no agent saved yet: the fixed ranges still hold"); }
  assert.equal(ask({ leverage: 20 }, 2, null), null);
  assert.ok(ask({}, 5.2)); assert.equal(ask({}, 5.2, cfg, true), null, "a little room at the fill"); assert.ok(ask({}, 5.6, cfg, true)); assert.ok(ask({}, 0.1)); assert.ok(ask({}, NaN));
});

test("where a direct order stands, and what is said when it ends", () => {
  assert.equal(directOrderState({ status: "ARMED", validUntil: 10 }, 5), "waiting"); assert.equal(directOrderState({ status: "ARMED", validUntil: 10 }, 11), "expired");
  assert.equal(directOrderState({ status: "CANCELLED" }, 5), "cancelled"); for (const d of [null, { status: "DONE" }, { status: "LIVE" }]) assert.equal(directOrderState(d, 5), null);
  const end = directOrderEnd({ symbol: ETH, direction: "SHORT" }, "expired", 7);
  assert.equal(end.line, "Your short ETH order expired without filling. The agent stopped and opens nothing else until you turn it on again.");
  assert.match(directOrderEnd({ symbol: ETH, direction: "LONG", resumeSignals: true }, "cancelled", 7).line, /carries on with its strategy/);
  assert.equal(directOrderLine({ active: false, direct_order: end }), end.line); assert.equal(directOrderLine({ active: true, direct_order: end }), null); assert.equal(directOrderLine({ active: false }), null);
  assert.equal(orderEndedBefore({ status: "CANCELLED", cancelledAt: 5, validUntil: 99 }, 6), true); assert.equal(orderEndedBefore({ status: "ARMED", validUntil: 5 }, 4), false); assert.equal(orderEndedBefore({ status: "ARMED", validUntil: 5 }, undefined), false);
});

test("the live ranges are the ones the Agent tab offers", () => {
  const src = read("../pages/lab/AgentView.tsx");
  for (const key of ["leverage", "slPercent", "maxHoldHours"]) {
    const row = src.split("\n").find((l) => l.includes(`key: "${key}"`) && /min:/.test(l));
    assert.ok(row, `${key} has an input`);
    assert.equal(Number(row.match(/min: ([\d.]+)/)[1]), CAP_LIMITS[key].min, key); assert.equal(Number(row.match(/max: ([\d.]+)/)[1]), CAP_LIMITS[key].max, key);
  }
  assert.equal(capsRefusal(cfg), null);
  assert.equal(capsRefusal({ ...cfg, slPercent: undefined, exitContract: "R_CONTRACT", maxHoldHours: 168 }), null, "the house exit sets its own stop");
});

test("A paper-only strategy: refused on every live path, free on Paper and in Dry run; a live agent may always step down to Assisted", () => {
  assert.equal(paperOnlyRefusal({ ...cfg, signalMode: "BASIS_FADE" }), null);
  const live = { ...cfg, signalMode: "OI_DIV_4H" };
  assert.match(paperOnlyRefusal(live), /^This strategy runs on Paper and Dry run only\. Live isn’t enabled/); for (const mode of ["PAPER", "dry_run"]) assert.equal(paperOnlyRefusal({ ...live, mode }), null, mode); assert.equal(paperOnlyRefusal(cfg), null);
  assert.equal(liveArmingRefusal(live, OPEN).code, "paper_only_strategy"); assert.equal(liveConfirmRefusal(null, live, {}, OPEN).error, "paper_only_strategy");
  assert.ok(paperOnlyStoreRefusal(null, { ...live, mode: "ASSISTED" })); assert.ok(paperOnlyStoreRefusal({ ...live, mode: "PAPER" }, { ...live, mode: "ASSISTED" }));
  assert.equal(paperOnlyStoreRefusal(live, { ...live, mode: "ASSISTED" }), null);
  // Stepping down is a LIVE agent's way out: from a dry run, Assisted would be a step up to a mode that holds a key.
  assert.ok(paperOnlyStoreRefusal({ ...live, mode: "dry_run" }, { ...live, mode: "ASSISTED" }));
});

// lab-api's index.js can't be imported without the worker runtime: its order of checks is read from the source.
test("lab-api asks before it stores: webhook, direct order, the four config routes, TWAP", () => {
  const api = read("../../workers/nexus-lab-api/index.js");
  const cut = (a, len = 14000) => { const i = api.indexOf(a); assert.ok(i > 0, a); return api.slice(i, i + len); };
  const before = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); assert.ok(i > 0, `missing ${a}`); assert.ok(j > i, `${a} before ${b}`); };
  before(cut('parts[1] === "hook"'), "marketRefusal(cfg, parsed.symbol)", "agent:webhook_signal:");
  const dir = cut('if (request.method === "POST" && parts[2] === "directive")');
  before(dir, "directOrderRefusal({ directive: d, config: savedCfg", "AGENT_KV.put("); before(dir, "capsRefusal(orderCfg)", "AGENT_KV.put(");
  assert.equal(api.split("paperOnlyStoreRefusal(await storedConfig(), config)").length - 1, 3); assert.equal(api.split("paperOnlyStoreRefusal(config, { ...config, mode })").length - 1, 1);
  before(cut('parts[2] === "start"'), "if (!TWAP_OPEN)", "TWAP_KV.put(");
  assert.equal(api.split("state.active = true;").length, api.split("state.activated_at = Date.now();").length, "every way on is stamped");
});
