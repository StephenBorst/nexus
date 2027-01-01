// quiet_reclaim (docs/research/quiet-reclaim.md, 2026-12-23): level_reclaim_tight's own events on BTC, ETH and SOL only, the
// house exit, paper only. Synthetic tapes only. Run: node --test workers/nexus-lab-api/quietReclaim.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { LEVEL, LEVEL_TIGHT, levelReclaimTightEvents, quietReclaimEvents } from "./explorerReads.mjs";
import { AXES, GRADED_EXIT_AXES, OVERLAP_PAIRS } from "./axisbt.mjs";
import { registeredReadLive, registeredReadRefusal } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { fingerprintTapes } from "./readFingerprint.mjs";
import { READ_COINS, coinsOfRead, coinWords, ownCoinsLine } from "../../app/lib/readCoins.mjs";
import { R_CONTRACT } from "../../app/lib/rContract.mjs";
import { exitKeyOfRead, contractOfRead } from "../../app/lib/readExit.mjs";
import { REGISTERED_READS, isLive } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { AXIS_BLURB } from "../../app/lib/signalCard.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, housePaperConfig } from "../../app/lib/housePaper.mjs";
import { readRows } from "../../app/lib/readTable.mjs";

const AXIS = "quiet_reclaim", DOC = "docs/research/quiet-reclaim.md", H = 3600_000;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const PAGE = readFileSync(new URL(`../../${DOC}`, import.meta.url), "utf8");
const tape = fingerprintTapes()[0].cs, T0 = tape.candleHist[0].t; // ETH, 3,000 seeded hours
const key = (e) => `${e.t}|${e.side}`;

test("registered: paper only, running, not live, its own three coins, one bet with its parents", () => {
  assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === AXIS) }, { axis: AXIS, side: "BOTH", registeredAt: "2026-12-25T00:00:00Z", doc: DOC,
    holdout: false, gradedExit: true, paperWallet: null, status: "running", live: false });
  assert.equal(isLive(AXIS), false);
  assert.equal(AXES.find((a) => a.name === AXIS)?.gen, quietReclaimEvents);
  assert.ok(GRADED_EXIT_AXES.includes(AXIS));
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40));
  assert.equal(HOUSE_PAPER_WIDE_IDS[AXIS], undefined, "the wide-stop study is closed to new strategies");
  assert.equal(familyOf(AXIS), "bounce");
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(AXIS)).map((p) => p.find((x) => x !== AXIS)).sort(), ["level_reclaim", "level_reclaim_tight", "quiet_runner_btc", "quiet_runner_eth", "quiet_runner_sol"]);
});

test("its paper config is level_reclaim_tight's, coins aside, open to Assisted and Live", () => {
  const mine = housePaperConfig(AXIS), parent = housePaperConfig("level_reclaim_tight");
  assert.deepEqual(mine, { ...parent, read: AXIS, symbols: ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"] });
  assert.equal(registeredReadRefusal(mine), null);
  for (const mode of ["ASSISTED", "AUTONOMOUS"]) assert.equal(registeredReadRefusal({ ...mine, mode }), null, mode);
  assert.equal(exitKeyOfRead(AXIS), "R_CONTRACT");
  assert.deepEqual([contractOfRead(AXIS).atrMult, contractOfRead(AXIS).rMultiple, contractOfRead(AXIS).maxHoldH], [1.2, 1.5, 168]);
  assert.equal(contractOfRead(AXIS), R_CONTRACT);
});

test("the events are the parent's own on BTC, ETH and SOL, and none on any other coin", () => {
  const parent = levelReclaimTightEvents(tape);
  assert.ok(parent.length >= 10, `${parent.length}`);
  for (const coin of ["BTC", "ETH", "SOL", "eth"]) assert.deepEqual(quietReclaimEvents({ ...tape, coin }), parent, coin);
  for (const coin of ["XRP", "ARB", "HYPE", "ZEC", "ETHFI", "", undefined]) assert.deepEqual(quietReclaimEvents({ ...tape, coin }), [], String(coin));
});

test("live = graded, hour by hour, and a coin outside the list never trades even when a config watches it", () => {
  const sets = [tape, { ...tape, coin: "XRP" }], live = [], from = 2000, to = 2999;
  for (let i = from; i < to; i++) {
    const now = T0 + i * H + 10 * 60000, v = registeredReadLive(AXIS, sets.map((cs) => ({ ...cs, candleHist: cs.candleHist.slice(0, i + 1), oiHist: cs.oiHist.slice(0, i + 1) })), now);
    if (v.ETH.side) live.push(`${v.ETH.t}|${v.ETH.side}`);
    assert.equal(v.XRP.side, null);
  }
  const graded = quietReclaimEvents(tape).filter((e) => e.t >= T0 + from * H && e.t < T0 + to * H).map(key);
  assert.ok(graded.length >= 3, `${graded.length}`);
  assert.deepEqual(live, graded);
});

test("parity reads the same events from the stored series", async () => {
  const store = { "oi:hist:PERP_ETH_USDC": tape.oiHist, "candle:hist:PERP_ETH_USDC": tape.candleHist };
  const kv = { get: async (k) => (store[k] ? JSON.stringify(store[k]) : null) };
  assert.deepEqual((await parityEvents(kv, housePaperConfig(AXIS), AXIS)).map(key), quietReclaimEvents(tape).map(key));
});

test("the page is fixed above Results and states what the code runs", () => {
  const at = PAGE.indexOf("## Results"), fp = READ_FINGERPRINTS[AXIS], flat = PAGE.replace(/\s+/g, " ");
  assert.equal(sha(PAGE.slice(0, at)), "f05e7843bada4ad19d295ee2608b53f8c89c60b04d2dcfe96fa9cb3cd41d1d70", `${DOC} changed above Results`);
  assert.ok(PAGE.slice(at).includes(fp.sha256) && PAGE.slice(at).includes(`${fp.events} events`));
  assert.deepEqual([LEVEL.sweepAtr, LEVEL.reclaimH, LEVEL_TIGHT.maxRank, LEVEL_TIGHT.lookbackH], [0.4, 6, 0.5, 720]);
  for (const words of ["BTC, ETH and SOL. Nothing else.", "at least 0.4×", "within 6 hours", "at or below its own 30-day median", "stop 1.2× the 4h ATR-14, target 1.5R, closed at 168 hours",
    "**At 100 closed trades**", "**At −25R since it started**"]) assert.ok(flat.includes(words), words);
});

test("on screen: the coins, Running, and nothing about the page's own checks", () => {
  assert.deepEqual(READ_COINS[AXIS], ["BTC", "ETH", "SOL"]);
  assert.deepEqual([coinsOfRead("level_reclaim_tight"), coinsOfRead("toString"), coinsOfRead(null)], [null, null, null]);
  assert.deepEqual([coinWords(AXIS), coinWords("level_reclaim")], ["BTC, ETH and SOL", "the 11 main-card coins"]);
  assert.equal(ownCoinsLine("level_reclaim_tight"), null);
  const [row, other] = readRows({ board: { rows: [{ axis: AXIS, status: "running", live: false }, { axis: "level_reclaim_tight", status: "running", live: false }] } }, null);
  assert.deepEqual([row.statusWord, row.live, row.notes], ["Running", false, ["Trades BTC, ETH and SOL only."]]);
  assert.deepEqual(other.notes, []);
  const said = [AXES.find((a) => a.name === AXIS).label, AXIS_BLURB[AXIS], ...row.notes].join(" ");
  assert.doesNotMatch(said, /\bbot\b|flagship|proven|edge|pass|fail|verdict|100 trades|25R/i);
});
