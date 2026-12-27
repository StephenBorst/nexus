// The sizing / hold / DCA study and the strategy audit: the knobs are the engine's own, nothing sees the future, and it is wired to nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { nextSafetyOrder, blendAvg, computePnl, dcaUnitMargin } from "../../workers/nexus-agent-exec/logic.mjs";
import * as X from "./exitStudyRules.mjs";
import * as R from "./knobStudyRules.mjs";

const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`), DAY = 864e5, T0 = Date.parse(X.TESTS[0][0]);
const APP = R.KNOBS.dca.settings[R.KNOBS.dca.ships].dca;

/** The engine's own once-a-minute steps for a DCA position (nexus-agent-exec/index.js, `pos.dca`), on its own functions. */
function engine(closes, entry, long, { slPct, tpPct, holdMin, dca }) {
  const cap = 1000, first = dcaUnitMargin(cap, dca), pos = { direction: long ? "LONG" : "SHORT", base_entry_price: entry, avg_entry: entry, total_qty: first / entry, filled_safety_orders: 0 }, fills = [{ usd: first / cap, px: entry, min: 0 }];
  for (let m = 0; m < closes.length; m++) {
    const c = closes[m], { pnlPct } = computePnl(pos.direction, pos.avg_entry, c, pos.total_qty), end = (reason) => ({ fills, exit: c, min: m + 1, reason });
    if (pnlPct >= tpPct) return end("TP");
    if (m + 1 >= holdMin) return end("TIMEOUT");
    const so = nextSafetyOrder(pos, c, cap, dca);
    if (so.shouldAdd) { const b = blendAvg(pos.total_qty, pos.avg_entry, so.soMargin / c, c); pos.total_qty = b.newQty; pos.avg_entry = b.newAvg; pos.filled_safety_orders++; fills.push({ usd: so.soMargin / cap, px: c, min: m + 1 }); continue; }
    if (pos.filled_safety_orders >= dca.maxSafetyOrders && pnlPct <= -slPct) return end("SL");
  }
  return null;
}

test("a ladder is walked exactly as the engine runs one, on 1,500 made-up trades", () => {
  const rnd = X.mulberry32(11), reasons = {};
  for (let k = 0; k < 1500; k++) {
    const long = rnd() < 0.5, entry = 50 + rnd() * 100, closes = []; let p = entry; for (let i = 0; i < 900; i++) { p *= 1 + (rnd() - 0.5) * 0.012; closes.push(p); }
    const o = { slPct: 1 + rnd() * 4, tpPct: 1.5 + rnd() * 6, holdMin: 300 + Math.floor(rnd() * 700), dca: Object.values(R.KNOBS.dca.settings)[k % 3].dca };
    const mine = R.walkLadder(closes, entry, long, o), real = engine(closes, entry, long, o);
    if (!real) { assert.equal(mine, null); continue; }
    assert.deepEqual([mine.reason, mine.min, mine.exit, mine.fills.length], [real.reason, real.min, real.exit, real.fills.length]);
    mine.fills.forEach((f, i) => { near(f.usd, real.fills[i].usd); assert.equal(f.px, real.fills[i].px); assert.equal(f.min, real.fills[i].min); });
    reasons[mine.reason + mine.fills.length] = (reasons[mine.reason + mine.fills.length] || 0) + 1;
  }
  for (const r of ["TP1", "TP4", "SL4", "SL2", "TIMEOUT3"]) assert.ok(reasons[r] > 10, JSON.stringify(reasons));
});

test("a ladder's money: the whole ladder is $1, its 1R is its planned loss, every order pays its own costs and funding", () => {
  near(R.ladderOf(APP, true).reduce((s, o) => s + o.usd, 0), 1); near(R.ladderRisk(APP, 2.5, true), 0.025, 1e-12); near(R.ladderRisk(APP, 2.5, false), 0.025, 1e-12);
  assert.ok(R.ladderRisk(APP, 0.5, true) > 0.005, "a stop nearer than the last order waits for that order");
  const w = { fills: [{ usd: 0.25, px: 100, min: 0 }, { usd: 0.5, px: 90, min: 120 }], exit: 99, min: 600, reason: "TP" }, y = R.ladderNet(w, true, { slip: 1, fundingBps: (m) => m / 60 });
  near(y.used, 0.75); near(y.bps, 0.25 * (-100 - 7 - 10) + 0.5 * (1000 - 7 - 8)); near(R.ladderNet(w, true, { slip: 1, fundingBps: () => 0, stress: 2 }).bps, 0.25 * (-100 - 14) + 0.5 * (1000 - 14));
});

test("the size is the agent's own, and same money means the same dollars in all", () => {
  assert.deepEqual([R.weightOf(0.35, 0.35), R.weightOf(0.35, 0.7), R.weightOf(0.35, 5), R.weightOf(1, 0.37), R.weightOf(0.35, null)], [1, 0.5, 0.4, 2, 1]);
  const rows = [1, 2, 0.5].map((w) => ({ w })), c = R.sameMoney(rows, (x) => x.w); near(rows.reduce((s, x) => s + c * x.w, 0), 3);
});

test("a hold is only ever longer for the house's 7 days", () => {
  assert.deepEqual([R.holdOf(4, 168), R.holdOf(336, 168), R.holdOf(4, 24), R.holdOf(48, 24), R.holdOf(336, 24)], [4, 336, 4, 24, 24]);
});

const tr = (t, r, o = {}) => ({ t, coin: "BTC", side: "LONG", ...o, base: { r, bps: r * 100, min: 60, x2: { r, bps: r * 100 } } });
test("choosing a setting or a list never reads a trade that wasn't closed yet", () => {
  const rows = [tr(T0 - 10 * DAY, 0), tr(T0 - 30 * 6e4, 0)].map((x, i) => ({ ...x, res: { a: { min: 60, r: i ? 9 : 0 }, b: { min: 60, r: i ? 0 : 1 } } })), gain = (l, id) => X.mean(l.map((x) => x.res[id].r));
  const p = R.chooser(rows, ["a", "b"], gain); assert.deepEqual([p[0].id, p[0].n, p[1].id, p[1].n], ["b", 1, "a", 2], "the open one counts only from the next window");
  assert.deepEqual(R.oneAtATime([tr(0, 1), tr(30 * 6e4, 1), tr(60 * 6e4, 1)], (x) => x.base.min).map((x) => x.t), [0, 60 * 6e4]);
});

test("lists: look-alikes keep the older one and never read a result; losers need a record; the core keeps the best of a pair", () => {
  const s = [{ name: "old", registeredAt: 1, n: 50, r: -0.2 }, { name: "twin", registeredAt: 2, n: 50, r: 0.5 }, { name: "new", registeredAt: 3, n: 5, r: -3 }, { name: "ok", registeredAt: 4, n: 25, r: 0.1 }, { name: "ok2", registeredAt: 5, n: 25, r: 0.4 }];
  const corr = (a, b) => ({ "old|twin": 0.8, "ok|ok2": 0.65 })[[a, b].sort().join("|")] ?? null;
  assert.deepEqual(R.keepBy({ corr: 0.6 }, s, corr), ["old", "new", "ok"]); assert.deepEqual(R.keepBy({ corr: 0.6 }, s.map((x) => ({ ...x, r: -x.r })), corr), ["old", "new", "ok"]);
  assert.deepEqual(R.keepBy({ min: 20 }, s, corr), ["twin", "ok2", "ok", "new"]); assert.deepEqual(R.keepBy({ min: 20, corr: 0.6 }, s, corr), ["twin", "ok2", "new"]); assert.deepEqual(R.keepBy({ min: 20, corr: 0.7 }, s, corr), ["twin", "ok2", "ok", "new"]);
});

test("together, shared, separate: copies count as one, strangers as many", () => {
  const mk = (seed, from = 0) => { const rnd = X.mulberry32(seed), daily = new Map(); for (let d = from; d < 60; d++) daily.set(d, rnd() - 0.5); return { n: 40, first: from, daily }; };
  const a = mk(1), b = mk(2), minus = { ...a, daily: new Map([...a.daily].map(([d, v]) => [d, -v])) };
  near(R.correlation(a, a, [0, 59]), 1); near(R.correlation(a, minus, [0, 59]), -1); assert.ok(Math.abs(R.correlation(a, b, [0, 59])) < 0.4);
  assert.equal(R.correlation(a, mk(3, 45), [0, 59]), null, "15 days together is too few"); assert.equal(R.correlation(a, { ...b, n: 4 }, [0, 59]), null);
  near(R.separate(["x", "y", "z"], () => 1), 1); near(R.separate(["x", "y", "z"], () => 0), 3);
  const t = (h, coin = "BTC", side = "LONG") => tr(h * 36e5, 0, { coin, side }), A = [t(0), t(10), t(20, "ETH"), t(30)], B = [t(3), t(15), t(20), t(30, "BTC", "SHORT")];
  near(R.shared(A, B), 0.25); near(R.shared(A, A), 1); assert.equal(R.shared([], A), null); assert.equal(R.isClone(0.9, 0.4), false); assert.equal(R.isClone(null, 1), false); assert.equal(R.isClone(0.7, 0.5), true);
});

test("the words: an edge needs its own unseen trades, a drag has to lose again and again", () => {
  const since = { n: 40, r: 0.3, range: [0.01, 0.6] }; assert.equal(R.edgeOf({ since, sinceExcess: 0.1 }), true);
  for (const o of [{ since: { ...since, n: 29 } }, { since: { ...since, range: null } }, { since: { ...since, range: [-0.01, 1] } }, { sinceExcess: 0 }]) assert.equal(R.edgeOf({ since, sinceExcess: 0.1, ...o }), false);
  const p = (...r) => r.map((v) => ({ n: 9, r: v })); assert.equal(R.dragOf({ r: -0.1, excess: -0.1, periods: p(-1, -1, 1, -1) }), true);
  assert.equal(R.dragOf({ r: -0.1, excess: 0.1, periods: p(-1, -1, -1, -1) }), false, "random did worse"); assert.equal(R.dragOf({ r: -0.1, excess: -0.1, periods: p(-1, 1, 1, -1) }), false); assert.equal(R.dragOf({ r: -0.1, excess: -0.1, periods: [...p(-1, -1), { n: 4, r: -1 }, { n: 0, r: null }] }), false);
});

test("the best by luck: copies on the same days are one try, on their own days they are ten", () => {
  const rnd = X.mulberry32(5), one = Array.from({ length: 36 }, (_, d) => tr(T0 + d * DAY, rnd() < 0.4 ? 1.5 : -1)), ten = Array(10).fill(one);
  const alone = R.bestByLuck([one], true), together = R.bestByLuck(ten, true), apart = R.bestByLuck(ten, false);
  near(together.typical, alone.typical); assert.ok(Math.abs(alone.typical) < 3); assert.ok(apart.typical > together.typical + 5, `${apart.typical} ${together.typical}`); near(apart.real, one.reduce((s, x) => s + x.base.r, 0));
});

test("the bar: nine lines each, all or nothing, at the entry study's own level", async () => {
  const { LEVEL } = await import("./entryStudyRules.mjs"); assert.equal(R.LEVEL, LEVEL);
  const good = { dR: 1, dBps: 1, range: [0.1, 1], range95: [0.2, 1], stressR: 1, stressBps: 1, windows: [1, -1, 1], strategies: [2, 3], coins: [2, 3], settings: [1, 1], agentR: 1, dd: 5, ddBase: 5, ddLuck: 5, otherCoins: 1 };
  for (const judge of [R.judge, R.judgeList]) {
    assert.equal(judge(good).pass, true); assert.equal(judge(good).checks.length, 9);
    for (const bad of [{ dBps: 0 }, { range: [0, 1] }, { range: null }, { stressR: 0 }, { windows: [1, -1, -1] }, { coins: [1, 2] }, { settings: [1, 0] }, { agentR: 0 }, { dd: 5.1 }, { otherCoins: 0 }]) assert.equal(judge({ ...good, ...bad }).failed.length, 1, JSON.stringify(bad));
    assert.equal(judge({ ...good, range95: [-1, -0.1] }).harmful, true);
  }
});

test("offline: no app, worker or Function file imports this study", () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" ? [] : e.isDirectory() ? walk(join(d, e.name)) : /\.(mjs|js|ts|tsx|jsx)$/.test(e.name) ? [join(d, e.name)] : []));
  for (const root of ["app", "workers", "functions"]) for (const f of walk(new URL(`../../${root}`, import.meta.url).pathname)) assert.ok(!readFileSync(f, "utf8").includes("knobStudy"), f);
});

test("the page: its rules are the ones committed before any result, and its answers are the saved numbers'", () => {
  const at = (f) => readFileSync(new URL(`../../docs/research/knobs-and-strategy-audit-2026-12-27.${f}`, import.meta.url), "utf8");
  const [rules, results] = at("md").split("\n## Results"), saved = JSON.parse(at("json")), lines = (v) => v.checks.flatMap(([, ok], i) => (ok ? [] : [i + 1])).join(", ");
  assert.equal(createHash("sha256").update(rules).digest("hex"), "296525c243cfa1a94c95f149681cd5a2c3e7ca964fd56ecd6c8f1d96997de58b");
  const before = JSON.parse(readFileSync(new URL("../../docs/research/entry-filters-2026-12-27.json", import.meta.url), "utf8"));
  for (const k of ["n", "r", "bps", "win", "dd"]) near(saved.today[k], before.bases.all[k], 1e-5); // the entry study's own trades
  assert.deepEqual(Object.keys(saved.knobs), Object.keys(R.KNOBS)); assert.deepEqual(Object.keys(saved.lists), Object.keys(R.LISTS));
  for (const [set, judge] of [[saved.knobs, R.judge], [saved.lists, R.judgeList]]) for (const x of Object.values(set)) {
    const again = judge(x); // the bar, asked again of the saved numbers
    assert.equal(again.pass, false, x.name); assert.deepEqual([again.failed, again.harmful], [x.verdict.failed, x.verdict.harmful], x.name);
    const row = results.split("\n").find((l) => l.startsWith(`| ${x.name} |`)); assert.ok(row?.includes(`${again.failed.length} of 9 failed`) && row.includes(again.harmful ? "**Cut, harmful**" : "**Cut**"), x.name);
    assert.ok(results.includes(`**${x.name}:** ${lines(again)}`) || results.includes(`${x.name} ${lines(again)}`), x.name);
  }
  assert.equal(saved.audit.rows.length, 34); assert.ok(results.includes("Not one strategy meets the four conditions"));
  for (const s of saved.audit.rows) {
    assert.equal(R.edgeOf(s), false, s.name); assert.equal(R.dragOf({ r: s.whole.r, excess: s.whole.excess, periods: s.periods }), s.drag);
    const row = results.split("\n").find((l) => l.startsWith(`| ${s.label} | ${s.n} on `)); assert.ok(row, s.label); assert.equal(row.includes("| Drag |"), s.drag); assert.equal(row.includes("| Clone of "), s.cloneOf.length > 0); assert.equal(row.endsWith("| yes |"), saved.audit.core.includes(s.name));
  }
  const list = results.split("### The lean core as of today")[1].split("**This is a list to test")[0]; // the list a later check will read
  assert.deepEqual(saved.audit.core.map((k) => saved.audit.rows.find((s) => s.name === k).label).filter((l) => !list.includes(l)), []); assert.equal(list.split(" ·").length, 16); assert.equal(saved.audit.core.length, 16);
  const { after, before: hind } = saved.after.fresh; assert.equal(after.n + hind.n, saved.today.n); near(after.total + hind.total, saved.today.total, 1e-3); assert.ok(results.includes("| Rules already fixed | 2,130 (29 strategies) | −0.007 |") && results.includes("| Rules written later | 1,215 (22 strategies) | +0.187 |"));
});

test("the audit covers every strategy registered by then, except the one already stopped", () => {
  const saved = JSON.parse(readFileSync(new URL("../../docs/research/knobs-and-strategy-audit-2026-12-27.json", import.meta.url), "utf8"));
  assert.deepEqual(saved.audit.rows.map((s) => s.name).sort(), REGISTERED_READS.filter((x) => x.registeredAt < "2026-12-27" && x.axis !== "xs_regime_momo").map((x) => x.axis).sort());
});
