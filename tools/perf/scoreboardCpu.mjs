// Scoreboard CPU on the public series (borst 2026-12-05: "run the Scoreboard CPU measurement right before Batch 7
// registers so we know our headroom against the 30 s Worker limit"). Mirrors lab-api buildAxisScorecard's CPU work
// (index.js: main card, holdout line, the stress + trend studies' shared events and judges) on a directory of public
// series, and prints CPU ms per pass. Read-only; no network. cvd / liq / spotcvd aren't public, so stand-ins of the same length are made from the candles
// (their events mean nothing; their COST is the point: empty ones hid the liquidation reads, over half of the live
// build, until 2026-12-22). sm stays empty. Live has run 3–3.6× local (2026-11-30, measured without the stand-ins).
//
// Usage: node tools/perf/scoreboardCpu.mjs <dir> [runs=3]
//   <dir> holds oi_<COIN>.json ({points}), c_<COIN>.json ({candles}), b_<COIN>.json ({points}), okxoi_<COIN>.json ({rows}) from
//   /agent/oi-history/PERP_<COIN>_USDC, /agent/candle-history/PERP_<COIN>_USDC, /agent/basis-history/<COIN> and /intel/okx-oi/<COIN>.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { runScorecard, runHoldoutScorecard, withoutHoldoutFlow, OVERLAP_PAIRS } from "../../workers/nexus-lab-api/axisbt.mjs";
import { BASKET_COINS } from "../../workers/nexus-lab-api/relativeReversal.mjs";
import { HOLDOUT_AXES, isHoldoutCoin, HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { REGISTERED_READS, registeredMs } from "../../app/lib/readPipeline.mjs";
import { REGIME_WINDOW, regimeFromMs } from "../../app/lib/regimeWindow.mjs";
import { runStressStudy } from "../../workers/nexus-lab-api/stressStudy.mjs";
import { runTrendStudy, studyEventsFor } from "../../workers/nexus-lab-api/trendStudy.mjs";
import { STRESS_STUDY } from "../../workers/nexus-lab-api/stressHours.mjs";
import { TREND_GATE_STUDY } from "../../workers/nexus-lab-api/trendGate.mjs";
import { RECORDED_COINS } from "../../app/lib/recordedUniverse.mjs";
import { wideStopPart1 } from "../../workers/nexus-lab-api/wideStopPart1.mjs";

const MAIN = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "SUI", "WLD"];
const dir = process.argv[2];
const runs = Number(process.argv[3] || 3);
if (!dir) { console.error("usage: node tools/perf/scoreboardCpu.mjs <dir> [runs]"); process.exit(2); }
const read = (f, k) => { const p = join(dir, f); if (!existsSync(p)) return []; try { return JSON.parse(readFileSync(p, "utf8"))?.[k] || []; } catch { return []; } };
const flow = (candles, up, down) => candles.map((c, i) => { const buy = c.v * (c.c >= c.o ? up : down), sell = c.v - buy; return { t: c.t, buy, sell, cvd: buy - sell, longMag: sell * (i % 17 ? 1 : 9), shortMag: buy * (i % 23 ? 1 : 9) }; });
const load = (coins) => coins.map((coin) => ({ coin, oiHist: read(`oi_${coin}.json`, "points"), candleHist: read(`c_${coin}.json`, "candles"),
  basisHist: read(`b_${coin}.json`, "points"), okxOiHist: read(`okxoi_${coin}.json`, "rows"), smHist: [] }))
  .map((s) => ({ ...s, cvdHist: flow(s.candleHist, 0.6, 0.4), liqHist: flow(s.candleHist, 0.7, 0.3), spotCvdHist: flow(s.candleHist, 0.45, 0.55) }))
  .filter((s) => s.oiHist.length >= 2 || s.candleHist.length >= 2);

export function buildOnce(main, hold) {
  const t = {};
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
  let t0 = cpu();
  const registered = REGISTERED_READS.map((r) => ({ axis: r.axis, fromMs: registeredMs(r) }));
  const tests = [{ axis: REGIME_WINDOW.axis, key: "regimeWindow", fromMs: regimeFromMs() }];
  const sc = runScorecard(main, { horizons: [4, 12, 24], minSamples: 20, registered, oosExclude: isHoldoutCoin, tests, overlapPairs: OVERLAP_PAIRS });
  t.mainCard = cpu() - t0; t0 = cpu();
  const holdoutRegs = registered.filter((x) => REGISTERED_READS.find((r) => r.axis === x.axis)?.holdout);
  runHoldoutScorecard(hold, { horizons: [4, 12, 24], minSamples: 20, axes: [...HOLDOUT_AXES, ...holdoutRegs.map((x) => x.axis)], registered: holdoutRegs, tests, ctxSets: main.filter((c) => BASKET_COINS.includes(c.coin)) }); // as index.js (2026-12-18)
  t.holdout = cpu() - t0; t0 = cpu();
  const studyMain = main.filter((c) => !isHoldoutCoin(c.coin));
  const ev = studyEventsFor([...new Set([...STRESS_STUDY.reads, ...TREND_GATE_STUDY.reads])], { mainSets: studyMain, holdoutSets: hold, ctxSets: main.filter((c) => c.coin === "BTC") });
  t.studyEvents = cpu() - t0; t0 = cpu();
  runStressStudy({ panelSets: main.filter((c) => RECORDED_COINS.includes(c.coin)), mainSets: studyMain, holdoutSets: hold, events: ev });
  runTrendStudy({ btcCandles: main.find((c) => c.coin === "BTC")?.candleHist, events: ev, registeredAt: Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.registeredAt])) });
  t.studies = cpu() - t0; t0 = cpu();
  // The wide stop's Part 1 (index.js, after the studies). `WIDE_FROM_MS` moves its start back to time a later board.
  wideStopPart1({ mainSets: studyMain, ...(process.env.WIDE_FROM_MS ? { fromMs: Number(process.env.WIDE_FROM_MS) } : {}) });
  t.wideStop = cpu() - t0;
  t.total = t.mainCard + t.holdout + t.studyEvents + t.studies + t.wideStop;
  return { t, events: (sc.axes || []).reduce((a, x) => a + (x?.r?.samples || 0), 0) };
}

const out = [];
for (let i = 0; i < runs; i++) {
  // fresh objects each run: the build caches are per build, so every run is a cold build
  const main = withoutHoldoutFlow(load(MAIN), isHoldoutCoin);
  const hold = load([...HOLDOUT_COINS]);
  out.push(buildOnce(main, hold));
}
const r = (x) => Math.round(x);
for (const [i, o] of out.entries()) console.log(`run ${i + 1}: total ${r(o.t.total)} ms CPU · main ${r(o.t.mainCard)} · holdout ${r(o.t.holdout)} · study events ${r(o.t.studyEvents)} · studies ${r(o.t.studies)} · wide stop ${r(o.t.wideStop)} · ${o.events} graded samples`);
const med = out.map((o) => o.t.total).sort((a, b) => a - b)[Math.floor(out.length / 2)];
console.log(JSON.stringify({ medianMs: r(med), liveEstimateMs: [r(med * 3), r(med * 3.6)], limitMs: 15 * 60_000, visitorRebuildLimitMs: 30000, visitorHeadroomAtWorst: `${(30000 / (med * 3.6)).toFixed(1)}×`, reads: REGISTERED_READS.length }));
