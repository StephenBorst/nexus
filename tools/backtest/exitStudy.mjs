// The exit study: six ideas for getting out of a trade, against the exit each strategy trades today, on the same entries.
// Rules + the bar: exitStudyRules.mjs and docs/research/exit-benchmarks-2026-12-27.md. Reads files exitStudyFetch.mjs saved; sends nothing.
//   node tools/backtest/exitStudy.mjs <dir> [--json out.json] [--checks]
// --checks = looked at only after the answer was in, to see whether it hangs on one assumption. No setting is picked from them.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AXES, buildReadEvents, atrPctH4At } from "../../workers/nexus-lab-api/axisbt.mjs";
import { BASKET_COINS } from "../../workers/nexus-lab-api/relativeReversal.mjs";
import { BASIS_GROUP_READS, BASIS_ROW_FINAL_MS } from "../../workers/nexus-lab-api/basisRelativeFade.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { contractOfRead } from "../../app/lib/readExit.mjs";
import { gradedExitLevels } from "../../app/lib/gradedExit.mjs";
import { heldFundingBps } from "../../app/lib/funding.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import * as R from "./exitStudyRules.mjs";

const MIN = 60_000, H = 60 * MIN;
/** Our agents open about two minutes after the signal's own time (the public paper runs: 01:00:42, 09:02:44 …). */
export const LAG_MIN = 2;
/** More unrecorded minutes than this inside a trade's 7 days = the trade is left out for every exit. */
export const MAX_HOLES = 30;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

export function loadDir(dir) {
  const rd = (n) => (existsSync(join(dir, `${n}.json`)) ? JSON.parse(readFileSync(join(dir, `${n}.json`), "utf8")) : []);
  const set = (c) => ({ coin: c, oiHist: rd(`oi_${c}`), candleHist: rd(`c_${c}`), basisHist: rd(`b_${c}`), cvdHist: rd(`cvd_${c}`), smHist: rd(`sm_${c}`), liqHist: rd(`liq_${c}`), spotCvdHist: rd(`spotcvd_${c}`), okxOiHist: rd(`okxoi_${c}`) });
  const minutes = new Map();
  for (const c of [...BASKET_COINS, ...HOLDOUT_COINS]) {
    const b = readFileSync(join(dir, `m1_${c}.bin`)), f = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), rows = f.length / 5;
    const t0 = f[0], n = Math.round((f[(rows - 1) * 5] - t0) / MIN) + 1, m = { t0, n, o: new Float64Array(n).fill(NaN), h: new Float64Array(n).fill(NaN), l: new Float64Array(n).fill(NaN), c: new Float64Array(n).fill(NaN) };
    for (let i = 0; i < rows; i++) { const at = Math.round((f[i * 5] - t0) / MIN); m.o[at] = f[i * 5 + 1]; m.h[at] = f[i * 5 + 2]; m.l[at] = f[i * 5 + 3]; m.c[at] = f[i * 5 + 4]; }
    minutes.set(c, m);
  }
  // Slippage a market order: the median of the sampled books at $5,000, half the spread + depth. A coin with no book (WLD, delisted Dec 23) = the dearest.
  const samples = rd("books"), slip = {};
  for (const c of minutes.keys()) slip[c] = median(samples.map((s) => s.bps[c]?.[1]).filter(Number.isFinite));
  const dearest = Math.max(...Object.values(slip).filter(Number.isFinite));
  for (const c of Object.keys(slip)) slip[c] ??= dearest;
  return { main: BASKET_COINS.map(set), other: HOLDOUT_COINS.map(set), minutes, slip, samples: samples.length };
}

