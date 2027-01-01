// slow_trend_btc / _eth / _sol (docs/research/slow-trend.md, 2027-01-01): the daily 28 / 60 / 120 day majority on raw closes, a 5× ATR
// stop, no target, out when the vote turns or after 7 days. Synthetic tapes only. The agent's side is tested on the deployed worker:
// nexus-agent-exec/trendExit.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { EXPLORER_GENS } from "./explorerReads.mjs";
import { AXES, GRADED_EXIT_AXES, OVERLAP_PAIRS, buildRandomPools, eventsWithR, gradeEventExit, gradeEventR, priceByHour, runScorecard } from "./axisbt.mjs";
import { registeredReadLive, registeredReadRefusal } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { fingerprintTapes3, fingerprintTapes5 } from "./readFingerprint.mjs";
import { SEED_CLOSES, SEED_FROM_DAY } from "../../app/lib/slowTrendCloses.mjs";
import { TREND_LOOKBACKS, TREND_READS, TREND_START_MS, barsOf, closeOf, dayOf, slowTrendEvents, voteOn, votedOtherwise, walkTrend, withVotes } from "../../app/lib/slowTrend.mjs";
import { R_CONTRACT, R_CONTRACT_RUNNER, R_CONTRACT_SNAP, R_CONTRACT_TREND, R_CONTRACT_WIDE, fullWinR, leastWinR } from "../../app/lib/rContract.mjs";
import { GRADED_EXIT_TREND, gradedExitLevels, gradedExitRefusal } from "../../app/lib/gradedExit.mjs";
import { h4Atr14FracAt } from "../../app/lib/atr.mjs";
import { breakEvenPctOf, contractOfRead, contractWords, ownExitLine } from "../../app/lib/readExit.mjs";
import { forkPlanAt } from "../../app/lib/forkExit.mjs";
import { defaultPicks, exitLine, fixedExits, forkAgentConfig, forkHref, parseForkLink } from "../../app/lib/forkConfig.mjs";
import { coinsOfRead } from "../../app/lib/readCoins.mjs";
import { REGISTERED_READS, isLive } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { FAMILIES, NEVER_AGREES, familyOf } from "../../app/lib/engineFamilies.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, housePaperConfig } from "../../app/lib/housePaper.mjs";
import { agreementAt, engineOpenTrades } from "../../app/lib/yardstickBots.mjs";
import { consensusOf, tally } from "../../app/lib/marketStory.mjs";
import { paperParity } from "../../app/lib/paperParity.mjs";
import { formatAgentBlueprint } from "../../app/lib/agentBlueprint.mjs";
import { shortName } from "../../app/lib/strategyNames.mjs";

const DOC = "docs/research/slow-trend.md", H = 3600_000, D = 24 * H, READS = Object.keys(TREND_READS);
const sha = (s) => createHash("sha256").update(s).digest("hex"), key = (e) => `${e.t}|${e.side}`, hour = (ms) => Math.round(ms / H);
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const PAGE = readFileSync(new URL(`../../${DOC}`, import.meta.url), "utf8");
const TAPE = Object.fromEntries(fingerprintTapes5().map((t) => [t.id, t.cs]));

test("registered: paper only, running, not live, one coin each, flat until the day it counts from", () => {
  for (const [axis, coin] of Object.entries(TREND_READS)) {
    assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === axis) }, { axis, side: "BOTH", registeredAt: "2027-01-04T00:00:00Z", doc: DOC,
      holdout: false, gradedExit: true, paperWallet: null, status: "running", live: false });
    assert.equal(Date.parse(REGISTERED_READS.find((r) => r.axis === axis).registeredAt), TREND_START_MS);
    assert.equal(isLive(axis), false); assert.equal(AXES.find((a) => a.name === axis)?.gen, EXPLORER_GENS[axis]); assert.ok(GRADED_EXIT_AXES.includes(axis));
    assert.equal(HOUSE_PAPER_IDS[axis], "0x" + sha(`nexus/house-paper/v1/${axis}`).slice(0, 40)); assert.equal(HOUSE_PAPER_WIDE_IDS[axis], undefined);
    assert.equal(familyOf(axis), "momentum"); assert.equal(shortName(axis), `Slow trend ${coin}`); assert.deepEqual([...coinsOfRead(axis)], [coin]);
    const mine = housePaperConfig(axis), house = housePaperConfig("quiet_reclaim");
    assert.deepEqual(mine, { ...house, read: axis, symbols: [`PERP_${coin}_USDC`], exitContract: GRADED_EXIT_TREND });
    assert.equal(registeredReadRefusal(mine), null); assert.equal(gradedExitRefusal(mine, true), null);
    for (const liveLift of [false, true]) assert.match(gradedExitRefusal(mine, false, { liveLift }), /on paper only for now/);
  }
  assert.deepEqual([...NEVER_AGREES], READS);
});

