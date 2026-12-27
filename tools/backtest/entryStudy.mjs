// The entry-filter study: does skipping some signals beat taking all of them? Same strategies, today's exit, on trades nobody had seen.
// Rules + the bar: entryStudyRules.mjs and docs/research/entry-filters-2026-12-27.md. Reads files exitStudyFetch.mjs + entryStudyFetch.mjs
// saved; sends nothing.
//   node tools/backtest/entryStudy.mjs <dir> --count            how many trades each setting skips, and nothing about how they did
//   node tools/backtest/entryStudy.mjs <dir> [--json out.json] [--checks]
//   … --corrected-tape    the page's addendum: the Market Tape filter alone, on the app's label since #1067 (markets nobody traded left out)
// --checks = looked at only after the answer was in, to try to break it. No setting is picked from them and no verdict moves.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AXES, buildReadEvents, atrPctH4At } from "../../workers/nexus-lab-api/axisbt.mjs";
import { BASIS_GROUP_READS, BASIS_ROW_FINAL_MS } from "../../workers/nexus-lab-api/basisRelativeFade.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { contractOfRead } from "../../app/lib/readExit.mjs";
import { gradedExitLevels } from "../../app/lib/gradedExit.mjs";
import { heldFundingBps } from "../../app/lib/funding.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { computeRegime } from "../../workers/nexus-agent-brain/logic.mjs";
import { loadDir, LAG_MIN, MAX_HOLES } from "./exitStudy.mjs";
import * as X from "./exitStudyRules.mjs";
import * as R from "./entryStudyRules.mjs";

const MIN = 60_000, H = 60 * MIN;

export function loadTape(dir, regime) {
  const markets = JSON.parse(readFileSync(join(dir, "tape.json"), "utf8")), bars = new Map();
  for (const [symbol, m] of Object.entries(markets)) bars.set(symbol, { ...m, at: new Map(m.t.map((t, i) => [t, i])) });
  return { tape: R.tapeSeries(markets, regime), bars };
}

/** Every signal of every running strategy that could be traded: what the filters see at that moment, and how the trade ends on today's exit. */
export function signals(data, { tape, bars }, sets, ctx, { fromMs = Date.parse(X.FROM), toMs = Date.parse(X.TESTS.at(-1)[1]) } = {}) {
  const out = new Map(), left = { levels: 0, minutes: 0, funding: 0 }, unread = { tape: 0, wallets: 0, atr: 0, day: 0 };
  const smOf = new Map(sets.map((s) => [s.coin, s.smHist]));
  for (const reg of REGISTERED_READS) {
    if (reg.status !== "running") continue;
    const contract = contractOfRead(reg.axis), late = BASIS_GROUP_READS.includes(reg.axis) ? BASIS_ROW_FINAL_MS : 0, rows = [], n = contract.maxHoldH * 60;
    const events = buildReadEvents(sets, AXES.find((a) => a.name === reg.axis).gen, ctx).sort((a, b) => a.t - b.t);
    for (const e of events) {
      const at = (late ? Math.floor(e.t / H) * H + late : Math.floor(e.t / MIN) * MIN) + LAG_MIN * MIN;
      if (at < fromMs || at >= toMs) continue;
      const h0 = hourBucket(e.t), lv = gradedExitLevels(atrPctH4At(e.cbh, h0), contract);
      if (!lv) { left.levels++; continue; }
      const m = data.minutes.get(e.coin), i = Math.round((at - m.t0) / MIN), cut = (a) => a.subarray(i, i + n), px = { o: cut(m.o), h: cut(m.h), l: cut(m.l), c: cut(m.c) };
      let holes = 0; for (const c of px.c) if (!Number.isFinite(c)) holes++;
      if (i < 0 || px.c.length < n || !(px.o[0] > 0) || holes > MAX_HOLES || !Number.isFinite(px.c[n - 1])) { left.minutes++; continue; }
      const paid = new Map(), fundingBps = (min) => { const hrs = Math.max(1, Math.round(min / 60)); if (!paid.has(hrs)) paid.set(hrs, heldFundingBps(e.fmap, h0, hrs, e.side)); return paid.get(hrs); };
      if (fundingBps(n) == null) { left.funding++; continue; }
      const w = X.walk(px, e.side === "LONG", X.planOf({}, contract, lv.slPercent)), cost = { slip: data.slip[e.coin], fundingBps };
      const base = { ...X.netOf(w, lv.slPercent, cost), x2: X.netOf(w, lv.slPercent, { ...cost, stress: 2 }) };
      // the hour so far, as moves from its open: what a still-forming hourly bar held at the entry
      const j = Math.round((Math.floor(at / H) * H - m.t0) / MIN), open = m.o[j], so = { h: 1, l: 1, c: 1 };
      if (open > 0) for (let q = j; q < i; q++) if (Number.isFinite(m.c[q])) { so.h = Math.max(so.h, m.h[q] / open); so.l = Math.min(so.l, m.l[q] / open); so.c = m.c[q] / open; }
      const b = bars.get(`PERP_${e.coin}_USDC`);
      const s = { axis: reg.axis, coin: e.coin, side: e.side, t: at, hour: new Date(at).getUTCHours(), tape: tape(at), wallets: R.walletsAt(smOf.get(e.coin), at), atr: b ? R.atrAt(b, at, so) : null, day: b ? R.dayAt(b, at) : null, base };
      for (const k of Object.keys(unread)) if (s[k] == null) unread[k]++;
      rows.push(s);
    }
    out.set(reg.axis, rows);
  }
  return { byStrategy: out, left, unread };
}

