// The exit study: six ideas for getting out of a trade, against the exit each strategy trades today, on the same entries.
// Rules + the bar: exitStudyRules.mjs and docs/research/exit-benchmarks-2026-12-27.md. Reads files exitStudyFetch.mjs saved; sends nothing.
//   node tools/backtest/exitStudy.mjs <dir> [--json out.json]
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
const MAX_HOLES = 30;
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
        return w && { ...R.netOf(w, lv.slPercent, cost), x2: R.netOf(w, lv.slPercent, { ...cost, stress: 2 }) };
      };
      if (fundingBps(n) == null) { left.funding++; continue; }
      const base = run({});
      free.set(e.coin, at + base.min * MIN);
      out.push({ axis: reg.axis, coin: e.coin, side: e.side, t: at, slPct: lv.slPercent, base, res: Object.fromEntries(settings.map((s) => [s.id, run(s.x)])) });
    }
  }
  return { rows: out.sort((a, b) => a.t - b.t), left };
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

if (process.argv[1]?.endsWith("exitStudy.mjs")) {
  const dir = process.argv[2], j = process.argv.indexOf("--json");
  if (!dir) { console.error("usage: exitStudy.mjs <dir> [--json out.json]"); process.exit(1); }
  const data = loadDir(dir), main = trades(data, data.main, null), other = trades(data, data.other, data.main), s = study(main.rows, other.rows);
  const f = (x, d = 3) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);
  console.log(`all ${main.rows.length} trades (${JSON.stringify(main.left)}), other coins ${other.rows.length} (${JSON.stringify(other.left)}); books sampled ${data.samples}×; slippage bps ${JSON.stringify(data.slip)}`);
  console.log(`unseen: ${s.base.n} trades, ${s.days} days, ${s.entries} different entries. Today's exit: ${f(s.base.r)}R ${f(s.base.bps, 1)}bps win ${s.base.win.toFixed(0)}% hold ${s.base.hold.toFixed(0)}h dd ${s.base.dd.toFixed(0)}R`);
  for (const x of Object.values(s.ideas)) {
    console.log(`\n${x.name}: ${x.verdict.pass ? "PASS" : "DROP"}  ${f(x.dR)}R [${x.range?.map((v) => f(v)).join(", ")}]  ${f(x.dBps, 1)}bps  x2 ${f(x.stressR)}R  win ${x.win.toFixed(0)}%  dd ${x.dd.toFixed(0)}R  changed ${x.changed.toFixed(0)}%  hold ${x.hold.toFixed(0)}h  windows ${x.windows.map((v) => f(v)).join(" ")}  strategies ${x.strategies.join("/")} coins ${x.coins.join("/")} other coins ${f(x.otherCoins)} (${x.otherN})`);
    console.log(`  picked: ${x.picks.map((p) => `${p.id} (${p.n})`).join(" | ")}\n  failed: ${x.verdict.failed.join("; ") || "nothing"}`);
    for (const b of x.bySetting) console.log(`    ${b.name.padEnd(50)} train ${f(b.train)}R  unseen ${f(b.dR)}R ${f(b.dBps, 1)}bps x2 ${f(b.stressR)}R win ${b.win.toFixed(0)}% dd ${b.dd.toFixed(0)} hold ${b.hold.toFixed(0)}h changed ${b.changed.toFixed(0)}%`);
  }
  if (j > 0) writeFileSync(process.argv[j + 1], `${JSON.stringify({ made: new Date().toISOString().slice(0, 10), slip: data.slip, books: data.samples, trades: main.rows.length, left: main.left, ...s }, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v), 1)}\n`);
}