// ── The vote ──────────────────────────────────────────────────────────────────────────────────────────────────────────
test("the vote: three raw closes, 28 / 60 / 120 days back, two of three decide; a missing close is no vote", () => {
  assert.deepEqual([...TREND_LOOKBACKS], [28, 60, 120]);
  const last = SEED_FROM_DAY + 138; // 2026-12-31, the last frozen day
  for (const coin of ["BTC", "ETH", "SOL"]) {
    assert.equal(SEED_CLOSES[coin].length, 139); assert.ok(SEED_CLOSES[coin].every((c) => c > 0)); assert.equal(closeOf(coin, null, last), SEED_CLOSES[coin].at(-1));
    const s = SEED_CLOSES[coin], up = [28, 60, 120].filter((n) => s[138] > s[138 - n]).length;
    assert.equal(voteOn(coin, null, last + 1), up >= 2 ? "LONG" : "SHORT", coin);
    assert.equal(voteOn(coin, null, last + 2), null, "2027-01-01's close isn't recorded in an empty history");
  }
  // from 2027 on the close is our own 23:00 UTC candle, and nothing but it
  const day = last + 1, bars = (c, h = 23) => barsOf([{ t: (day * 24 + h) * H, o: 1, h: 1, l: 1, c }]);
  const s = SEED_CLOSES.ETH, at = [28, 60, 120].map((n) => s[day - n - SEED_FROM_DAY]), [lo, mid, hi] = [...at].sort((a, b) => a - b);
  assert.equal(voteOn("ETH", bars((mid + hi) / 2), day + 1), "LONG", "above two of three"); assert.equal(voteOn("ETH", bars((lo + mid) / 2), day + 1), "SHORT", "above one of three");
  assert.equal(voteOn("ETH", bars(hi * 2, 22), day + 1), null, "22:00 isn't the close"); assert.equal(voteOn("XRP", bars(hi * 2), day + 1), null, "no other coin");
  assert.equal(voteOn("ETH", bars(hi * 2), SEED_FROM_DAY + 120), null, "not 120 days back yet"); assert.ok(voteOn("ETH", null, SEED_FROM_DAY + 121));
  assert.equal(dayOf(TREND_START_MS), last + 4);
});

// ── The trades ────────────────────────────────────────────────────────────────────────────────────────────────────────
// A referee that shares none of slowTrend.mjs's walking: day by day, from the page.
function referee(coin) {
  const cs = TAPE[coin], bars = new Map(cs.candleHist.map((c) => [c.t / H, c])), open = new Map(cs.oiHist.map((r) => [hour(r.t), r.price])), lastH = Math.max(...bars.keys());
  const close = (d) => (d - SEED_FROM_DAY < 139 ? SEED_CLOSES[coin][d - SEED_FROM_DAY] : bars.get(d * 24 + 23)?.c);
  const vote = (d) => { const ups = [28, 60, 120].filter((n) => close(d - 1) > close(d - 1 - n)).length; return ups >= 2 ? "LONG" : "SHORT"; };
  const out = []; let pos = null, wait = null;
  for (let h = TREND_START_MS / H; h <= lastH; h++) {
    const b = bars.get(h);
    if (h % 24 === 0) {
      const v = vote(h / 24);
      const shut = (reason) => { out.push({ ...pos, reason, r: (pos.side === "LONG" ? 1 : -1) * (b.o / pos.entry - 1) * 100 / pos.sl }); pos = null; };
      if (pos && v !== pos.side) shut("TURN"); else if (pos && h - pos.h === 168) shut("TIMEOUT");
      if (wait && v !== wait) wait = null;
      const sl = 5 * h4Atr14FracAt(bars, h - 1) * 100;
      if (!pos && !wait && sl <= 20) pos = { h, side: v, entry: open.get(h), sl };
    }
    if (pos) {
      const at = pos.entry * (1 + (pos.side === "LONG" ? -1 : 1) * pos.sl / 100), hit = pos.side === "LONG" ? b.l <= at : b.h >= at;
      if (hit) { const px = pos.side === "LONG" ? Math.min(at, b.o) : Math.max(at, b.o); out.push({ ...pos, reason: "SL", r: (pos.side === "LONG" ? 1 : -1) * (px / pos.entry - 1) * 100 / pos.sl }); wait = pos.side; pos = null; }
    }
  }
  return { closed: out, open: pos };
}