/** Every strategy's trades with one filter on, as one list in time order. */
export const path = (sig, takes, slot, only = null) => [...sig.byStrategy].filter(([axis]) => !only || only.includes(axis)).flatMap(([, rows]) => R.taken(rows, takes, slot)).sort((a, b) => a.t - b.t);
const seen = (rows) => rows.filter((x) => R.inTest(x.t) >= 0);
const r = (x) => x.base.r, bps = (x) => x.base.bps, avg = (rows, f) => X.mean(rows.map(f)), sum = (rows, f) => rows.reduce((s, x) => s + f(x), 0);

export function count(sig, only = null) {
  const all = path(sig, undefined, "coin", only), test = seen(all);
  return R.allSettings().map((s) => { const k = path(sig, s.takes, "coin", only); return { id: s.id, before: [all.length - test.length, k.length - seen(k).length], unseen: [test.length, seen(k).length] }; });
}

const gap = (kept, all, f = r) => (kept.length && all.length ? avg(kept, f) - avg(all, f) : null);
const split = (kept, all, key) => {
  const k = Map.groupBy(kept, (x) => x[key]);
  return [...Map.groupBy(all, (x) => x[key])].filter(([name, v]) => R.touched(v, k.get(name) || [])).map(([name, v]) => { const mine = k.get(name); return { name, n: v.length, kept: mine.length, r: avg(v, r), dR: gap(mine, v), total: sum(mine, r) - sum(v, r), range: R.blockRangeOf(mine, v, r) }; }).sort((a, b) => b.n - a.n);
};
export function side(kept, all) {
  const k = new Set(kept), skipped = all.filter((x) => !k.has(x));
  return { n: all.length, kept: kept.length, skipped: skipped.length, r: avg(kept, r), bps: avg(kept, bps), win: 100 * avg(kept, (x) => (r(x) > 0 ? 1 : 0)), skippedR: avg(skipped, r), dR: gap(kept, all), dBps: gap(kept, all, bps),
    stressR: gap(kept, all, (x) => x.base.x2.r), stressBps: gap(kept, all, (x) => x.base.x2.bps), dd: X.drawdown(kept, (x) => x.base) };
}

/** The filter's own setting per test window, and the trades it leaves there. */
const picksOf = (f, idea, m, ids) => (f.ships ? X.TESTS.map(() => ({ id: `${idea}: ${f.ships}`, v: null, n: null })) : R.chooser(m.all, m.paths, ids));
const windowsOf = (picks, paths) => picks.flatMap((p, i) => paths.get(p.id).filter((q) => R.inTest(q.t) === i));

