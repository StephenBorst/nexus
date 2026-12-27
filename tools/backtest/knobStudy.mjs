// Sizing, hold time, DCA, and which of the strategies are worth keeping. The entry study's trades and costs, one thing changed at a time.
// Rules + the bar: knobStudyRules.mjs and docs/research/knobs-and-strategy-audit-2026-12-27.md. Reads files exitStudyFetch.mjs saved; sends nothing.
//   node tools/backtest/knobStudy.mjs <dir> --count            how many trades each test has, and nothing about how they did
//   node tools/backtest/knobStudy.mjs <dir> [--json out.json] [--checks]
// --checks = looked at only after the answer was in, to try to break it. No setting is picked from them and no verdict moves.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AXES, buildReadEvents, atrPctH4At } from "../../workers/nexus-lab-api/axisbt.mjs";
import { BASIS_GROUP_READS, BASIS_ROW_FINAL_MS } from "../../workers/nexus-lab-api/basisRelativeFade.mjs";
import { realizedVolPct } from "../../workers/nexus-agent-exec/logic.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { contractOfRead } from "../../app/lib/readExit.mjs";
import { shortName } from "../../app/lib/strategyNames.mjs";
import { gradedExitLevels } from "../../app/lib/gradedExit.mjs";
import { heldFundingBps } from "../../app/lib/funding.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { luckLine } from "../../app/lib/luckLine.mjs";
import { loadDir, LAG_MIN, MAX_HOLES } from "./exitStudy.mjs";
import * as X from "./exitStudyRules.mjs";
import * as E from "./entryStudyRules.mjs";
import * as R from "./knobStudyRules.mjs";

const MIN = 60_000, H = 60 * MIN, DAY = 24 * H;
const FROM = Date.parse(X.FROM), TO = Date.parse(X.TESTS.at(-1)[1]);
const LONG_UNTIL = Date.parse(R.KNOBS.holdLong.until);
const avg = (rows, f) => X.mean(rows.map(f)), sum = (rows, f) => rows.reduce((s, x) => s + f(x), 0), dayOf = (t) => Math.floor(t / DAY);

/** Every signal of every running strategy, with today's exit and every knob's way of trading it. */
export function signals(data, sets, ctx, { knobs = true } = {}) {
  const out = new Map(), left = { levels: 0, minutes: 0, funding: 0, long: 0 };
  for (const reg of REGISTERED_READS) {
    if (reg.status !== "running") continue;
    const own = contractOfRead(reg.axis), late = BASIS_GROUP_READS.includes(reg.axis) ? BASIS_ROW_FINAL_MS : 0, rows = [], n = own.maxHoldH * 60;
    for (const e of buildReadEvents(sets, AXES.find((a) => a.name === reg.axis).gen, ctx).sort((a, b) => a.t - b.t)) {
      const at = (late ? Math.floor(e.t / H) * H + late : Math.floor(e.t / MIN) * MIN) + LAG_MIN * MIN;
      if (at < FROM || at >= TO) continue;
      const x = trade(data, { coin: e.coin, side: e.side, cbh: e.cbh, fmap: e.fmap, h0: hourBucket(e.t), at, own, n }, knobs, left);
      if (x) rows.push({ axis: reg.axis, ...x });
    }
    out.set(reg.axis, rows);
  }
  return { byStrategy: out, left };
}
/** One entry, walked. Left out by the same rules as the exit and entry studies, so the trades are theirs. */
function trade(data, { coin, side, cbh, fmap, h0, at, own, n }, knobs, left = {}) {
  const lv = gradedExitLevels(atrPctH4At(cbh, h0), own), long = side === "LONG", sl = lv?.slPercent, drop = (k) => { left[k]++; return null; };
  if (!lv) return drop("levels");
  const m = data.minutes.get(coin), i = Math.round((at - m.t0) / MIN), cut = (a, k) => a.subarray(i, i + k), px = { o: cut(m.o, n), h: cut(m.h, n), l: cut(m.l, n), c: cut(m.c, n) };
  let holes = 0; for (const c of px.c) if (!Number.isFinite(c)) holes++;
  if (i < 0 || px.c.length < n || !(px.o[0] > 0) || holes > MAX_HOLES || !Number.isFinite(px.c[n - 1])) return drop("minutes");
  const paid = new Map(), fundingBps = (min) => { const hrs = Math.max(1, Math.round(min / 60)); if (!paid.has(hrs)) paid.set(hrs, heldFundingBps(fmap, h0, hrs, side)); return paid.get(hrs); };
  if (fundingBps(n) == null) return drop("funding");
  const cost = { slip: data.slip[coin], fundingBps }, plan = X.planOf({}, own, sl);
  const price = (w) => ({ ...X.netOf(w, sl, cost), x2: X.netOf(w, sl, { ...cost, stress: 2 }) });
  const w = X.walk(px, long, plan), x = { coin, side, t: at, sl, base: price(w), res: {}, daily: null };
  if (!knobs) return x;
  // its result day by day, at each midnight's price: costs in on the first and the last day
  const k = (long ? 1 : -1) * 100 / (px.o[0] * sl), day = new Map(), end = at + w.min * MIN; let before = 0, last = 0;
  for (let d = dayOf(at); d <= dayOf(end - 1); d++) { const q = Math.round(((d + 1) * DAY - at) / MIN) - 1; if (q >= w.min - 1) { day.set(d, x.base.r - before); break; } if (Number.isFinite(px.c[q])) last = (px.c[q] - px.o[0]) * k; day.set(d, last - before); before = last; }
  x.daily = day;
  const closes = []; for (let q = i - 1440; q <= i; q += 15) if (q >= 0) closes.push(m.c[q]);
  x.rv = realizedVolPct(closes); // the number the agent's size knob divides by: 24h of 15-minute closes
  for (const s of R.allSettings()) {
    if (s.x.target) x.res[s.id] = { w: R.weightOf(s.x.target, x.rv), min: x.base.min };
    else if (s.x.hold) {
      const hold = R.holdOf(s.x.hold, own.maxHoldH) * 60;
      if (hold <= w.min && hold < n) x.res[s.id] = price(X.walk(px, long, { ...plan, holdMin: hold }));
      else if (hold <= n || w.reason !== "TIMEOUT") x.res[s.id] = x.base;
      else if (at >= LONG_UNTIL) x.res[s.id] = null; // not over yet
      else { const far = { o: cut(m.o, hold), h: cut(m.h, hold), l: cut(m.l, hold), c: cut(m.c, hold) }, v = far.c.length < hold ? null : X.walk(far, long, { ...plan, holdMin: hold }); x.res[s.id] = v && fundingBps(v.min) != null ? price(v) : null; if (!x.res[s.id]) left.long++; }
    } else {
      const v = R.walkLadder(px.c, px.o[0], long, { slPct: sl, tpPct: sl * own.rMultiple, holdMin: n, dca: s.x.dca }), risk = R.ladderRisk(s.x.dca, sl, long) * 1e4, one = (stress) => { const y = R.ladderNet(v, long, { ...cost, stress }); return { ...y, r: y.bps / risk }; };
      x.res[s.id] = { ...one(1), x2: one(2), min: v.min, reason: v.reason, orders: v.fills.length };
    }
  }
  return x;
}

