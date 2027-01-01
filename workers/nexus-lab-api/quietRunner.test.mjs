// quiet_runner_btc / _eth / _sol (docs/research/quiet-runner.md, 2027-01-01): quiet_reclaim's own signals, one coin each, on the
// runner exit (half off at 2R, the stop to break-even, the rest at 5R), paper and Dry run only. Synthetic tapes only.
// The agent's side is tested on the deployed worker: nexus-agent-exec/runnerExit.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { levelReclaimTightEvents, quietReclaimEvents, EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, GRADED_EXIT_AXES, OVERLAP_PAIRS, atrPctH4At, buildRandomPools, eventsWithR, gradeEventExit, gradeEventR, priceByHour, runScorecard } from "./axisbt.mjs";
import { registeredReadLive, registeredReadRefusal } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { fingerprintTapes3, readFingerprint } from "./readFingerprint.mjs";
import { costOf } from "./paperBooks.mjs";
import { R_CONTRACT, R_CONTRACT_RUNNER, fullWinR, leastWinR } from "../../app/lib/rContract.mjs";
import { GRADED_EXIT_RUNNER, gradedExitLevels, gradedExitRefusal } from "../../app/lib/gradedExit.mjs";
import { breakEvenPctOf, contractOfRead, contractWords, exitKeyOfRead, ownExitLine } from "../../app/lib/readExit.mjs";
import { forkPlanAt } from "../../app/lib/forkExit.mjs";
import { defaultPicks, forkAgentConfig, styleExit } from "../../app/lib/forkConfig.mjs";
import { coinWords, ownCoinsLine } from "../../app/lib/readCoins.mjs";
import { REGISTERED_READS, isLive } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { AXIS_BLURB } from "../../app/lib/signalCard.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, housePaperConfig } from "../../app/lib/housePaper.mjs";
import { readRows } from "../../app/lib/readTable.mjs";
import { formatAgentBlueprint } from "../../app/lib/agentBlueprint.mjs";
import { shortName } from "../../app/lib/strategyNames.mjs";

const DOC = "docs/research/quiet-runner.md", H = 3600_000, RUNNERS = { quiet_runner_btc: "BTC", quiet_runner_eth: "ETH", quiet_runner_sol: "SOL" };
const sha = (s) => createHash("sha256").update(s).digest("hex"), key = (e) => `${e.t}|${e.side}`;
const PAGE = readFileSync(new URL(`../../${DOC}`, import.meta.url), "utf8");
const TAPES = Object.fromEntries(fingerprintTapes3().basketSets.map((cs) => [cs.coin, cs]));

test("registered: paper only, running, not live, one coin each, one bet with quiet_reclaim and its parents", () => {
  for (const [axis, coin] of Object.entries(RUNNERS)) {
    assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === axis) }, { axis, side: "BOTH", registeredAt: "2027-01-03T00:00:00Z", doc: DOC,
      holdout: false, gradedExit: true, paperWallet: null, status: "running", live: false });
    assert.equal(isLive(axis), false); assert.equal(AXES.find((a) => a.name === axis)?.gen, EXPLORER_GENS[axis]); assert.ok(GRADED_EXIT_AXES.includes(axis));
    assert.equal(HOUSE_PAPER_IDS[axis], "0x" + sha(`nexus/house-paper/v1/${axis}`).slice(0, 40)); assert.equal(HOUSE_PAPER_WIDE_IDS[axis], undefined);
    assert.equal(familyOf(axis), "bounce"); assert.equal(shortName(axis), `Quiet runner ${coin}`);
    assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(axis)).map((p) => p.find((x) => x !== axis)).sort(), ["level_reclaim", "level_reclaim_tight", "quiet_reclaim"]);
  }
});