export function study(main, other) {
  const tests = {}, bases = {};
  for (const { id, idea, fades } of R.TESTED) {
    const only = fades ? R.FADES : null, f = R.IDEAS[idea], mine = R.allSettings().filter((s) => s.idea === idea), ids = mine.map((s) => s.id);
    const make = (sig, slot) => ({ all: path(sig, undefined, slot, only), paths: new Map(mine.map((s) => [s.id, path(sig, s.takes, slot, only)])) });
    const m = make(main, "coin"), o = make(other, "coin"), a = make(main, "agent");
    const picks = picksOf(f, idea, m, ids), use = (x) => windowsOf(picks, x.paths);
    const all = seen(m.all), kept = use(m), s = side(kept, all), strategies = split(kept, all, "axis"), coins = split(kept, all, "coin"), agentAll = seen(a.all), agentKept = use(a);
    const settings = mine.map((q) => { const k = seen(m.paths.get(q.id)), early = (rows) => rows.filter((x) => R.inTest(x.t) < 0); return { name: q.setting, ...side(k, all), range95: R.blockRangeOf(k, all, r), train: gap(early(m.paths.get(q.id)), early(m.all)), agentR: sum(seen(a.paths.get(q.id)), r) - sum(agentAll, r) }; });
    const total = {
      ...s, range: R.blockRangeOf(kept, all, r, R.LEVEL), range95: R.blockRangeOf(kept, all, r), ddAll: X.drawdown(all, (x) => x.base), ddLuck: R.luckyDrawdown(all, kept.length),
      windows: X.TESTS.map((_, i) => gap(kept.filter((x) => R.inTest(x.t) === i), all.filter((x) => R.inTest(x.t) === i)) ?? 0), picks: picks.map((p) => ({ ...p, id: p.id.split(": ")[1] })),
      strategies: [strategies.filter((x) => x.dR > 0).length, strategies.length], coins: [coins.filter((x) => x.dR > 0).length, coins.length], settings: settings.map((x) => x.dR),
      agent: { all: [agentAll.length, sum(agentAll, r)], kept: [agentKept.length, sum(agentKept, r)] }, agentR: sum(agentKept, r) - sum(agentAll, r), otherCoins: gap(use(o), seen(o.all)), otherN: [use(o).length, seen(o.all).length],
    };
    tests[id] = { name: f.name + (fades ? ", fades only" : ""), ...total, verdict: R.judge(total), bySetting: settings, byStrategy: strategies, byCoin: coins };
    bases[fades ? "fades" : "all"] ??= { n: all.length, days: new Set(all.map((x) => Math.floor(x.t / 864e5))).size, r: avg(all, r), bps: avg(all, bps), win: 100 * avg(all, (x) => (r(x) > 0 ? 1 : 0)), dd: total.ddAll, agent: total.agent.all };
  }
  return { bases, tests };
}