/** Rows on one footing: `was` = today's trade, `now` = the setting's, each { r, bps, min }. A size or a ladder trades other dollars, so both are put on the same money first. */
function footing(rows, id, knob, stress = false) {
  const at = (v) => (stress ? v.x2 : v);
  if (knob === "size") {
    const c = R.sameMoney(rows, (x) => x.res[id].w), unit = avg(rows, (x) => x.sl) * 100; // 1R = the average stop of today's equal-sized trades
    return rows.map((x) => ({ x, was: { r: at(x.base).bps / unit, bps: at(x.base).bps, min: x.base.min }, now: { r: c * x.res[id].w * at(x.base).bps / unit, bps: c * x.res[id].w * at(x.base).bps, min: x.base.min } }));
  }
  if (knob === "dca") { const c = R.sameMoney(rows, (x) => x.res[id].used); return rows.map((x) => ({ x, was: at(x.base), now: { r: at(x.res[id]).r, bps: c * at(x.res[id]).bps, min: x.res[id].min } })); }
  return rows.map((x) => ({ x, was: at(x.base), now: at(x.res[id]) }));
}
const dOf = (f, k = "r") => (f.length ? avg(f, (q) => q.now[k] - q.was[k]) : null);
/** Return per dollar at risk, sized against equal: what "in R" means for a size rule. */
const perRisk = (rows, id) => sum(rows, (x) => x.res[id].w * x.base.bps) / sum(rows, (x) => x.res[id].w * x.sl * 100) - sum(rows, (x) => x.base.bps) / sum(rows, (x) => x.sl * 100);

const seen = (rows) => rows.filter((x) => R.inTest(x.t) >= 0);
const flat = (sig) => [...sig.byStrategy.values()].flat().sort((a, b) => a.t - b.t);
/** Today's trades: one open trade a strategy a coin. */
export const book = (sig) => [...sig.byStrategy.values()].flatMap((rows) => E.taken(rows)).sort((a, b) => a.t - b.t);