test("quiet_reclaim didn't move: its config, exit and fingerprint are what they were", () => {
  assert.equal(contractOfRead("quiet_reclaim"), R_CONTRACT); assert.equal(housePaperConfig("quiet_reclaim").exitContract, "R_CONTRACT");
  assert.deepEqual(readFingerprint("quiet_reclaim"), { events: 25, sha256: "29fdc802c9496a27b8c3f912a5bcdad538f295e7ff8f1c81103a4525867dcb00" });
});

test("the paper config is quiet_reclaim's with one coin and the runner exit; real money is refused", () => {
  const parent = housePaperConfig("quiet_reclaim");
  for (const [axis, coin] of Object.entries(RUNNERS)) {
    const mine = housePaperConfig(axis);
    assert.deepEqual(mine, { ...parent, read: axis, symbols: [`PERP_${coin}_USDC`], exitContract: GRADED_EXIT_RUNNER });
    assert.equal(registeredReadRefusal(mine), null); assert.equal(gradedExitRefusal(mine, true), null);
    for (const liveLift of [false, true]) assert.match(gradedExitRefusal(mine, false, { liveLift }), /on paper only for now/);
    for (const extra of [{ takeProfits: [{ pct: 1, sizePct: 100 }] }, { breakevenTriggerPct: 1 }, { trailingStopPct: 1 }, { dcaEnabled: true }, { maxHoldHours: 24 }]) assert.ok(gradedExitRefusal({ ...mine, ...extra }, true), JSON.stringify(extra));
  }
});

test("the signals are quiet_reclaim's own on its coin, and none on any other", () => {
  for (const [axis, coin] of Object.entries(RUNNERS)) {
    const mine = EXPLORER_GENS[axis](TAPES[coin]);
    assert.ok(mine.length >= 10); assert.deepEqual(mine, quietReclaimEvents(TAPES[coin])); assert.deepEqual(mine, levelReclaimTightEvents(TAPES[coin]));
    for (const other of ["BTC", "ETH", "SOL", "XRP", "", undefined].filter((c) => c !== coin)) assert.deepEqual(EXPLORER_GENS[axis]({ ...TAPES[coin], coin: other }), [], `${axis} on ${other}`);
  }
});

test("live = graded, hour by hour, no lookahead, and parity reads the same events", async () => {
  for (const [axis, coin] of Object.entries(RUNNERS)) {
    const cs = TAPES[coin], T0 = cs.candleHist[0].t, live = [], all = EXPLORER_GENS[axis](cs), from = 2200, to = 2999;
    for (let i = from; i < to; i++) {
      const v = registeredReadLive(axis, [{ ...cs, candleHist: cs.candleHist.slice(0, i + 1), oiHist: cs.oiHist.slice(0, i + 1) }], T0 + i * H + 10 * 60000);
      if (v[coin].side) live.push(`${v[coin].t}|${v[coin].side}`);
    }
    const graded = all.filter((e) => e.t >= T0 + from * H && e.t < T0 + to * H).map(key);
    assert.ok(graded.length >= 1, axis); assert.deepEqual(live, graded, axis);
    const store = { [`oi:hist:PERP_${coin}_USDC`]: cs.oiHist, [`candle:hist:PERP_${coin}_USDC`]: cs.candleHist };
    assert.deepEqual((await parityEvents({ get: async (k) => (store[k] ? JSON.stringify(store[k]) : null) }, housePaperConfig(axis), axis)).map(key), all.map(key));
  }
});

