import test from "node:test";
import assert from "node:assert/strict";
import { forkFor, settledFork } from "./routes-fork.mjs";
import { forkAgentConfig, defaultPicks, styleExit } from "../../app/lib/forkConfig.mjs";
import { settleFork } from "../../app/lib/forkExit.mjs";
import { tradeUsd } from "../../app/lib/marketStory.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { wholeTrades, wholeTradeUsd, compareLine } from "../../app/lib/forkRecord.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";

const H = 3_600_000, NOW = Date.UTC(2026, 11, 30, 12), AT = NOW - 48 * H, READ = "range_z_fade", ETH = "PERP_ETH_USDC";
const ME = "0x00000000000000000000000000000000000000aa", HOUSE = HOUSE_PAPER_IDS[READ];
const iso = (t) => new Date(t).toISOString();
const FORK = settleFork(forkAgentConfig(READ, { ...defaultPicks(READ), exit: styleExit(READ, "scale") }).config, null, AT);
const stamp = { fork_of: READ, fork_at: AT };
const row = (h, exit, over = {}) => ({ symbol: ETH, direction: "LONG", entry_price: 2000, exit_price: exit, qty: 1, reason: exit > 2000 ? "TP" : "SL", sl_percent: 2, opened_at: iso(AT + h * H), closed_at: iso(AT + (h + 1) * H), ...over });
const kvOf = (o, fail = () => false) => { const m = new Map(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)])), puts = []; return { m, puts, get: async (k) => { if (fail(k)) throw new Error("kv down"); return m.get(k) ?? null; }, put: async (k) => void puts.push(k), list: async () => ({ keys: [], list_complete: true }) }; };
const oi = Array.from({ length: 90 }, (_, i) => ({ t: AT - 20 * H + i * H, funding: 0, fp: 8, price: 2000, oi: 1 }));
function envOf({ mine = [], theirs = [], config = FORK, state = {}, fail } = {}) {
  return {
    NEXUS_AGENT: kvOf({ [`agent:config:${ME}`]: config, [`agent:state:${ME}`]: { started_at: AT - 100 * H, paper_trades: mine, paper_agg: { trades: mine.length }, ...state },
      [`agent:state:${HOUSE}`]: { started_at: AT - 100 * H, paper_trades: theirs, paper_agg: { trades: theirs.length } }, [`oi:hist:${ETH}`]: oi }, fail),
    LAB_STORE: kvOf({}, fail), PAPER_TAKER_FEE_BPS: "2.5",
  };
}

test("a scaled-out trade is one trade: its parts count by size, after fees", () => {
  const parts = [row(1, 2040, { reason: "TP_PARTIAL", sl_percent: undefined }), row(1, 2001, { reason: "BE", closed_at: iso(AT + 5 * H) })];
  const [t, ...none] = wholeTrades(parts); assert.equal(none.length, 0);
  const how = { feeBps: 2.5, fmap: fundingByHour(oi, ETH) };
  const want = (tradeUsd({ ...parts[0], sl_percent: 2 }, how) + tradeUsd(parts[1], how)) / 2;
  assert.ok(Math.abs(wholeTradeUsd(t, how) - want) < 1e-9);
  assert.ok(want > 46 && want < 52, `half of a 1R win and half of nothing, less fees: ${want}`);
  assert.deepEqual(wholeTrades([parts[0]]), [], "the rest is still open: not a closed trade yet");
});