export function knobStudy(main, other) {
  const all = book(main), oth = seen(book(other)), out = {};
  for (const [knob, f] of Object.entries(R.KNOBS)) {
    const mine = R.allSettings().filter((s) => s.knob === knob), ids = mine.map((s) => s.id), until = f.until ? Date.parse(f.until) : Infinity;
    const ok = (rows) => rows.filter((x) => x.t < until && ids.every((id) => x.res[id])), rows = ok(all), test = seen(rows), others = ok(oth);
    const gainOf = (list, id) => dOf(footing(list, id, knob));
    const picks = f.ships ? X.TESTS.map(() => ({ id: `${knob}: ${f.ships}`, v: null, n: null })) : R.chooser(rows, ids, gainOf), idAt = (x) => picks[R.inTest(x.t)].id;
    // the setting in use differs by window, so each trade carries the one its window uses
    const used = (list) => list.map((x) => ({ ...x, res: { pick: x.res[idAt(x)] } })), T = used(test), F = footing(T, "pick", knob), S = footing(T, "pick", knob, true), O = footing(used(others), "pick", knob);
    const by = (key) => [...Map.groupBy(F, (q) => q.x[key])].filter(([, v]) => v.length >= R.MIN_TRADES).map(([name, v]) => ({ name, n: v.length, was: avg(v, (q) => q.was.r), dR: dOf(v) })).sort((a, b) => b.dR - a.dR);
    const strategies = by("axis"), coins = by("coin");
    const agent = (id) => { const go = (minOf) => [...main.byStrategy.values()].flatMap((l) => R.oneAtATime(ok(l), minOf)); return [seen(go((x) => x.base.min)), seen(go((x) => (id ? x.res[id] : x.res[R.inTest(x.t) < 0 ? picks[0].id : idAt(x)]).min))]; };
    const agentSum = (id) => { const [a, b] = agent(id), use = (l) => (id ? l : used(l)), k = id || "pick"; return { was: [a.length, sum(footing(use(a), k, knob), (q) => q.was.r)], now: [b.length, sum(footing(use(b), k, knob), (q) => q.now.r)] }; };
    const dd = (list, k) => X.drawdown(list.map((q) => ({ t: q.x.t, v: q[k] })), (y) => y.v), ag = agentSum(null);
    const settings = mine.map((s) => { const q = footing(test, s.id, knob), a = agentSum(s.id); return { name: s.setting, dR: dOf(q), dBps: dOf(q, "bps"), train: gainOf(rows.filter((x) => R.inTest(x.t) < 0), s.id), range95: X.blockRange(test.map((x, i) => ({ t: x.t, v: q[i].now.r - q[i].was.r })), (y) => y.v),
      r: avg(q, (y) => y.now.r), total: sum(q, (y) => y.now.r), win: 100 * avg(q, (y) => (y.now.r > 0 ? 1 : 0)), dd: dd(q, "now"), agentR: a.now[1] - a.was[1], agentN: a.now[0], changed: 100 * avg(q, (y) => (Math.abs(y.now.bps - y.was.bps) > 1e-9 ? 1 : 0)), hold: avg(q, (y) => y.now.min / 60) }; });
    const D = F.map((q) => ({ t: q.x.t, v: q.now.r - q.was.r }));
    const s = {
      n: test.length, was: { r: avg(F, (q) => q.was.r), total: sum(F, (q) => q.was.r), bps: avg(F, (q) => q.was.bps), win: 100 * avg(F, (q) => (q.was.r > 0 ? 1 : 0)) }, now: { r: avg(F, (q) => q.now.r), total: sum(F, (q) => q.now.r), bps: avg(F, (q) => q.now.bps), win: 100 * avg(F, (q) => (q.now.r > 0 ? 1 : 0)) },
      dR: knob === "size" ? perRisk(T, "pick") : dOf(F), dBps: dOf(F, "bps"), dMoney: dOf(F), range: X.blockRange(D, (y) => y.v, R.LEVEL), range95: X.blockRange(D, (y) => y.v), stressR: dOf(S), stressBps: dOf(S, "bps"),
      windows: X.TESTS.map((_, i) => dOf(F.filter((q) => R.inTest(q.x.t) === i)) ?? 0), windowN: X.TESTS.map((_, i) => F.filter((q) => R.inTest(q.x.t) === i).length), picks: picks.map((p) => ({ ...p, id: p.id.split(": ")[1] })),
      strategies: [strategies.filter((q) => q.dR > 0).length, strategies.length], coins: [coins.filter((q) => q.dR > 0).length, coins.length], settings: settings.map((q) => q.dR),
      agent: ag, agentR: ag.now[1] - ag.was[1], dd: dd(F, "now"), ddBase: dd(F, "was"), otherCoins: dOf(O), otherN: O.length,
    };
    out[knob] = { name: f.name, ...s, verdict: R.judge(s), bySetting: settings, byStrategy: strategies, byCoin: coins };
  }
  return out;
}

// ── The strategies ──────────────────────────────────────────────────────────────────────────────────────────────────
/** What an entry at any hour made on average: same coin, same side, same weeks, same exit. Hourly entries, every cost. */
export function randomEntries(data, sig) {
  const maps = new Map(), acc = new Map(), PERIODS = [[FROM, Date.parse(X.TESTS[0][0])], ...X.TESTS.map((w) => w.map(Date.parse))];
  for (const cs of data.main) maps.set(cs.coin, buildReadEvents([cs], () => ["LONG", "SHORT"].map((side) => ({ t: FROM, side })), data.main)[0]);
  const contracts = new Set([...sig.byStrategy.keys()].map(contractOfRead));
  for (const own of contracts) for (const [coin, e] of maps) for (const side of ["LONG", "SHORT"]) PERIODS.forEach(([a, b], p) => {
    const got = []; for (let t = a; t < b; t += H) { const x = trade(data, { coin, side, cbh: e.cbh, fmap: e.fmap, h0: hourBucket(t), at: t + LAG_MIN * MIN, own, n: own.maxHoldH * 60 }, false); if (x) got.push(x.base.r); }
    acc.set(`${own.rMultiple}|${coin}|${side}|${p - 1}`, X.mean(got));
  });
  return (x) => acc.get(`${contractOfRead(x.axis).rMultiple}|${x.coin}|${x.side}|${R.inTest(x.t)}`);
}
const dailyOf = (rows) => { const daily = new Map(); for (const x of rows) for (const [d, v] of x.daily) daily.set(d, (daily.get(d) || 0) + v); return { n: rows.length, first: rows.length ? dayOf(rows[0].t) : Infinity, daily }; };
const closedBy = (rows, t) => rows.filter((x) => x.t + x.base.min * MIN < t);
/** How every pair moves together, as could be known at `t`: trades already closed, days already over. */
function corrAt(byName, t) {
  const d = new Map([...byName].map(([k, rows]) => [k, dailyOf(closedBy(rows, t))])), memo = new Map(), days = [dayOf(FROM), dayOf(t) - 1];
  return (a, b) => { const k = a < b ? `${a}|${b}` : `${b}|${a}`; if (!memo.has(k)) memo.set(k, R.correlation(d.get(a), d.get(b), days)); return memo.get(k); };
}
const regAt = new Map(REGISTERED_READS.map((r) => [r.axis, Date.parse(r.registeredAt)]));
const statsAt = (byName, t) => [...byName].map(([name, rows]) => { const c = closedBy(rows, t); return { name, registeredAt: regAt.get(name), n: c.length, r: avg(c, (x) => x.base.r) }; });