// ── The exit ────────────────────────────────────────────────────────────────────────────────────────────────────────
test("the contract: the house stop and clock, half at 2R, the rest at 5R, in one place", () => {
  assert.deepEqual({ ...R_CONTRACT_RUNNER }, { atrMult: 1.2, rMultiple: 5, maxHoldH: 168, halfAtR: 2, beAtR: 2 }); assert.ok(Object.isFrozen(R_CONTRACT_RUNNER));
  assert.deepEqual([fullWinR(R_CONTRACT_RUNNER), leastWinR(R_CONTRACT_RUNNER), fullWinR(R_CONTRACT), leastWinR(R_CONTRACT)], [3.5, 1, 1.5, 1.5]);
  const plan = forkPlanAt(housePaperConfig("quiet_runner_btc"), gradedExitLevels(0.01, R_CONTRACT_RUNNER));
  assert.deepEqual(plan.takeProfits, [{ pct: 2.4, sizePct: 50 }, { pct: 6, sizePct: 50 }]); assert.equal(plan.exit_plan.breakevenTriggerPct, 2.4); assert.equal(plan.exit_plan.maxHoldHours, 168);
  assert.equal(forkPlanAt(housePaperConfig("quiet_reclaim"), gradedExitLevels(0.01)), null, "one stop, one target: no plan");
});

// Flat hourly bars of ±1% (a 4h ATR of 2%, so 1R = 2.4%), then `path` from the event hour on: [low, high] in R from 100.
const ENTRY = 100, E = 200, ONE_R = 2.4;
function tapeOf(path) {
  const bars = new Map(); for (let h = 0; h <= E; h++) bars.set(h, { t: h * H, o: 100, h: 101, l: 99, c: 100 });
  path.forEach(([lo, hi, c = (lo + hi) / 2], i) => bars.set(E + 1 + i, { t: (E + 1 + i) * H, o: 100 + c * ONE_R, h: 100 + hi * ONE_R, l: 100 + lo * ONE_R, c: 100 + c * ONE_R }));
  return bars;
}
const flip = (bars) => new Map([...bars].map(([h, b]) => [h, { t: b.t, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }]));
const CASES = [
  ["stopped first", [[-0.5, 1], [-1.1, 0.2]], -1],
  ["stop and first target in one bar = the stop", [[-1.1, 2.1]], -1],
  ["half, then back to the entry", [[0.5, 2.1], [0.5, 3], [-0.1, 1]], 1],
  ["half, then the rest at 5R", [[0.5, 2.1], [1, 3], [3, 5.1]], 3.5],
  ["both targets in one bar", [[0.5, 5.2]], 3.5],
  ["the bar that takes half dips to the entry: break-even counts from the next one", [[-0.1, 2.1], [1, 5.1]], 3.5],
  ["break-even and 5R in one bar = break-even", [[0.5, 2.1], [-0.1, 5.5]], 1],
  ["neither level in 168 hours", Array.from({ length: 170 }, () => [-0.5, 1.9]), 0],
  ["half, then out of time", [[0.5, 2.1], ...Array.from({ length: 170 }, () => [0.5, 4.9])], 1],
];
test("the R it is scored with, case by case, long and short; the house contract's scoring didn't move", () => {
  for (const [name, path, want] of CASES) for (const side of ["LONG", "SHORT"]) {
    const bars = side === "LONG" ? tapeOf(path) : flip(tapeOf(path));
    assert.ok(Math.abs(atrPctH4At(bars, E) * 120 - ONE_R) < 0.01);
    assert.equal(gradeEventR(bars, E, side, ENTRY, R_CONTRACT_RUNNER), want, `${name}, ${side}`);
  }
  assert.equal(gradeEventR(tapeOf([[0, 1.6]]), E, "LONG", ENTRY), 1.5);
});

test("as the agent trades it: the same ladder through the engine's own exit code, and half stops paying funding when it closes", () => {
  const go = (path) => gradeEventExit(tapeOf(path), E, "LONG", ENTRY, { exitContract: GRADED_EXIT_RUNNER, maxHoldHours: 168 });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);
  const full = go([[0.5, 1], [0.5, 2.1], [1, 3], [3, 5.1]]); near(full.pnlPct, 3.5 * ONE_R); assert.deepEqual([full.reason, full.partH, full.holdH], ["TP", 2, 4]);
  const even = go([[0.5, 2.1, 1.5], [0.5, 3], [-0.1, 1]]); near(even.pnlPct, 1 * ONE_R + 0.025); assert.equal(even.reason, "BE");
  const lost = go([[-1.1, 0.2]]); near(lost.pnlPct, -ONE_R); assert.equal("partH" in lost, false);
});