test("300 days on three coins: every trade, its way out and its R are what the page says, worked out a second way", () => {
  const seen = {};
  for (const [axis, coin] of Object.entries(TREND_READS)) {
    const cs = TAPE[coin], pmap = priceByHour(cs.oiHist), ev = EXPLORER_GENS[axis](cs, pmap), want = referee(coin), c = withVotes(R_CONTRACT_TREND, coin, barsOf(cs.candleHist));
    assert.equal(ev[0].t, TREND_START_MS, "the first trade opens on the start day"); assert.ok(ev.every((e) => e.t % D === 0));
    assert.deepEqual(ev.slice(0, want.closed.length).map(key), want.closed.map((t) => `${t.h * H}|${t.side}`), axis);
    const got = eventsWithR([cs], EXPLORER_GENS[axis], null, R_CONTRACT_TREND);
    want.closed.forEach((t, i) => {
      const w = walkTrend(barsOf(cs.candleHist), t.h, t.side, t.entry, c);
      assert.equal(w.reason, t.reason); near(w.r, t.r, 1e-3); near(got[i].r, t.r, 1e-3); near(w.slPercent, t.sl, 1e-4 * t.sl);
      seen[t.reason] = (seen[t.reason] || 0) + 1;
    });
    if (want.open) assert.equal(got[want.closed.length].r, null, "still open = no result yet, never a 0");
    for (const other of ["BTC", "ETH", "SOL", "XRP", "", undefined].filter((x) => x !== coin)) assert.deepEqual(EXPLORER_GENS[axis]({ ...cs, coin: other }, pmap), [], `${axis} on ${other}`);
  }
  assert.ok(seen.SL >= 8 && seen.TURN >= 4 && seen.TIMEOUT >= 40, JSON.stringify(seen));
});