/** `exist` = only strategies whose rules were already fixed when the window opened (looked at afterwards; the test itself uses them all). */
export function listStudy(main, other, { exist = false, without = [] } = {}) {
  const byName = new Map([...main.byStrategy].map(([k, v]) => [k, E.taken(v)])), out = {}, inPool = (x) => !without.includes(x.axis) && (!exist || regAt.get(x.axis) <= Date.parse(X.TESTS[R.inTest(x.t)][0]));
  const all = seen(book(main)).filter(inPool), oth = seen(book(other)).filter(inPool);
  const agents = new Map([...main.byStrategy].map(([k, v]) => [k, seen(R.oneAtATime(v, (x) => x.base.min))])), names = [...byName.keys()], past = X.TESTS.map(([a]) => ({ corr: corrAt(byName, Date.parse(a)), s: statsAt(byName, Date.parse(a)).filter((q) => !without.includes(q.name) && (!exist || q.registeredAt <= Date.parse(a))) })), pool = past.map((p) => p.s.map((q) => q.name));
  const r = (x) => x.base.r, gap = (k, a, f = r) => (k.length && a.length ? avg(k, f) - avg(a, f) : null);
  const run = (lists) => { // lists = the names kept in each window
    const has = lists.map((l) => new Set(l)), keep = (rows) => rows.filter((x) => has[R.inTest(x.t)].has(x.axis)), kept = keep(all);
    const perAgent = (l, i) => avg(l, (k) => sum(agents.get(k).filter((x) => R.inTest(x.t) === i), r));
    return { keep, kept, gain: gap(kept, all), dd: R.weightedDrawdown(kept, (x) => pool[R.inTest(x.t)].length / lists[R.inTest(x.t)].length), agentR: sum(lists.map((l, i) => perAgent(l, i) - perAgent(pool[i], i)), (v) => v), perAgent: [sum(lists.map((_, i) => perAgent(pool[i], i)), (v) => v), sum(lists.map((l, i) => perAgent(l, i)), (v) => v)] };
  };
  const rnd = X.mulberry32(X.SEED), lot = (sizes) => { const v = []; for (let i = 0; i < 500; i++) v.push(run(sizes.map((n, w) => pool[w].map((k) => [rnd(), k]).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, k]) => k)))); return { dd: v.map((q) => q.dd).sort((a, b) => a - b)[250], gains: v.map((q) => q.gain) }; };
  for (const [id, f] of Object.entries(R.LISTS)) {
    const listsOf = (rule) => past.map((p) => R.keepBy(rule, p.s, p.corr)), one = (rule) => { const lists = listsOf(rule), q = run(lists); return { lists, ...q }; };
    const m = one(f.settings[f.middle]), coins = [...Map.groupBy(all, (x) => x.coin)].map(([name, v]) => ({ name, dR: gap(m.kept.filter((x) => x.coin === name), v) }));
    const settings = Object.entries(f.settings).map(([name, rule]) => { const q = one(rule); return { name, sizes: q.lists.map((l) => l.length), kept: q.kept.length, dR: gap(q.kept, all), dBps: gap(q.kept, all, (x) => x.base.bps), range95: E.blockRangeOf(q.kept, all, r), dd: q.dd, agentR: q.agentR }; });
    const lots = lot(m.lists.map((l) => l.length));
    const s = {
      n: all.length, kept: m.kept.length, sizes: m.lists.map((l) => l.length), of: names.length, pool: pool.map((l) => l.length), lotBeat: lots.gains.filter((g) => g >= m.gain).length / lots.gains.length, blocks: Object.fromEntries([1, 2, 4, 5, 6].map((b) => [b, E.blockRangeOf(m.kept, all, r, R.LEVEL, { block: b })])), r: avg(m.kept, r), was: avg(all, r), total: sum(m.kept, r), dR: gap(m.kept, all), dBps: gap(m.kept, all, (x) => x.base.bps), range: E.blockRangeOf(m.kept, all, r, R.LEVEL), range95: E.blockRangeOf(m.kept, all, r),
      stressR: gap(m.kept, all, (x) => x.base.x2.r), stressBps: gap(m.kept, all, (x) => x.base.x2.bps), windows: X.TESTS.map((_, i) => gap(m.kept.filter((x) => R.inTest(x.t) === i), all.filter((x) => R.inTest(x.t) === i)) ?? 0),
      coins: [coins.filter((c) => c.dR > 0).length, coins.length], settings: settings.map((q) => q.dR), agentR: m.agentR, perAgent: m.perAgent, dd: m.dd, ddLuck: lots.dd, ddAll: X.drawdown(all, (x) => x.base), otherCoins: gap(m.keep(oth), oth),
    };
    out[id] = { name: f.name, middle: f.middle, says: f.says, ...s, verdict: R.judgeList(s), bySetting: settings, lists: m.lists };
  }
  return out;
}