/** What is left of the gain when kept trades are only compared with trades of the same coin / side / strategy / day. */
export function within(kept, all, keyOf) {
  const g = Map.groupBy(all, keyOf);
  return X.mean(kept.map((x) => r(x) - avg(g.get(keyOf(x)), r)));
}
/** The gain with its most helpful day left out, then its three most helpful days (days dropped from both sides). */
export function withoutDays(kept, all) {
  const day = (x) => Math.floor(x.t / 864e5), drop = new Set(), out = [];
  for (let k = 0; k < 3; k++) {
    let worst = null;
    for (const d of new Set(all.map(day))) { if (drop.has(d)) continue; const ok = (x) => day(x) !== d && !drop.has(day(x)), v = gap(kept.filter(ok), all.filter(ok)); if (!worst || v < worst.v) worst = { d, v }; }
    drop.add(worst.d); out.push({ day: new Date(worst.d * 864e5).toISOString().slice(0, 10), dR: worst.v });
  }
  return out;
}
const INPUT = { tape: "tape", wallets: "wallets", asia: "hour", europe: "hour", us: "hour", volMin: "atr", volMax: "atr", volume: "day" };
/** The placebo: the same signals, but each filter reads its input from another day (same coin, same hour, `days` earlier, wrapped around). */
export function shifted(sig, key, read, days, { fromMs = Date.parse(X.FROM), toMs = Date.parse(X.TESTS.at(-1)[1]) } = {}) {
  const span = toMs - fromMs, at = (t) => fromMs + (((t - fromMs - days * 864e5) % span) + span) % span;
  return { byStrategy: new Map([...sig.byStrategy].map(([a, rows]) => [a, rows.map((x) => ({ ...x, [key]: read(x, at(x.t)) }))])) };
}
export function checks(sig, data, { tape, bars }, tests) {
  const out = { ideas: {}, cells: null }, smOf = new Map(data.main.map((s) => [s.coin, s.smHist])), flat = { h: 1, l: 1, c: 1 };
  const read = { tape: (x, t) => tape(t), wallets: (x, t) => R.walletsAt(smOf.get(x.coin), t), atr: (x, t) => R.atrAt(bars.get(`PERP_${x.coin}_USDC`), t, flat), day: (x, t) => R.dayAt(bars.get(`PERP_${x.coin}_USDC`), t) };
  const allRows = path(sig), test = seen(allRows);
  for (const [idea, f] of Object.entries(R.IDEAS)) {
    const mine = R.allSettings().filter((q) => q.idea === idea), ids = mine.map((q) => q.id), run = (s) => { const paths = new Map(mine.map((q) => [q.id, path(s, q.takes)])); return windowsOf(picksOf(f, idea, { all: allRows, paths }, ids), paths); };
    const kept = run(sig), first = new Map(), key = INPUT[idea], bySide = (rows, side) => rows.filter((x) => x.side === side);
    for (const x of test) { const k = `${x.coin}${x.side}${Math.floor(x.t / H)}`; if (!first.has(k)) first.set(k, x); }
    const once = new Set(first.values()), mean = gap(kept, test);
    const lots = key === "hour" ? null : Array.from({ length: 58 }, (_, i) => i + 3).map((d) => gap(run(shifted(sig, key, read[key], d)), test)).sort((a, b) => a - b);
    out.ideas[idea] = {
      blocks: Object.fromEntries([1, 2, 3, 4, 5, 6].map((b) => [b, R.blockRangeOf(kept, test, r, R.LEVEL, { block: b })])), seeds: [1, 2, 3, 4, 5].map((k) => R.blockRangeOf(kept, test, r, R.LEVEL, { seed: k })[0]),
      within: { coin: within(kept, test, (x) => x.coin), side: within(kept, test, (x) => x.side), strategy: within(kept, test, (x) => x.axis), day: within(kept, test, (x) => Math.floor(x.t / 864e5)) },
      sides: Object.fromEntries(["LONG", "SHORT"].map((side) => { const a = bySide(test, side), k = bySide(kept, side); return [side, { n: a.length, r: avg(a, r), kept: k.length, keptR: avg(k, r) }]; })),
      without: withoutDays(kept, test), once: gap(kept.filter((x) => once.has(x)), [...once]), placebo: lots && { n: lots.length, beat: lots.filter((v) => v >= mean).length, middle: lots[lots.length >> 1], best: lots.at(-1) },
      whole: mine.map((q) => { const k = path(sig, q.takes); return { name: q.setting, dR: gap(k, allRows), range95: R.blockRangeOf(k, allRows, r) }; }),
      families: [["fades", (a) => R.FADES.includes(a)], ["the rest", (a) => !R.FADES.includes(a)]].map(([name, is]) => { const a = test.filter((x) => is(x.axis)), k = kept.filter((x) => is(x.axis)); return { name, n: a.length, kept: k.length, r: avg(a, r), dR: gap(k, a), range95: R.blockRangeOf(k, a, r) }; }),
    };
  }
  const hours = []; for (let t = Date.parse(X.TESTS[0][0]); t < Date.parse(X.TESTS.at(-1)[1]); t += H) hours.push(R.tapeLabel(tape(t)));
  out.tape = Object.fromEntries(["RISK_ON", "NEUTRAL", "RISK_OFF"].map((l) => [l, 100 * hours.filter((x) => x === l).length / hours.length]));
  const cells = Object.values(tests).slice(0, Object.keys(R.IDEAS).length).flatMap((x) => x.byStrategy);
  out.cells = { n: cells.length, above: cells.filter((c) => c.range?.[0] > 0).length, below: cells.filter((c) => c.range?.[1] < 0).length };
  return out;
}