const C = (over = {}) => ({ ...R_CONTRACT_TREND, voteOf: () => "LONG", ...over });
// Flat ±1% hours from hour 0 (a 4h ATR of 2%: 1R = 10%), then the given ones from hour 240 (a day's first) on.
const E = 240, flat = (px = 100) => ({ o: px, h: px * 1.01, l: px * 0.99, c: px });
const tape = (after = []) => new Map([...Array.from({ length: E }, () => flat()), ...after].map((b, h) => [h, { t: h * H, ...b }]));
const flip = (bars) => new Map([...bars].map(([h, b]) => [h, { t: b.t, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }]));
const week = (px) => Array.from({ length: 168 }, () => flat(px));
test("case by case: a wick is a stop, a gap closes at its open, a turn and the clock pay what they are worth, never 0", () => {
  const sl = gradedExitLevels(h4Atr14FracAt(tape(), E - 1), R_CONTRACT_TREND).slPercent, turned = C({ voteOf: (d) => (d >= 12 ? "SHORT" : "LONG") });
  near(sl, 10, 0.11);
  const CASES = [
    ["a wick in the entry hour itself", [{ o: 100, h: 101, l: 89, c: 100 }, flat()], C(), "SL", -1, 0],
    ["a wick at 03:00 that came straight back", [flat(), flat(), flat(), { o: 100, h: 101, l: 89, c: 100 }, flat()], C(), "SL", -1, 3],
    ["an hour that opens past the stop", [flat(), { o: 80, h: 82, l: 79, c: 81 }], C(), "SL", -20 / sl, 1],
    ["7 days up 20%", [...week(120), flat(125)], C(), "TIMEOUT", 25 / sl, 168],
    ["7 days down 5%", [...week(95), flat(95)], C(), "TIMEOUT", -5 / sl, 168],
    ["the vote turns on the second midnight", [...Array.from({ length: 48 }, () => flat(104)), flat(103)], turned, "TURN", 3 / sl, 48],
    ["the day it turns on is the day the clock ends", [...week(120), flat(120)], C({ voteOf: (d) => (d >= 17 ? "SHORT" : "LONG") }), "TURN", 20 / sl, 168],
  ];
  for (const [name, after, contract, reason, r, held] of CASES) {
    const w = walkTrend(tape(after), E, "LONG", 100, contract);
    assert.equal(w.reason, reason, name); near(w.r, r, 1e-6); assert.equal(w.h - E, held, name);
    const s = walkTrend(flip(tape(after)), E, "SHORT", 100, { ...contract, voteOf: (d) => (contract.voteOf(d) === "LONG" ? "SHORT" : "LONG") });
    assert.equal(s.reason, reason, `${name}, short`); near(s.r, r, 0.02);
    assert.equal(gradeEventR(tape(after), E, "LONG", 100, contract), w.r);
    const t = gradeEventExit(tape(after), E, "LONG", 100, { exitContract: GRADED_EXIT_TREND, maxHoldHours: 168, voteOf: contract.voteOf });
    near(t.pnlPct, w.r * sl, 1e-6); assert.deepEqual([t.reason, t.holdH], [reason, held], name);
  }
  assert.equal(walkTrend(tape([flat()]), E, "LONG", 100, C()).r, null, "open"); assert.equal(walkTrend(tape([flat()]), E, "LONG", 100, C({ voteOf: () => null })), null, "no vote, no trade");
  const wild = new Map([...tape([flat()])].map(([h, b]) => [h, { ...b, h: 103, l: 97 }])); assert.equal(walkTrend(wild, E, "LONG", 100, C()), null, "a stop past 20% = no trade");
});

test("the stop is measured on candles already closed: the entry hour can't move it", () => {
  const bars = (x) => tape([x, flat()]), sl = (x) => walkTrend(bars(x), E, "LONG", 100, C()).slPercent;
  assert.equal(sl(flat()), sl({ o: 100, h: 140, l: 91, c: 130 }));
});

test("after a stop the same side waits for the vote to change; the other side never waits", () => {
  const up = Array.from({ length: 30 * 24 }, (_, i) => (i === 3 ? { o: 100, h: 101, l: 89, c: 100 } : flat())), d0 = E / 24;
  const go = (voteOf) => slowTrendEvents("X", tape(up), () => 100, { startMs: E * H, voteOf }).map((e) => [e.t / D - d0, e.side]);
  assert.deepEqual(go(() => "LONG"), [[0, "LONG"]], "stopped on day 0, the vote never changes: out for good");
  assert.deepEqual(go((d) => (d - d0 >= 5 && d - d0 < 8 ? "SHORT" : "LONG")).slice(0, 3), [[0, "LONG"], [5, "SHORT"], [8, "LONG"]], "in again only once it has been the other side");
});