/** Every strategy's trades, each walked on today's exit and on every setting. One open trade a strategy a coin, as today's exit leaves it free. */
export function trades(data, sets, ctx, { opt = {}, settings = R.allSettings(), fromMs = Date.parse(R.FROM), toMs = Date.parse(R.TESTS.at(-1)[1]) } = {}) {
  const out = [], left = { levels: 0, minutes: 0, funding: 0, busy: 0 };
  for (const reg of REGISTERED_READS) {
    if (reg.status !== "running") continue;
    const contract = contractOfRead(reg.axis), late = BASIS_GROUP_READS.includes(reg.axis) ? BASIS_ROW_FINAL_MS : 0;
    const events = buildReadEvents(sets, AXES.find((a) => a.name === reg.axis).gen, ctx).sort((a, b) => a.t - b.t);
    const free = new Map();
    for (const e of events) {
      const at = (late ? Math.floor(e.t / H) * H + late : Math.floor(e.t / MIN) * MIN) + LAG_MIN * MIN;
      if (at < fromMs || at >= toMs) continue;
      if (at < (free.get(e.coin) || 0)) { left.busy++; continue; }
      const h0 = hourBucket(e.t), lv = gradedExitLevels(atrPctH4At(e.cbh, h0), contract);
      if (!lv) { left.levels++; continue; }
      const m = data.minutes.get(e.coin), i = Math.round((at - m.t0) / MIN), n = contract.maxHoldH * 60;
      const cut = (a) => a.subarray(i, i + n), bars = { o: cut(m.o), h: cut(m.h), l: cut(m.l), c: cut(m.c) };
      let holes = 0; for (const c of bars.c) if (!Number.isFinite(c)) holes++;
      if (i < 0 || bars.c.length < n || !(bars.o[0] > 0) || holes > MAX_HOLES || !Number.isFinite(bars.c[n - 1])) { left.minutes++; continue; }
      const long = e.side === "LONG", other = events.find((x) => x.coin === e.coin && x.side !== e.side && x.t > e.t), flipMin = other ? Math.round((other.t - e.t) / MIN) : null;
      const paid = new Map(), fundingBps = (min) => { const hrs = Math.max(1, Math.round(min / 60)); if (!paid.has(hrs)) paid.set(hrs, heldFundingBps(e.fmap, h0, hrs, e.side)); return paid.get(hrs); };
      const run = (x) => {
        const w = R.walk(bars, long, R.planOf(x, contract, lv.slPercent), { flipMin, ...opt });
        const cost = { slip: data.slip[e.coin], fundingBps };
        if (!w) return null;
        const res = { ...R.netOf(w, lv.slPercent, cost), x2: R.netOf(w, lv.slPercent, { ...cost, stress: 2 }) };
        // a limit fill on OKX's bars: did Orderly's own hour (the fill's, from Orderly's own entry price) reach that level?
        const bar = x.rest === "limit" && w.reason === "TP" ? e.cbh.get(Math.floor((at + (w.min - 1) * MIN) / H)) : null, px = e.pmap.get(h0);
        if (bar && px > 0) { const level = px * (1 + (long ? 1 : -1) * w.parts[0].r * lv.slPercent / 100); res.onOrderly = long ? bar.h >= level : bar.l <= level; }
        return res;
      };
      if (fundingBps(n) == null) { left.funding++; continue; }
      const base = run({});
      free.set(e.coin, at + base.min * MIN);
      out.push({ axis: reg.axis, coin: e.coin, side: e.side, t: at, slPct: lv.slPercent, base, res: Object.fromEntries(settings.map((s) => [s.id, run(s.x)])) });
    }
  }
  return { rows: out.sort((a, b) => a.t - b.t), left };
}

/** Is the replay the real thing? Each real, closed paper trade walked from its own entry minute and stop: the same way out, and how far apart in R. */
export function againstPaper(data, papers) {
  const out = [];
  for (const p of papers) {
    const m = data.minutes.get(p.coin), at = Date.parse(p.openedAt), i = m ? Math.floor((at - m.t0) / MIN) + 1 : -1, contract = contractOfRead(p.axis), n = contract.maxHoldH * 60;
    if (i < 0 || !(p.slPct > 0) || !Number.isFinite(p.r) || !["TP", "SL", "TIMEOUT"].includes(p.reason) || i + n > m.n || !(m.o[i] > 0)) continue;
    const cut = (a) => a.subarray(i, i + n), w = R.walk({ o: cut(m.o), h: cut(m.h), l: cut(m.l), c: cut(m.c) }, p.side === "LONG", R.planOf({}, contract, p.slPct));
    if (w) out.push({ same: w.reason === p.reason, dr: w.parts[0].r - p.r, r: w.parts[0].r, real: p.r, dh: w.min / 60 - p.holdH });
  }
  return { n: out.length, same: out.filter((x) => x.same).length, replay: R.mean(out.map((x) => x.r)), real: R.mean(out.map((x) => x.real)), typicalGap: median(out.map((x) => Math.abs(x.dr))) };
}