export function audit(data, main) {
  const byName = new Map([...main.byStrategy].map(([k, v]) => [k, E.taken(v)])), names = [...byName.keys()], end = Infinity, r = (x) => x.base.r, usual = randomEntries(data, main), day = [dayOf(FROM), dayOf(TO + 7 * DAY) - 1];
  const daily = new Map([...byName].map(([k, v]) => [k, dailyOf(v)])), memo = new Map(), corr = (a, b) => { const k = a < b ? `${a}|${b}` : `${b}|${a}`; if (!memo.has(k)) memo.set(k, R.correlation(daily.get(a), daily.get(b), day)); return memo.get(k); };
  const chance = (a, b) => X.mean([3, 5, 8, 11, 14, 17, 20, 23].flatMap((d) => [d, -d]).map((d) => R.shared(byName.get(a), byName.get(b), d)));
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => { const ab = R.shared(byName.get(a), byName.get(b)), ba = R.shared(byName.get(b), byName.get(a)), small = (ab ?? 0) >= (ba ?? 0) ? a : b; return { a: small, b: small === a ? b : a, corr: corr(a, b), shared: Math.max(ab ?? 0, ba ?? 0) }; }))
    .map((p) => ({ ...p, clone: R.isClone(p.corr, p.shared) })).sort((x, y) => (y.corr ?? -2) - (x.corr ?? -2));
  for (const p of pairs) if (p.clone || p.corr >= 0.5) p.chance = chance(p.a, p.b);
  const rows = names.map((name) => {
    const all = byName.get(name), test = seen(all), since = all.filter((x) => x.t >= regAt.get(name)), excess = (l) => (l.length ? avg(l, (x) => r(x) - usual(x)) : null);
    const periods = [-1, 0, 1, 2].map((i) => { const l = all.filter((x) => R.inTest(x.t) === i); return { n: l.length, r: avg(l, r), excess: excess(l) }; });
    const s = { name, label: shortName(name), n: test.length, r: avg(test, r), bps: avg(test, (x) => x.base.bps), total: sum(test, r), win: 100 * avg(test, (x) => (r(x) > 0 ? 1 : 0)), dd: X.drawdown(test, (x) => x.base), excess: excess(test), range95: X.blockRange(test, r), excess95: X.blockRange(test.map((x) => ({ t: x.t, v: r(x) - usual(x) })), (x) => x.v), longs: test.filter((x) => x.side === "LONG").length,
      whole: { n: all.length, r: avg(all, r), excess: excess(all) }, periods, since: { from: new Date(regAt.get(name)).toISOString().slice(0, 10), n: since.length, r: avg(since, r), total: sum(since, r), range: X.blockRange(since, r, R.EDGE.level) }, sinceExcess: excess(since) };
    const rest = seen(book(main)).filter((x) => x.axis !== name); s.without = avg(rest, r) - avg(seen(book(main)), r); // what the average of all trades would do without it
    s.edge = R.edgeOf(s); s.drag = R.dragOf({ r: s.whole.r, excess: s.whole.excess, periods }); s.cloneOf = pairs.filter((p) => p.clone && p.a === name).map((p) => p.b);
    return s;
  }).sort((a, b) => b.total - a.total);
  // today's core, by the same rule the test used, on everything we have; and the look-alike groups the 0.6 line makes
  const s = statsAt(byName, end), at = (id) => R.keepBy(R.LISTS[id].settings[R.LISTS[id].middle], s, corr), core = at("lean"), plain = at("clones");
  const luck = (list) => { const l = list.map((k) => seen(byName.get(k))).filter((v) => v.length > 1); return { strategies: l.length, separate: R.separate(list, corr), together: R.bestByLuck(l, true), apart: R.bestByLuck(l, false), formula: luckLine(list.map((k) => ({ usds: seen(byName.get(k)).map((x) => 100 * r(x)), rMultiple: contractOfRead(k).rMultiple })), { riskUsd: 100, minTrades: 5, usdText: (v) => `$${Math.round(v)}` }) }; };
  return { rows, pairs: pairs.filter((p) => p.corr >= 0.5 || p.clone), told: pairs.filter((p) => p.corr != null).length, allPairs: pairs.length, medianCorr: pairs.map((p) => p.corr).filter((v) => v != null).sort((a, b) => a - b)[pairs.filter((p) => p.corr != null).length >> 1], core, plain, dropped: names.filter((k) => !core.includes(k)).map((k) => ({ name: k, why: s.find((q) => q.name === k).r < 0 && s.find((q) => q.name === k).n >= 20 ? "lost" : core.filter((c) => (corr(c, k) ?? -1) >= 0.6).map((c) => ({ like: c, corr: corr(c, k) })) })), luck: { all: luck(names), core: luck(core), plain: luck(plain) }, separate: { all: R.separate(names, corr), plain: R.separate(plain, corr), core: R.separate(core, corr) } };
}