test("live = graded, no lookahead: on what was recorded by then, the strategy fires exactly the graded trades", async () => {
  for (const [axis, coin] of Object.entries(TREND_READS)) {
    const cs = TAPE[coin], T0 = cs.candleHist[0].t, all = EXPLORER_GENS[axis](cs, priceByHour(cs.oiHist)), live = [];
    for (let d = 3; d < 150; d++) {
      const i = d * 24, part = (n) => ({ ...cs, candleHist: cs.candleHist.slice(0, n), oiHist: cs.oiHist.slice(0, n) });
      // 00:05: yesterday's last candle is in, today's first isn't
      const v = registeredReadLive(axis, [part(i)], T0 + i * H + 5 * 60_000);
      if (v[coin].side) live.push(`${v[coin].t}|${v[coin].side}`);
      // and nothing more once the day has started, past its first hour
      if (d % 10 === 0) assert.equal(registeredReadLive(axis, [part(i + 7)], T0 + (i + 7) * H + 5 * 60_000)[coin].side, null);
      // no candle for 23:00 = no vote = no trade
      if (d % 10 === 0) assert.equal(registeredReadLive(axis, [{ ...part(i), candleHist: cs.candleHist.slice(0, i - 1) }], T0 + i * H + 5 * 60_000)[coin].side, null);
      assert.deepEqual(EXPLORER_GENS[axis](part(i), priceByHour(cs.oiHist.slice(0, i))).filter((e) => e.t < T0 + i * H).map(key), all.filter((e) => e.t < T0 + i * H).map(key), "trades already made never change");
    }
    assert.deepEqual(live, all.filter((e) => e.t < T0 + 150 * D).map(key), axis);
    const store = { [`oi:hist:PERP_${coin}_USDC`]: cs.oiHist, [`candle:hist:PERP_${coin}_USDC`]: cs.candleHist };
    assert.deepEqual((await parityEvents({ get: async (k) => (store[k] ? JSON.stringify(store[k]) : null) }, housePaperConfig(axis), axis)).map(key), all.map(key));
  }
});

test("the scoreboard: every trade since the start counts, at its real result, beside random entries on the same exit", () => {
  const cs = TAPE.ETH, sc = runScorecard([cs], { axes: ["slow_trend_eth"], horizons: [4], minSamples: 5, registered: [{ axis: "slow_trend_eth", fromMs: TREND_START_MS }] }), row = sc.axes.find((a) => a.name === "slow_trend_eth");
  assert.equal(row.contract.key, GRADED_EXIT_TREND); assert.equal(row.contract.rMultiple, null);
  const rs = eventsWithR([cs], EXPLORER_GENS.slow_trend_eth, null, R_CONTRACT_TREND).map((e) => e.r).filter((r) => r != null);
  assert.equal(row.oos.r.samples, rs.length); near(row.oos.r.meanR, rs.reduce((a, b) => a + b, 0) / rs.length, 0.01);
  assert.ok(new Set(rs.map((r) => r.toFixed(3))).size > 8, "not a list of −1, 0 and +1.5");
  const pool = buildRandomPools([cs], R_CONTRACT_TREND).get("ETH"), c = withVotes(R_CONTRACT_TREND, "ETH", barsOf(cs.candleHist)), pm = priceByHour(cs.oiHist);
  for (const i of [100, 900, 2000]) assert.equal(pool.LONG.rs[i], gradeEventR(barsOf(cs.candleHist), pool.LONG.hs[i], "LONG", pm.get(pool.LONG.hs[i]), c));
  assert.ok(row.exitGraded.samples > 0);
});

test("today's board, before it has a single trade: a row with nothing in it, and nothing breaks", () => {
  const sets = fingerprintTapes3().basketSets, row = runScorecard(sets, { axes: READS, horizons: [4], minSamples: 20, registered: READS.map((axis) => ({ axis, fromMs: TREND_START_MS })) }).axes;
  for (const a of row) { assert.equal(a.r?.samples ?? 0, 0, a.name); assert.equal(a.oos?.r?.samples ?? 0, 0); assert.equal(a.exitGraded?.samples ?? 0, 0); }
});