test("the fork's own trades beside the original's over the same time; nothing older, nothing of another version", async () => {
  const mine = [row(9, 2080, stamp), row(5, 1960, stamp), row(3, 2080, { fork_of: READ, fork_at: AT - 9 }), row(2, 2080)];
  const theirs = [row(9, 2060), row(5, 1960), row(4, 1960), row(-5, 2060)];
  const env = envOf({ mine, theirs, state: { current_position: { symbol: ETH, ...stamp } } });
  const { status, body: b } = await forkFor(ME, env);
  assert.equal(status, 200); assert.equal(b.name, "Range fade"); assert.equal(b.since, AT); assert.equal(b.open, 1);
  assert.deepEqual([b.mine.trades, b.mine.wonText, b.original.trades, b.original.wonText], [2, "1 of 2", 3, "1 of 3"]);
  assert.equal(b.mine.net, "+$95"); assert.equal(b.mine.avg, "+0.47R"); assert.equal(b.mine.netTone, "pos"); assert.equal(b.original.netTone, "neg");
  assert.match(b.changes[0], /^Exits: Stop at 1\.2×/); assert.match(b.line, /Too few trades/); assert.match(b.basis, /after fees and funding/);
  assert.deepEqual([...env.NEXUS_AGENT.puts, ...env.LAB_STORE.puts], [], "reads only");
  assert.doesNotMatch(compareLine({ trades: 40 }, { trades: 40 }), /better|worse|wins|beat/i);
});

test("a trade changed by hand while open still counts, and is said; half taken off by a tap is part of its trade", async () => {
  const last = { ...row(9, 2080, stamp), by_hand: true }, half = { ...row(9, 2080, stamp), reason: "HALF", sl_percent: undefined };
  const { body } = await forkFor(ME, envOf({ mine: [last, half, row(5, 1952, stamp)] }));
  assert.equal(body.mine.trades, 2); assert.equal(body.mine.byHand, "1 changed by hand while open"); assert.equal(body.original.byHand, undefined);
});

test("a paper reset after the fork moves both sides' start", async () => {
  const env = envOf({ mine: [row(9, 2080, stamp), row(1, 2080, stamp)], theirs: [row(9, 2060), row(1, 2060)], state: { paper_reset_at: AT + 4 * H } });
  const { body } = await forkFor(ME, env); assert.deepEqual([body.mine.trades, body.original.trades], [1, 1]);
});

test("nothing yet is a dash; a trade whose funding can't be read is left out and said; an unread record is never 'no trades'", async () => {
  const none = (await forkFor(ME, envOf())).body; assert.deepEqual([none.mine.trades, none.mine.net, none.mine.avg, none.mine.wonText], [0, "—", "—", "—"]);
  const dark = (await forkFor(ME, envOf({ mine: [row(9, 2080, stamp)], fail: (k) => k.startsWith("oi:hist") || k.startsWith("histarc") }))).body;
  assert.equal(dark.mine.trades, 0); assert.match(dark.mine.leftOut, /1 left out/);
  for (const bad of ["agent:config", `agent:state:${ME}`, `agent:state:${HOUSE}`, "pipeline:paperwallets"]) {
    const r = await forkFor(ME, envOf({ fail: (k) => k.startsWith(bad) })); assert.equal(r.status, 503, bad); assert.equal(r.body.error, "fork_unread");
  }
});

test("not a fork, a live one, or one with no start yet = 404", async () => {
  for (const config of [{ signalMode: "FUNDING_ONLY", mode: "PAPER" }, { ...FORK, mode: "AUTONOMOUS" }, { ...FORK, fork: { of: READ, at: 0 } }, { ...FORK, read: "level_reclaim" }]) {
    assert.equal((await forkFor(ME, envOf({ config }))).status, 404);
  }
});

test("storing: only a fork reads the saved config, and an unread one stops the save instead of restarting the record", async () => {
  const reads = [], kv = { get: async (k) => { reads.push(k); return JSON.stringify(FORK); } }, plain = { signalMode: "FUNDING_ONLY" };
  assert.equal(await settledFork(kv, ME, plain, NOW), plain); assert.deepEqual(reads, []);
  assert.equal((await settledFork(kv, ME, { ...FORK, leverage: 5, fork: { of: READ, at: 1 } }, NOW)).fork.at, AT);
  assert.equal((await settledFork({ get: async () => null }, ME, FORK, NOW)).fork.at, NOW);
  await assert.rejects(settledFork({ get: async () => { throw new Error("down"); } }, ME, FORK, NOW));
});