/** Afterwards: is it the size of the number, the timing, or the market? */
export function checks(data, main, other, papers) {
  const all = book(main), test = seen(all), out = {}, r = (x) => x.base.r, bps = (x) => x.base.bps;
  const rv = all.map((x) => x.rv).sort((a, b) => a - b), q = (p) => rv[Math.floor(p * (rv.length - 1))];
  const sized = (w) => { const c = R.sameMoney(test, w), unit = avg(test, (x) => x.sl) * 100, f = (k) => ({ r: avg(test, (x) => k(x) * bps(x) / unit), dd: X.drawdown(test.map((x) => ({ t: x.t, v: { r: k(x) * bps(x) / unit, min: x.base.min } })), (y) => y.v) }); return { same: f((x) => c * w(x)), plain: f(w), bigger: 1 / c, range95: X.blockRange(test, (x) => (c * w(x) - 1) * bps(x) / unit) }; };
  out.size = { rv: { p5: q(0.05), p50: q(0.5), p95: q(0.95) }, atOne: { capped: 100 * avg(test, (x) => (R.weightOf(1, x.rv) >= 2 ? 1 : 0)), ...sized((x) => R.weightOf(1, x.rv)) }, equal: sized(() => 1), fixedRisk: sized((x) => 1 / x.sl), lots: null };
  const id = "size: target 0.35%", real = sized((x) => x.res[id].w).same.r, rnd = X.mulberry32(X.SEED), ws = test.map((x) => x.res[id].w), lots = [], dds = [];
  for (let i = 0; i < 500; i++) { const w = [...ws]; for (let j = w.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [w[j], w[k]] = [w[k], w[j]]; } const c = R.sameMoney(test, (x) => x.res[id].w), unit = avg(test, (x) => x.sl) * 100, v = test.map((x, j) => ({ t: x.t, v: { r: c * w[j] * bps(x) / unit, min: x.base.min } })); lots.push(avg(v, (y) => y.v.r)); dds.push(X.drawdown(v, (y) => y.v)); }
  out.size.lots = { dd: sized((x) => x.res[id].w).same.dd, ddMiddle: dds.sort((a, b) => a - b)[250], real, middle: lots.sort((a, b) => a - b)[250], beat: lots.filter((v) => v >= real).length };
  out.hold = { reasons: Object.fromEntries([...Map.groupBy(test, (x) => x.base.reason)].map(([k, v]) => [k, v.length])), over: Object.fromEntries([4, 12, 24, 48, 96, 167.9].map((h) => [h, 100 * avg(test, (x) => (x.base.min / 60 >= h ? 1 : 0))])) };
  const d = `dca: ${R.KNOBS.dca.ships}`, lad = test.map((x) => ({ ...x.res[d], was: r(x), t: x.t }));
  out.dca = { orders: Object.fromEntries([1, 2, 3, 4].map((n) => [n, { n: lad.filter((y) => y.orders === n).length, r: avg(lad.filter((y) => y.orders === n), (y) => y.r), was: avg(lad.filter((y) => y.orders === n), (y) => y.was) }])), used: 100 * avg(lad, (y) => y.used), win: 100 * avg(lad, (y) => (y.r > 0 ? 1 : 0)), wasWin: 100 * avg(test, (x) => (r(x) > 0 ? 1 : 0)), won: avg(lad.filter((y) => y.r > 0), (y) => y.r), lost: avg(lad.filter((y) => y.r <= 0), (y) => y.r), wasWon: avg(test.filter((x) => r(x) > 0), r), wasLost: avg(test.filter((x) => r(x) <= 0), r), reasons: Object.fromEntries([...Map.groupBy(lad, (y) => y.reason)].map(([k, v]) => [k, v.length])) };
  out.sides = Object.fromEntries(Object.entries(R.KNOBS).map(([k, f]) => { const sid = `${k}: ${f.ships || Object.keys(f.settings)[1]}`, rows = test.filter((x) => x.res[sid] && (!f.until || x.t < Date.parse(f.until))), F = footing(rows, sid, k); return [k, { setting: sid.split(": ")[1], ...Object.fromEntries(["LONG", "SHORT"].map((s) => { const l = F.filter((y) => y.x.side === s); return [s, { n: l.length, was: avg(l, (y) => y.was.r), dR: dOf(l) }]; })) }]; }));
  // the shorter lists, two harder ways
  const brief = (s) => Object.fromEntries(Object.entries(s).map(([k, x]) => [k, { pool: x.pool, sizes: x.sizes, was: x.was, r: x.r, dR: x.dR, range95: x.range95, windows: x.windows, dd: x.dd, ddLuck: x.ddLuck, otherCoins: x.otherCoins, lotBeat: x.lotBeat, settings: x.settings, failed: x.verdict.failed.length }]));
  const byName = new Map([...main.byStrategy].map(([k, v]) => [k, E.taken(v)])), best = [...byName].map(([k, v]) => [k, sum(seen(v), r)]).sort((a, b) => b[1] - a[1])[0][0];
  out.lists = { existed: brief(listStudy(main, other, { exist: true })), withoutBest: { left: best, ...brief(listStudy(main, other, { without: [best] })) } };
  // every trade of the unseen weeks, split by whether its strategy's rules were already fixed when it opened
  const fresh = (is) => { const l = test.filter((x) => is(x.t >= regAt.get(x.axis))); return { n: l.length, strategies: new Set(l.map((x) => x.axis)).size, r: avg(l, r), bps: avg(l, bps), total: sum(l, r), excess: avg(l, (x) => r(x) - usual(x)), range95: X.blockRange(l, r), excess95: X.blockRange(l.map((x) => ({ t: x.t, v: r(x) - usual(x) })), (y) => y.v), windows: X.TESTS.map((_, i) => { const w = l.filter((x) => R.inTest(x.t) === i); return { n: w.length, r: avg(w, r) }; }) }; };
  const usual = randomEntries(data, main); out.fresh = { after: fresh((v) => v), before: fresh((v) => !v) };
  // how many separate days a strategy's trades sit on
  out.days = Object.fromEntries([...byName].map(([k, v]) => { const t = seen(v), g = [...Map.groupBy(t, (x) => dayOf(x.t)).values()]; return [k, { n: t.length, days: g.length, bestDay: Math.max(...g.map((d) => sum(d, r))) }]; }));
  // "persistent drag" by luck: every strategy shifted to do exactly as well as a random entry, and to break even; 3-day blocks redrawn inside each stretch, the same days for all
  const marks = [FROM, ...X.TESTS.map(([a]) => Date.parse(a)), TO].map(dayOf), counts = [];
  const sets = [...byName.values()].map((v) => { const m = avg(v, r), e = avg(v, (x) => r(x) - usual(x)); return new Map([...Map.groupBy(v, (x) => dayOf(x.t))].map(([d, l]) => [d, [l.length, sum(l, r) - m * l.length, sum(l, (x) => r(x) - usual(x)) - e * l.length]])); });
  for (let i = 0; i < 1000; i++) {
    const draw = marks.slice(0, -1).map((a, p) => { const n = marks[p + 1] - a, d = []; for (let j = 0; j < n; j += 3) { const at = Math.floor(rnd() * n); for (let q = 0; q < 3 && j + q < n; q++) d.push(a + (at + q) % n); } return d; });
    counts.push(sets.filter((s) => { const ps = draw.map((ds) => ds.reduce((o, d) => { const v = s.get(d); if (v) { o[0] += v[0]; o[1] += v[1]; o[2] += v[2]; } return o; }, [0, 0, 0])), n = sum(ps, (o) => o[0]); return n > 0 && R.dragOf({ r: sum(ps, (o) => o[1]) / n, excess: sum(ps, (o) => o[2]) / n, periods: ps.map((o) => ({ n: o[0], r: o[0] ? o[1] / o[0] : null })) }); }).length);
  }
  counts.sort((a, b) => a - b); out.drags = { middle: counts[500], p5: counts[50], p95: counts[950] };
  const names = [...byName.keys()]; out.subsets = names.flatMap((a) => names.filter((b) => b !== a).map((b) => ({ a, b, shared: R.shared(byName.get(a), byName.get(b)) }))).filter((p) => p.shared >= 0.5).sort((x, y) => y.shared - x.shared);
  // the luck line's formula on the real paper trades (after fees; no funding, no slippage), against redrawing whole days
  if (papers) {
    const own = [...Map.groupBy(papers.filter((p) => p.slPct > 0 && Number.isFinite(p.r)).map((p) => ({ axis: p.axis, t: Date.parse(p.openedAt), base: { r: p.r - 5 / (p.slPct * 100) } })), (x) => x.axis)], rows = own.map(([, v]) => v);
    out.paperLuck = { trades: rows.flat().length, days: new Set(rows.flat().map((x) => dayOf(x.t))).size, formula: luckLine(own.map(([k, v]) => ({ usds: v.map((x) => 100 * r(x)), rMultiple: contractOfRead(k).rMultiple })), { riskUsd: 100, minTrades: 5, usdText: (v) => `$${Math.round(v)}` }), together: Object.fromEntries([1, 2, 3, 5].map((b) => [b, R.bestByLuck(rows, true, { block: b })])), apart: R.bestByLuck(rows, false) };
  }
  return out;
}