// ── Nothing else moves (borst 2027-01-01: "changes zero existing /proof strategy records or rankings") ────────────────
test("ISOLATION: with Slow Trend on the board or off it, every other strategy's row, order and trades are byte for byte the same", () => {
  // set 3's 11 coins for the older strategies; BTC, ETH and SOL then run on into 2027, where Slow Trend really trades
  const sets = fingerprintTapes3().basketSets.map((cs) => (TAPE[cs.coin] ? { ...cs, candleHist: [...cs.candleHist, ...TAPE[cs.coin].candleHist.slice(0, 1500)], oiHist: [...cs.oiHist, ...TAPE[cs.coin].oiHist.slice(0, 1500)] } : cs));
  const registered = REGISTERED_READS.map((r) => ({ axis: r.axis, fromMs: Date.parse(r.registeredAt) })), names = AXES.map((a) => a.name), others = names.filter((n) => !READS.includes(n));
  const go = (axes) => { const pools = new Map(); const sc = runScorecard(sets, { axes, horizons: [4, 12, 24], minSamples: 20, registered: registered.filter((r) => axes.includes(r.axis)), overlapPairs: OVERLAP_PAIRS, onPools: (p) => pools.set("house", p) }); return { sc, pools }; };
  const on = go(names), off = go(others);
  assert.ok(READS.every((r) => on.sc.axes.find((a) => a.name === r).oos.r.samples > 0), "Slow Trend does trade on this board");
  const rest = on.sc.axes.filter((a) => !READS.includes(a.name));
  assert.equal(rest.length, others.length);
  assert.deepEqual(rest.map((a) => a.name), off.sc.axes.map((a) => a.name), "the order");
  assert.equal(JSON.stringify(rest), JSON.stringify(off.sc.axes), "every number on every row");
  assert.equal(JSON.stringify(on.sc.overlap), JSON.stringify(off.sc.overlap));
  assert.equal(JSON.stringify([...on.pools.get("house")]), JSON.stringify([...off.pools.get("house")]), "the random entries they are compared with");
});

test("ISOLATION: the scoring of every other exit is the exact code path it was: a closed clock is still 0 there", () => {
  const drift = tape([...week(103), ...week(103)]);
  for (const c of [R_CONTRACT, R_CONTRACT_WIDE, R_CONTRACT_SNAP, R_CONTRACT_RUNNER]) {
    assert.equal(withVotes(c, "BTC", drift), c, "the very same object: no votes, nothing added"); assert.equal("turn" in c, false);
    for (const side of ["LONG", "SHORT"]) assert.ok([0, -1, 1, c.rMultiple, fullWinR(c)].includes(gradeEventR(drift, E, side, 103, c)), `${c.atrMult} ${side}`);
  }
  assert.equal(gradeEventR(drift, E, "LONG", 103, R_CONTRACT_WIDE), 0, "168 hours, neither level: 0, as before"); assert.notEqual(gradeEventR(drift, E, "LONG", 102, C()), 0);
});

test("ISOLATION: the family-agreement strategy and /proof's agreement never see it", () => {
  const at = TREND_START_MS + 2 * D, t = (axis, side, min = 5) => ({ axis, family: familyOf(axis), coin: "ETH", side, openedAt: at - min * 60_000 });
  const pairs = OVERLAP_PAIRS, open = (side) => ({ paper: true, symbol: "PERP_ETH_USDC", direction: side, opened_at: at - 5 * 60_000 });
  // with it counted, a lone bounce trade would have become an agreement
  const lone = [t("level_reclaim", "LONG")];
  assert.ok(agreementAt([...lone, t("slow_trend_eth", "LONG")], pairs, at), "the rule itself would join them"); assert.equal(agreementAt(lone, pairs, at), null);
  const held = { [HOUSE_PAPER_IDS.range_z_fade]: open("LONG"), [HOUSE_PAPER_IDS.slow_trend_eth]: open("LONG") }, { [HOUSE_PAPER_IDS.slow_trend_eth]: _gone, ...without } = held;
  const counted = engineOpenTrades(held, REGISTERED_READS);
  assert.deepEqual(counted.map((o) => o.axis), ["range_z_fade"]); assert.deepEqual(counted, engineOpenTrades(without, REGISTERED_READS), "held or not, the list is the same");
  assert.deepEqual(consensusOf([...lone, t("slow_trend_eth", "LONG")], pairs), []);
  const two = [...lone, t("bb_rsi_momentum", "LONG")]; assert.deepEqual(consensusOf([...two, t("slow_trend_eth", "SHORT")], pairs), consensusOf(two, pairs));
  assert.ok(FAMILIES.find((f) => f.key === "momentum").reads.includes("slow_trend_eth"), "its own record still counts in its family's row");
});