test("a half winner whose rest is still open is pending, never a final +1R", () => {
  const t0 = Date.UTC(2026, 6, 1), cs = (path) => { const b = tapeOf(path), T = t0 / H - E; return { coin: "BTC", candleHist: [...b].map(([h, c]) => ({ ...c, t: (T + h) * H })), oiHist: [...b].map(([h, c]) => ({ t: (T + h) * H, price: h === E ? ENTRY : c.o, oi: 1, funding: 0 })) }; };
  const r = (path) => eventsWithR([cs(path)], () => [{ t: t0, side: "LONG" }], null, R_CONTRACT_RUNNER)[0].r;
  assert.equal(r([[0.5, 2.1], [1, 3]]), null, "half off, rest open"); assert.equal(r([[0.5, 1]]), null, "nothing touched yet");
  assert.equal(r([[0.5, 2.1], [-0.1, 3]]), 1); assert.equal(r([[0.5, 2.1], [1, 5.1]]), 3.5); assert.equal(r([[-1.2, 1]]), -1);
  assert.equal(r([[0.5, 2.1], ...Array.from({ length: 170 }, () => [0.5, 4.9])]), 1, "out of time");
});

test("the scoreboard: its R, its random entries and its as-traded line all use its own exit", () => {
  const cs = TAPES.ETH, sc = runScorecard([cs], { axes: ["quiet_runner_eth", "quiet_reclaim"], horizons: [4], minSamples: 5 });
  const mine = sc.axes.find((a) => a.name === "quiet_runner_eth"), parent = sc.axes.find((a) => a.name === "quiet_reclaim");
  assert.equal(mine.contract.key, GRADED_EXIT_RUNNER); assert.equal(mine.contract.halfAtR, 2); assert.equal("contract" in parent, false);
  const rs = new Set(eventsWithR([cs], EXPLORER_GENS.quiet_runner_eth, null, R_CONTRACT_RUNNER).map((e) => e.r)); for (const r of rs) assert.ok([null, -1, 0, 1, 3.5].includes(r), String(r));
  const pool = buildRandomPools([cs], R_CONTRACT_RUNNER).get("ETH"), pm = priceByHour(cs.oiHist), cbh = new Map(cs.candleHist.map((c) => [c.t / H, c]));
  for (const i of [100, 900, 2000]) assert.equal(pool.LONG.rs[i], gradeEventR(cbh, pool.LONG.hs[i], "LONG", pm.get(pool.LONG.hs[i]), R_CONTRACT_RUNNER));
  assert.ok(mine.exitGraded.samples > 0 && mine.exitGraded.rMultiple === 5);
});

test("slippage: each close walks the book of its own minute; no book for one of them = the trade is left out", async () => {
  const at = Date.UTC(2027, 0, 5), iso = (m) => new Date(at + m * 60_000).toISOString(), book = (spread) => ({ BTC: { bids: [[100 - spread, 1e6]], asks: [[100 + spread, 1e6]] } });
  const row = { symbol: "PERP_BTC_USDC", direction: "LONG", entry_price: 100, exit_price: 107, qty: 2, sl_percent: 2, opened_at: iso(0), closed_at: iso(600),
    legs: [{ px: 104, qty: 1, at: iso(60) }, { px: 110, qty: 1, at: iso(600) }] };
  const stored = new Map();
  const { snapKey } = await import("./paperBooks.mjs").then((m) => ({ snapKey: m.snapKey ?? ((min) => `pbook:snap:${min}`) }));
  const { compactBook } = await import("../../app/lib/bookCost.mjs");
  const put = (m, s) => { const b = compactBook({ bids: book(s).BTC.bids, asks: book(s).BTC.asks }); if (b) stored.set(snapKey((at + m * 60_000) / 60_000), JSON.stringify({ BTC: b })); };
  put(0, 0.01); put(60, 0.02); put(600, 0.05);
  const kv = { get: async (k) => stored.get(k) ?? null };
  const c = await costOf(kv, new Map(), "k", row);
  assert.equal(c.none, undefined, JSON.stringify(c)); assert.ok(c.out > c.in && c.out < 5.1, `between the two closes' own: ${c.out}`);
  stored.delete(snapKey((at + 60 * 60_000) / 60_000));
  assert.equal((await costOf(kv, new Map(), "k", row)).none, "out");
});