if (process.argv[1]?.endsWith("entryStudy.mjs")) {
  const dir = process.argv[2], j = process.argv.indexOf("--json");
  if (!dir) { console.error("usage: entryStudy.mjs <dir> [--count] [--json out.json]"); process.exit(1); }
  const corrected = process.argv.includes("--corrected-tape"), data = loadDir(dir), t = loadTape(dir, corrected ? computeRegime : undefined), main = signals(data, t, data.main, null);
  const f = (x, d = 3) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`);
  if (process.argv.includes("--count")) {
    console.log("signals", [...main.byStrategy.values()].reduce((s, v) => s + v.length, 0), "left out", JSON.stringify(main.left), "inputs unread", JSON.stringify(main.unread));
    for (const [name, only] of [["all strategies", null], ["fades", R.FADES]]) { console.log(`\n${name}`); for (const c of count(main, only)) console.log(`  ${c.id.padEnd(58)} before ${c.before[1]} of ${c.before[0]}   unseen ${c.unseen[1]} of ${c.unseen[0]} (${Math.round(100 * c.unseen[1] / c.unseen[0])}% kept)`); }
    process.exit(0);
  }
  const other = signals(data, t, data.other, data.main), s = study(main, other);
  if (corrected) s.tests = { tape: s.tests.tape }; // nothing else reads the label
  console.log("bases", JSON.stringify(s.bases));
  for (const x of Object.values(s.tests)) {
    console.log(`\n${x.name}: ${x.verdict.pass ? "PASS" : "CUT"}${x.verdict.harmful ? " (harmful)" : ""}  kept ${x.kept}/${x.n}  ${f(x.dR)}R [${x.range?.map((v) => f(v)).join(", ")}] ${f(x.dBps, 1)}bps x2 ${f(x.stressR)}R  skipped avg ${f(x.skippedR)}R  agents ${f(x.agentR, 1)}R (${x.agent.all[0]}→${x.agent.kept[0]} trades)  dd ${x.dd.toFixed(0)} all ${x.ddAll.toFixed(0)} by lot ${x.ddLuck.toFixed(0)}  windows ${x.windows.map((v) => f(v)).join(" ")}  strategies ${x.strategies.join("/")} coins ${x.coins.join("/")} other coins ${f(x.otherCoins)} (${x.otherN.join("/")})`);
    console.log(`  used: ${x.picks.map((p) => p.id).join(" | ")}\n  failed: ${x.verdict.failed.join("; ") || "nothing"}`);
    for (const b of x.bySetting) console.log(`    ${b.name.padEnd(38)} kept ${b.kept} before ${f(b.train)}R unseen ${f(b.dR)}R [${b.range95?.map((v) => f(v)).join(", ")}] ${f(b.dBps, 1)}bps win ${b.win.toFixed(0)}% agents ${f(b.agentR, 1)}R dd ${b.dd.toFixed(0)}`);
  }
  let after = null;
  if (process.argv.includes("--checks")) {
    after = checks(main, data, t, s.tests);
    if (corrected) { after.ideas = { tape: after.ideas.tape }; delete after.cells; }
    const rng = (v) => (v ? `[${v.map((q) => f(q)).join(", ")}]` : "—");
    for (const [k, x] of Object.entries(after.ideas)) {
      console.log(`\n${R.IDEAS[k].name}\n  range by block length (days) ${Object.entries(x.blocks).map(([b, v]) => `${b}: ${rng(v)}`).join("  ")}\n  lower end, 5 other seeds ${x.seeds.map((v) => f(v)).join(" ")}\n  compared only within the same: ${Object.entries(x.within).map(([n, v]) => `${n} ${f(v)}`).join("  ")}   each entry once ${f(x.once)}`);
      console.log(`  without its best days ${x.without.map((d) => `${d.day} ${f(d.dR)}`).join(" → ")}\n  sides ${JSON.stringify(x.sides, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v))}\n  placebo ${JSON.stringify(x.placebo)}\n  whole period ${x.whole.map((w) => `${w.name} ${f(w.dR)} ${rng(w.range95)}`).join(" | ")}\n  ${x.families.map((g) => `${g.name}: ${g.kept}/${g.n} base ${f(g.r)} gain ${f(g.dR)} ${rng(g.range95)}`).join(" | ")}`);
    }
    console.log("\none strategy, one filter:", JSON.stringify(after.cells ?? null), "  tape over the unseen hours, %:", JSON.stringify(after.tape));
  }
  if (j > 0) writeFileSync(process.argv[j + 1], `${JSON.stringify({ made: new Date().toISOString().slice(0, 10), slip: data.slip, left: main.left, unread: main.unread, ...s, after }, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v), 1)}\n`);
}