const gain = (rows, pick, k = "r") => R.mean(rows.map((x) => pick(x)[k] - x.base[k]));
const betterOf = (rows, key, pick) => {
  const g = Map.groupBy(rows, (x) => x[key]);
  const big = [...g].filter(([, v]) => v.length >= R.MIN_TRADES).map(([name, v]) => ({ name, n: v.length, dR: gain(v, pick), dBps: gain(v, pick, "bps"), range: R.blockRange(v, (x) => pick(x).r - x.base.r) }));
  return big.sort((a, b) => b.dR - a.dR);
};
export function line(rows, pick) {
  const res = rows.map(pick);
  return {
    n: rows.length, r: R.mean(res.map((x) => x.r)), bps: R.mean(res.map((x) => x.bps)), win: 100 * R.mean(res.map((x) => (x.r > 0 ? 1 : 0))), hold: R.mean(res.map((x) => x.hold)),
    dd: R.drawdown(rows, pick), dR: gain(rows, pick), dBps: gain(rows, pick, "bps"),
    stressR: R.mean(rows.map((x) => pick(x).x2.r - x.base.x2.r)), stressBps: R.mean(rows.map((x) => pick(x).x2.bps - x.base.x2.bps)),
    changed: 100 * R.mean(rows.map((x) => (Math.abs(pick(x).bps - x.base.bps) > 1e-9 ? 1 : 0))),
  };
}

export function study(main, other) {
  const test = main.filter((x) => R.inTest(x.t) >= 0), otherTest = other.filter((x) => R.inTest(x.t) >= 0), base = line(test, (x) => x.base), ideas = {};
  for (const [family, f] of Object.entries(R.FAMILIES)) {
    const picks = R.chooser(main, family), pick = (x) => x.res[picks[R.inTest(x.t)].id];
    const s = line(test, pick), strategies = betterOf(test, "axis", pick), coins = betterOf(test, "coin", pick);
    const settings = Object.keys(f.settings).map((k) => ({ name: k, ...line(test, (x) => x.res[`${family}: ${k}`]), train: gain(main.filter((x) => R.inTest(x.t) < 0), (x) => x.res[`${family}: ${k}`]) }));
    const sum = {
      ...s, range: R.blockRange(test, (x) => pick(x).r - x.base.r, R.LEVEL), range95: R.blockRange(test, (x) => pick(x).r - x.base.r), ddBase: base.dd,
      windows: R.TESTS.map((_, i) => gain(test.filter((x) => R.inTest(x.t) === i), pick)), picks: picks.map((p) => ({ ...p, id: p.id.split(": ")[1] })),
      strategies: [strategies.filter((x) => x.dR > 0).length, strategies.length], coins: [coins.filter((x) => x.dR > 0).length, coins.length],
      settings: settings.map((x) => x.dR), otherCoins: gain(otherTest, pick),
    };
    ideas[family] = { name: f.name, ...sum, verdict: R.judge(sum), bySetting: settings, byStrategy: strategies, byCoin: coins, otherN: otherTest.length };
  }
  return { base, days: new Set(test.map((x) => Math.floor(x.t / 864e5))).size, entries: new Set(test.map((x) => `${x.coin}${x.side}${Math.floor(x.t / H)}`)).size, ideas };
}

/** Afterwards: every setting over the whole period, one row a different entry, and which single strategies stand out against how many would by luck. */
export function checks(main) {
  const test = main.filter((x) => R.inTest(x.t) >= 0), first = new Map(), one = [];
  for (const x of test) { const k = `${x.coin}${x.side}${Math.floor(x.t / H)}`; if (!first.has(k)) first.set(k, []); first.get(k).push(x); }
  for (const g of first.values()) one.push(g[0]);
  const settings = R.allSettings().map(({ id }) => {
    const pick = (x) => x.res[id], d = (x) => pick(x).r - x.base.r;
    return { id, unseen95: R.blockRange(test, d), all: gain(main, pick), all95: R.blockRange(main, d), allBps: gain(main, pick, "bps"), entriesOnce: gain(one, pick) };
  });
  const cells = settings.flatMap(({ id }) => betterOf(test, "axis", (x) => x.res[id]).map((c) => ({ id, ...c })));
  const train = (c) => gain(main.filter((x) => x.axis === c.name && R.inTest(x.t) < 0), (x) => x.res[c.id]);
  return { settings, once: one.length, cells: cells.length, above: cells.filter((c) => c.range?.[0] > 0).map((c) => ({ id: c.id, strategy: c.name, n: c.n, dR: c.dR, before: train(c) })), below: cells.filter((c) => c.range?.[1] < 0).length };
}