// ── Words and screens ─────────────────────────────────────────────────────────────────────────────────────────────────
test("no target anywhere: no payoff, no break-even rate, never a NaN or a 0%", () => {
  assert.deepEqual({ ...R_CONTRACT_TREND }, { atrMult: 5, rMultiple: null, maxHoldH: 168, turn: true }); assert.ok(Object.isFrozen(R_CONTRACT_TREND));
  assert.deepEqual([fullWinR(R_CONTRACT_TREND), leastWinR(R_CONTRACT_TREND), breakEvenPctOf(R_CONTRACT_TREND)], [null, null, null]);
  assert.deepEqual(gradedExitLevels(0.02, R_CONTRACT_TREND), { slPercent: 10, tpPercent: null }); assert.equal(forkPlanAt(housePaperConfig("slow_trend_btc"), { slPercent: 10, tpPercent: null }), null);
  for (const r of READS) assert.equal(contractOfRead(r), R_CONTRACT_TREND);
  assert.equal(contractWords(R_CONTRACT_TREND), "stop 5× the 4h ATR, no target, out when the daily trend turns, time stop 168h");
  assert.match(ownExitLine("slow_trend_btc"), /no one win rate breaks even\.$/);
  assert.equal(tally([{ usd: 5 }], R_CONTRACT_TREND).needPct, 50); assert.ok(formatAgentBlueprint(housePaperConfig("slow_trend_sol")).lines[1].includes("no target, out when the daily trend turns"));
});

test("make it yours: coins and size only, its own exit kept, on Paper", () => {
  for (const r of READS) {
    assert.equal(fixedExits(r), true); const p = { ...defaultPicks(r), margin: 75 }; assert.equal(p.exit, null);
    const { config, changed } = forkAgentConfig(r, p); assert.equal(changed, true); assert.equal(config.exitContract, GRADED_EXIT_TREND); assert.equal(config.forkExit, undefined); assert.equal(config.fork.of, r);
    assert.deepEqual(parseForkLink(forkHref(r, p).split("?")[1]), { read: r, picks: p }); assert.match(exitLine(r, p), /No target: it closes when the daily trend turns/);
  }
  assert.equal(fixedExits("quiet_runner_btc"), false); assert.equal(fixedExits("basis_fade"), true);
});

test("parity: the agent's own stop explains the trade it then sits out; anything else is still drift", () => {
  const at = TREND_START_MS, cfg = housePaperConfig("slow_trend_eth"), ev = (d) => ({ coin: "ETH", side: "LONG", t: at + d * D });
  const trade = (reason) => ({ symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, exit_price: 90, reason, opened_at: new Date(at + 6 * 60_000).toISOString(), closed_at: new Date(at + 30 * H).toISOString(), pnl: -1, sl_percent: 10 });
  const run = (reason) => paperParity({ trades: [trade(reason)], events: [ev(0), ev(7)], config: cfg, since: at - D, until: at + 9 * D });
  const say = (r) => JSON.stringify(r);
  assert.match(say(run("SL")), /AFTER_STOP/); assert.doesNotMatch(say(run("TIMEOUT")), /AFTER_STOP/);
});

test("votedOtherwise: only a readable day on another side frees it", () => {
  const day = SEED_FROM_DAY + 125, now = voteOn("BTC", null, day), other = now === "LONG" ? "SHORT" : "LONG";
  assert.equal(votedOtherwise("BTC", null, other, day - 1, day), true); assert.equal(votedOtherwise("BTC", null, now, day, day), false); assert.equal(votedOtherwise("BTC", null, now, day + 30, day + 31), null);
});

test("the page is fixed above Results, says the bad parts, and states what the code runs", () => {
  const at = PAGE.indexOf("\n## Results"); assert.ok(at > 0);
  assert.equal(sha(PAGE.slice(0, at)), "55f527c572b5c8611b211752c195d26c3297b114859243e28ff934860299cf71", `${DOC} changed above Results`);
  for (const s of ["**28**", "**60**", "**120**", "5× the 4h ATR-14", "wider than 20%", "168 hours", "2027-01-04T00:00:00Z", "once fell 128R", "made +0.01R: nothing", "BTC alone is not clear of zero"]) assert.ok(PAGE.includes(s), s);
  for (const r of READS) assert.ok(PAGE.includes(`\`${r}\`: ${READ_FINGERPRINTS[r].events} events, sha256 \`${READ_FINGERPRINTS[r].sha256}\``), r);
});