// ── The page and the words ──────────────────────────────────────────────────────────────────────────────────────────
test("the page is fixed above Results, says the bad years, and states what the code runs", () => {
  const at = PAGE.indexOf("## Results"), flat = PAGE.replace(/\s+/g, " ");
  assert.equal(sha(PAGE.slice(0, at)), "3a96b2bdcfdd677d3825e56ac74002e627954c967b1b0d4e8fe0252d384e53b6", `${DOC} changed above Results`);
  for (const axis of Object.keys(RUNNERS)) { const fp = READ_FINGERPRINTS[axis]; assert.ok(PAGE.slice(at).includes(`\`${axis}\`: ${fp.events} events, sha256 \`${fp.sha256}\``), axis); }
  for (const words of ["**2017 to 2021: it didn't work.**", "did no better than entering at random times", "1.2× the 4h ATR-14", "**Half off at +2R.**", "**The rest closes at +5R**", "at 168 hours", "Paper and Dry run only."]) assert.ok(flat.includes(words), words);
});

test("on screen: the coin, the exit in plain words, no promise", () => {
  const rows = readRows({ board: { rows: Object.keys(RUNNERS).map((axis) => ({ axis, status: "running", live: false })) } }, null);
  for (const [axis, coin] of Object.entries(RUNNERS)) {
    assert.equal(coinWords(axis), coin); assert.equal(ownCoinsLine(axis), `Trades ${coin} only.`); assert.equal(exitKeyOfRead(axis), GRADED_EXIT_RUNNER);
    const row = rows.find((r) => r.axis === axis);
    assert.deepEqual([...row.notes].sort(), [ownCoinsLine(axis), ownExitLine(axis)].sort());
    assert.doesNotMatch([AXES.find((a) => a.name === axis).label, AXIS_BLURB[axis], ...row.notes].join(" "), /\bbot\b|flagship|proven|edge|guarantee|verdict|25R/i);
  }
  assert.equal(contractWords(R_CONTRACT_RUNNER), "stop 1.2× the 4h ATR, half off at 2R with the stop then at break-even, the rest at 5R, time stop 168h");
  assert.match(ownExitLine("quiet_runner_btc"), /A win pays 1R to 3\.5R, so the wins it needs depend on how far the second half runs\.$/);
  assert.equal(breakEvenPctOf(R_CONTRACT_RUNNER), 50);
  assert.equal(formatAgentBlueprint(housePaperConfig("quiet_runner_btc")).lines[1], "Exit: runner contract, stop 1.2× H4 ATR-14, half off at 2R and the stop to break-even, the rest at 5R, 168h hold. Paper & Dry run only.");
});

test("Make it yours opens on the same exit, and the other styles stay inside the sheet's limits", () => {
  const d = defaultPicks("quiet_runner_sol");
  assert.deepEqual(d.exit, { stopAtr: 1.2, targetR: 5, halfAtR: 2, beAtR: 2, trailR: 0 }); assert.deepEqual([d.coins, d.hold], [["SOL"], 168]);
  assert.deepEqual(forkAgentConfig("quiet_runner_sol", d), { config: housePaperConfig("quiet_runner_sol"), changed: false });
  for (const s of ["scale", "trail"]) assert.ok(forkAgentConfig("quiet_runner_sol", { ...d, exit: styleExit("quiet_runner_sol", s) })?.config.forkExit, s);
});