if (process.argv[1]?.endsWith("exitStudy.mjs")) {
  const dir = process.argv[2], j = process.argv.indexOf("--json");
  if (!dir) { console.error("usage: exitStudy.mjs <dir> [--json out.json]"); process.exit(1); }
  const data = loadDir(dir), main = trades(data, data.main, null), other = trades(data, data.other, data.main), s = study(main.rows, other.rows);
  const papers = existsSync(join(dir, "papers.json")) ? againstPaper(data, JSON.parse(readFileSync(join(dir, "papers.json"), "utf8"))) : null;
  console.log("against the real paper trades:", JSON.stringify(papers));
  const f = (x, d = 3) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);
  console.log(`all ${main.rows.length} trades (${JSON.stringify(main.left)}), other coins ${other.rows.length} (${JSON.stringify(other.left)}); books sampled ${data.samples}×; slippage bps ${JSON.stringify(data.slip)}`);
  console.log(`unseen: ${s.base.n} trades, ${s.days} days, ${s.entries} different entries. Today's exit: ${f(s.base.r)}R ${f(s.base.bps, 1)}bps win ${s.base.win.toFixed(0)}% hold ${s.base.hold.toFixed(0)}h dd ${s.base.dd.toFixed(0)}R`);
  for (const x of Object.values(s.ideas)) {
    console.log(`\n${x.name}: ${x.verdict.pass ? "PASS" : "DROP"}  ${f(x.dR)}R [${x.range?.map((v) => f(v)).join(", ")}]  ${f(x.dBps, 1)}bps  x2 ${f(x.stressR)}R  win ${x.win.toFixed(0)}%  dd ${x.dd.toFixed(0)}R  changed ${x.changed.toFixed(0)}%  hold ${x.hold.toFixed(0)}h  windows ${x.windows.map((v) => f(v)).join(" ")}  strategies ${x.strategies.join("/")} coins ${x.coins.join("/")} other coins ${f(x.otherCoins)} (${x.otherN})`);
    console.log(`  picked: ${x.picks.map((p) => `${p.id} (${p.n})`).join(" | ")}\n  failed: ${x.verdict.failed.join("; ") || "nothing"}`);
    for (const b of x.bySetting) console.log(`    ${b.name.padEnd(50)} train ${f(b.train)}R  unseen ${f(b.dR)}R ${f(b.dBps, 1)}bps x2 ${f(b.stressR)}R win ${b.win.toFixed(0)}% dd ${b.dd.toFixed(0)} hold ${b.hold.toFixed(0)}h changed ${b.changed.toFixed(0)}%`);
  }
  let after = null;
  if (process.argv.includes("--checks")) {
    after = checks(main.rows);
    console.log("\nEvery setting: unseen 95% range | whole period, 95% range, bps | each different entry once");
    for (const x of after.settings) console.log(`  ${x.id.padEnd(62)} [${x.unseen95.map((v) => f(v)).join(", ")}] | ${f(x.all)}R [${x.all95.map((v) => f(v)).join(", ")}] ${f(x.allBps, 1)}bps | ${f(x.entriesOnce)}R`);
    console.log(`one strategy, one setting: ${after.cells} pairs, ${after.above.length} with a 95% range above zero, ${after.below} below (luck alone: about ${(after.cells * 0.025).toFixed(0)} each way)`);
    for (const x of after.above) console.log(`  ${x.strategy} · ${x.id}: ${f(x.dR)}R over ${x.n}, before the test windows ${f(x.before)}R`);
    after.fills = {};
    const only = (fam) => R.allSettings().filter((q) => q.family === fam), unseen = (o) => trades(data, data.main, null, o).rows.filter((x) => R.inTest(x.t) >= 0);
    for (const through of [0, 1, 3, 5]) { const t = unseen({ opt: { through }, settings: only("rest") }), id = "rest: limit order"; after.fills[through] = { dR: gain(t, (x) => x.res[id]), dBps: gain(t, (x) => x.res[id], "bps"), tookProfit: t.filter((x) => x.res[id].reason === "TP").length }; }
    const t = unseen({ opt: { trailOnClose: true }, settings: only("trail") });
    after.trailOnClose = Object.fromEntries(only("trail").map(({ id }) => [id, gain(t, (x) => x.res[id])]));
    const tp = main.rows.filter((x) => R.inTest(x.t) >= 0 && x.res["rest: limit order"].onOrderly != null);
    after.onOrderly = { fills: tp.length, reached: tp.filter((x) => x.res["rest: limit order"].onOrderly).length };
    console.log("limit fills, how far through (bps):", JSON.stringify(after.fills), "\ntrail checked once a minute instead:", JSON.stringify(after.trailOnClose), "\nlimit fills whose level Orderly's own hourly bar reached:", JSON.stringify(after.onOrderly));
  }
  if (j > 0) writeFileSync(process.argv[j + 1], `${JSON.stringify({ made: new Date().toISOString().slice(0, 10), slip: data.slip, books: data.samples, trades: main.rows.length, left: main.left, papers, ...s, after }, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v), 1)}\n`);
}