if (process.argv[1]?.endsWith("knobStudy.mjs")) {
  const dir = process.argv[2], j = process.argv.indexOf("--json");
  if (!dir) { console.error("usage: knobStudy.mjs <dir> [--count] [--json out.json] [--checks]"); process.exit(1); }
  const data = loadDir(dir), main = signals(data, data.main, null), f = (x, d = 3) => (x == null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(d)}`), rng = (v) => (v ? `[${v.map((q) => f(q)).join(", ")}]` : "—");
  const all = book(main), test = seen(all);
  if (process.argv.includes("--count")) {
    console.log("signals", flat(main).length, "trades", all.length, "unseen", test.length, "left out", JSON.stringify(main.left));
    for (const s of R.allSettings()) { const has = test.filter((x) => x.res[s.id] && (!R.KNOBS[s.knob].until || x.t < Date.parse(R.KNOBS[s.knob].until))); console.log(`  ${s.id.padEnd(66)} ${has.length}`); }
    for (const [k, v] of main.byStrategy) { const t = E.taken(v); console.log(`  ${k.padEnd(32)} all ${String(t.length).padStart(4)}  unseen ${String(seen(t).length).padStart(4)}  since its rules were fixed ${t.filter((x) => x.t >= regAt.get(k)).length}`); }
    process.exit(0);
  }
  const other = signals(data, data.other, data.main), base = { n: test.length, r: avg(test, (x) => x.base.r), bps: avg(test, (x) => x.base.bps), win: 100 * avg(test, (x) => (x.base.r > 0 ? 1 : 0)), dd: X.drawdown(test, (x) => x.base), total: sum(test, (x) => x.base.r) };
  console.log("today", JSON.stringify(base));
  const knobs = knobStudy(main, other), lists = listStudy(main, other), au = audit(data, main);
  for (const x of Object.values(knobs)) {
    console.log(`\n${x.name}: ${x.verdict.pass ? "PASS" : "CUT"}${x.verdict.harmful ? " (harmful)" : ""}  n ${x.n}  today ${f(x.was.r)}R total ${f(x.was.total, 0)} → ${f(x.now.r)}R total ${f(x.now.total, 0)}  gain ${f(x.dMoney)}R (line 1: ${f(x.dR)}) ${rng(x.range)} ${f(x.dBps, 1)}bps  x2 ${f(x.stressR)}  dd ${x.ddBase.toFixed(0)}→${x.dd.toFixed(0)}  agents ${x.agent.was[0]} ${f(x.agent.was[1], 1)} → ${x.agent.now[0]} ${f(x.agent.now[1], 1)}  windows ${x.windows.map((v) => f(v)).join(" ")} (${x.windowN.join("/")})  strategies ${x.strategies.join("/")} coins ${x.coins.join("/")} other coins ${f(x.otherCoins)} (${x.otherN})`);
    console.log(`  used: ${x.picks.map((p) => p.id).join(" | ")}\n  failed: ${x.verdict.failed.join("; ") || "nothing"}`);
    for (const b of x.bySetting) console.log(`    ${b.name.padEnd(52)} before ${f(b.train)} unseen ${f(b.dR)} ${rng(b.range95)} ${f(b.dBps, 1)}bps  r ${f(b.r)} total ${f(b.total, 0)} win ${b.win.toFixed(0)}% dd ${b.dd.toFixed(0)} agents ${f(b.agentR, 1)} (${b.agentN}) changed ${b.changed.toFixed(0)}% hold ${b.hold.toFixed(0)}h`);
  }
  for (const x of Object.values(lists)) {
    console.log(`\n${x.name} (${x.middle}): ${x.verdict.pass ? "PASS" : "CUT"}  keeps ${x.sizes.join("/")} of ${x.of}, ${x.kept}/${x.n} trades  ${f(x.was)}→${f(x.r)}R  gain ${f(x.dR)} ${rng(x.range)} ${f(x.dBps, 1)}bps x2 ${f(x.stressR)}  windows ${x.windows.map((v) => f(v)).join(" ")} coins ${x.coins.join("/")} per agent ${x.perAgent.map((v) => f(v, 2)).join("→")}  dd ${x.dd.toFixed(0)} by lot ${x.ddLuck.toFixed(0)} all ${x.ddAll.toFixed(0)} other coins ${f(x.otherCoins)}\n  failed: ${x.verdict.failed.join("; ") || "nothing"}`);
    for (const b of x.bySetting) console.log(`    ${b.name.padEnd(12)} keeps ${b.sizes.join("/")} gain ${f(b.dR)} ${rng(b.range95)} ${f(b.dBps, 1)}bps dd ${b.dd.toFixed(0)} per agent ${f(b.agentR, 2)}`);
  }
  console.log("\nstrategy: unseen n, R, total, excess over a random entry, dd | whole | periods | since fixed");
  for (const s of au.rows) console.log(`  ${s.name.padEnd(30)} ${String(s.n).padStart(4)} ${f(s.r).padStart(7)} ${f(s.total, 1).padStart(7)} ex ${f(s.excess).padStart(7)} ${rng(s.excess95)} dd ${s.dd.toFixed(0)} | ${s.whole.n} ${f(s.whole.r)} ex ${f(s.whole.excess)} | ${s.periods.map((p) => `${f(p.r, 2)}(${p.n})`).join(" ")} | ${s.since.from} n ${s.since.n} ${f(s.since.r)} ${rng(s.since.range)} ex ${f(s.sinceExcess)}${s.edge ? " EDGE" : ""}${s.drag ? " DRAG" : ""}${s.cloneOf.length ? ` CLONE OF ${s.cloneOf.join(", ")}` : ""}`);
  console.log(`\npairs ${au.allPairs}, told ${au.told}, median corr ${f(au.medianCorr, 2)}`); for (const p of au.pairs) console.log(`  ${p.a} ~ ${p.b}  corr ${f(p.corr, 2)}  shares ${(100 * p.shared).toFixed(0)}% (chance ${(100 * p.chance).toFixed(0)}%)${p.clone ? "  CLONE" : ""}`);
  console.log("\ncore", au.core.length, au.core.join(", "), "\nlook-alikes dropped", au.plain.length, "\ndropped", JSON.stringify(au.dropped), "\nseparate", JSON.stringify(au.separate), "\nluck", JSON.stringify(au.luck));
  const after = process.argv.includes("--checks") ? checks(data, main, other, existsSync(join(dir, "papers.json")) ? JSON.parse(readFileSync(join(dir, "papers.json"), "utf8")) : null) : null;
  if (after) console.log("\nchecks", JSON.stringify(after, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v), 1));
  const story = existsSync(join(dir, "story.json")) ? JSON.parse(readFileSync(join(dir, "story.json"), "utf8")) : null;
  const proof = story && { at: story.builtAt, luck: story.luck, rows: story.board.rows.map((b) => ({ name: b.axis, closed: b.closed, usd: b.sort?.all ?? null })) };
  if (j > 0) writeFileSync(process.argv[j + 1], `${JSON.stringify({ made: new Date().toISOString().slice(0, 10), slip: data.slip, left: main.left, today: base, knobs, lists, audit: au, after, proof }, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v), 1)}\n`);
}
