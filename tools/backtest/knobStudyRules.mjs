// The rules of the sizing / hold / DCA study and the strategy audit (docs/research/knobs-and-strategy-audit-2026-12-27.md). Pure, no I/O.
// Offline only: no worker, screen or agent imports this file (knobStudy.test.mjs), and nothing here can place an order or stop a strategy.
// Costs, windows, redraws and random numbers are the exit study's own (exitStudyRules.mjs).
import { dcaUnitMargin, volScaledCapital } from "../../workers/nexus-agent-exec/logic.mjs";
import { dcaStopPct } from "../../workers/nexus-agent-exec/backstop.mjs";
import { TESTS, BLOCK_DAYS, DRAWS, SEED, FEE_BPS, MIN_TRADES, mulberry32, mean, inTest } from "./exitStudyRules.mjs";

/** The same level as the entry-filter study, whatever the number of ideas here: 99.5%. */
export const LEVEL = 1 - 0.05 / 11;

// ── Part 1: the knobs ───────────────────────────────────────────────────────────────────────────────────────────────
const ladder = (n, step) => Object.freeze({ maxSafetyOrders: n, safetyOrderStepPct: step, safetyOrderStepScale: 1.2, safetyOrderVolumeScale: 1.5 });
/**
 * Every setting, fixed before a single result was read. `ships` = the one the app switches on; it is the one judged. Without it the setting is
 * chosen walk-forward. `until` = the last entries whose longest hold is over.
 */
export const KNOBS = Object.freeze({
  size: { name: "Vol-target size", settings: { "target 0.25%": { target: 0.25 }, "target 0.35%": { target: 0.35 }, "target 0.5%": { target: 0.5 } } },
  holdShort: { name: "Hold for hours (4 to 12h)", settings: { "4h, the app’s default": { hold: 4 }, "8h": { hold: 8 }, "12h, the app’s presets": { hold: 12 } } },
  holdTight: { name: "Hold for days (1 to 4 days)", settings: { "24h": { hold: 24 }, "48h": { hold: 48 }, "96h": { hold: 96 } } },
  holdLong: { name: "Hold for longer (10 or 14 days)", until: "2026-12-13", settings: { "240h": { hold: 240 }, "336h, the app’s maximum": { hold: 336 } } },
  dca: { name: "DCA / safety orders", ships: "3 orders, first at 1.5%, as the app switches it on", settings: {
    "3 orders, first at 1.5%, as the app switches it on": { dca: ladder(3, 1.5) }, "1 order at 1.5%": { dca: ladder(1, 1.5) }, "3 orders, first at 2.5%": { dca: ladder(3, 2.5) } } },
});
export const allSettings = () => Object.entries(KNOBS).flatMap(([knob, f]) => Object.entries(f.settings).map(([setting, x]) => ({ knob, setting, id: `${knob}: ${setting}`, x })));
/** The house hold in hours. A strategy with a shorter one of its own is only ever cut shorter, never held longer. */
export const HOUSE_HOLD_H = 168;
export const holdOf = (hours, own) => (own === HOUSE_HOLD_H || hours < own ? hours : own);
/** How much bigger or smaller the agent would trade: its own rule on its own number, 0.4× to 2×. */
export const weightOf = (target, rv) => volScaledCapital(1e6, rv, target) / 1e6;

/** The ladder's planned loss per $1 of the whole ladder: every order filled at its level, then closed at its final stop. This is its 1R. */
export function ladderRisk(dca, slPct, long) {
  const s = long ? -1 : 1, out = 1 + (s * dcaStopPct({ dca, slPercent: slPct, direction: long ? "LONG" : "SHORT" })) / 100;
  return ladderOf(dca, long).reduce((sum, o) => sum + o.usd * -s * (o.at - out) / o.at, 0);
}
/** The orders of a ladder worth $1 in all: { usd, at } with `at` = the price as a share of the first entry. */
export function ladderOf(dca, long) {
  const unit = dcaUnitMargin(1, dca), out = [{ usd: unit, at: 1 }];
  let dev = 0;
  for (let k = 1; k <= dca.maxSafetyOrders; k++) { dev += dca.safetyOrderStepPct * dca.safetyOrderStepScale ** (k - 1); out.push({ usd: unit * dca.safetyOrderVolumeScale ** k, at: 1 + ((long ? -1 : 1) * dev) / 100 }); }
  return out;
}
/**
 * One trade as a DCA ladder, the way the engine runs it (nexus-agent-exec, `pos.dca`): once a minute, at that minute's close, in this order:
 * target off the blended entry, time limit, next order (one a minute), and the stop only once every order is in.
 * @returns {null | { fills: { usd: number, px: number, min: number }[], exit: number, min: number, reason: string }}
 */
export function walkLadder(closes, entry, long, { slPct, tpPct, holdMin, dca }) {
  const orders = ladderOf(dca, long), dir = long ? 1 : -1, fills = [{ usd: orders[0].usd, px: entry, min: 0 }];
  let usd = orders[0].usd, qty = usd / entry;
  for (let m = 0; m < closes.length; m++) {
    const c = closes[m];
    if (!Number.isFinite(c)) continue;
    const pnl = dir * (c / (usd / qty) - 1) * 100, end = (reason) => ({ fills, exit: c, min: m + 1, reason });
    if (pnl >= tpPct) return end("TP");
    if (m + 1 >= holdMin) return end("TIMEOUT");
    const next = orders[fills.length];
    if (next && dir * (c - entry * next.at) <= 0) { fills.push({ usd: next.usd, px: c, min: m + 1 }); usd += next.usd; qty += next.usd / c; continue; }
    if (!next && pnl <= -slPct) return end("SL");
  }
  return null;
}
/** What a ladder paid: P&L per $1 of the whole ladder, in bps, after fees, slippage and funding on what was really bought. `used` = the share bought. */
export function ladderNet(w, long, { slip, fundingBps, fee = FEE_BPS, stress = 1 }) {
  const cost = (fee + slip) * stress, dir = long ? 1 : -1, end = fundingBps(w.min);
  let bps = 0, used = 0;
  for (const f of w.fills) { bps += f.usd * (dir * (w.exit / f.px - 1) * 1e4 - 2 * cost - (end - (f.min >= 30 ? fundingBps(f.min) : 0))); used += f.usd; }
  return { bps, used };
}

/** Put two ways of trading on the same money: `w(x)` = dollars traded per $1 of today's trade. 1 = the scale that makes both trade the same dollars in all. */
export const sameMoney = (rows, w) => rows.length / rows.reduce((s, x) => s + w(x), 0);

/** Walk-forward: per test window the setting that did best on trades already closed under every setting. `gainOf(rows, id)` = average R gained. */
export function chooser(rows, ids, gainOf) {
  return TESTS.map(([a]) => {
    const past = rows.filter((x) => Math.max(x.base.min, ...ids.map((i) => x.res[i].min)) * 6e4 + x.t < Date.parse(a));
    return ids.reduce((b, id) => { const v = gainOf(past, id); return !b || v > b.v ? { id, v, n: past.length } : b; }, null);
  });
}
/** One strategy's signals → the ones an agent with one trade at a time takes, when each trade lasts as long as `minOf` says. */
export function oneAtATime(rows, minOf) {
  let free = 0; const out = [];
  for (const x of rows) if (x.t >= free) { free = x.t + minOf(x) * 6e4; out.push(x); }
  return out;
}

const pct = (LEVEL * 100).toFixed(1);
const verdict = (checks, range95) => { const failed = checks.filter(([, ok]) => !ok).map(([name]) => name); return { pass: failed.length === 0, checks, failed, harmful: !!range95 && range95[1] < 0 }; };
/** The bar for a knob: the entry study's nine lines. Its line 8 compared with skipping trades by lot; a knob skips none, so it is the plain drawdown. */
export const judge = (s) => verdict([
  ["Better per trade, in R and in bps", s.dR > 0 && s.dBps > 0],
  [`The whole ${pct}% range is above zero`, !!s.range && s.range[0] > 0],
  ["Still better at double fees and slippage", s.stressR > 0 && s.stressBps > 0],
  ["Better in at least 2 of the 3 test windows", s.windows.filter((v) => v > 0).length >= 2],
  ["Better on more than half the strategies and half the coins", s.strategies[0] * 2 > s.strategies[1] && s.coins[0] * 2 > s.coins[1]],
  ["Every setting of the idea is better, not just one", s.settings.every((v) => v > 0)],
  ["More R in total, for agents that hold one trade at a time", s.agentR > 0],
  ["No deeper drawdown", s.dd <= s.ddBase],
  ["Better on the 8 coins the strategies weren’t picked on", s.otherCoins > 0],
], s.range95);
/** The same bar for a shorter list of strategies. A list skips whole strategies, so line 5 asks the coins, and 7 and 8 split the same money over fewer agents. */
export const judgeList = (s) => verdict([
  ["The strategies it keeps do better than all of them, in R and in bps", s.dR > 0 && s.dBps > 0],
  [`The whole ${pct}% range is above zero`, !!s.range && s.range[0] > 0],
  ["Still better at double fees and slippage", s.stressR > 0 && s.stressBps > 0],
  ["Better in at least 2 of the 3 test windows", s.windows.filter((v) => v > 0).length >= 2],
  ["Better on more than half the coins", s.coins[0] * 2 > s.coins[1]],
  ["Every setting of the idea is better, not just one", s.settings.every((v) => v > 0)],
  ["More R per agent, for agents that hold one trade at a time", s.agentR > 0],
  ["No deeper drawdown than as many strategies picked by lot, on the same money", s.dd <= s.ddLuck],
  ["Better on the 8 coins the strategies weren’t picked on", s.otherCoins > 0],
], s.range95);

// ── Part 2: the strategies ──────────────────────────────────────────────────────────────────────────────────────────
/** Two strategies move together when their daily results do: at least this many days since both had started, and this many trades each. */
export const MIN_DAYS = 20, MIN_BOTH = 10;
export function correlation(a, b, days) {
  const from = Math.max(a.first, b.first, days[0]), list = []; for (let d = from; d <= days[1]; d++) list.push([a.daily.get(d) || 0, b.daily.get(d) || 0]);
  if (list.length < MIN_DAYS || a.n < MIN_BOTH || b.n < MIN_BOTH) return null;
  const ma = mean(list.map((x) => x[0])), mb = mean(list.map((x) => x[1]));
  let ab = 0, aa = 0, bb = 0; for (const [x, y] of list) { ab += (x - ma) * (y - mb); aa += (x - ma) ** 2; bb += (y - mb) ** 2; }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : null;
}
/** The share of A's trades that B took too: same coin, same side, entered within 4 hours. `shift` = B moved by whole days, for what chance alone gives. */
export const SAME_H = 4;
export function shared(a, b, shift = 0) {
  if (!a.length) return null;
  const at = Map.groupBy(b, (x) => x.coin + x.side), w = SAME_H * 36e5;
  return a.filter((x) => (at.get(x.coin + x.side) || []).some((y) => Math.abs(y.t + shift * 864e5 - x.t) <= w)).length / a.length;
}
/** A is a clone of B: their days move together AND at least half of A's trades are B's too. */
export const CLONE = Object.freeze({ corr: 0.7, shared: 0.5 });
export const isClone = (corr, share) => corr != null && corr >= CLONE.corr && share != null && share >= CLONE.shared;
/** How many separate strategies N strategies are worth, from how they move together (1 = all one bet, N = all separate). */
export function separate(names, corrOf) { let s = 0; for (const a of names) for (const b of names) { const c = a === b ? 1 : corrOf(a, b) ?? 0; s += c * c; } return names.length ** 2 / s; }

/** The three ways to shorten the list. Each decides at the start of a test window, from trades already closed. */
export const LISTS = Object.freeze({
  clones: { name: "Drop look-alikes", settings: { "0.5": { corr: 0.5 }, "0.6": { corr: 0.6 }, "0.7": { corr: 0.7 } }, middle: "0.6", says: "keep the older strategy when two move together this much or more" },
  losers: { name: "Drop losers", settings: { "10 trades": { min: 10 }, "20 trades": { min: 20 }, "30 trades": { min: 30 } }, middle: "20 trades", says: "drop a strategy that lost money so far, once it has this many trades" },
  lean: { name: "Lean core", settings: { "0.5": { corr: 0.5, min: 20 }, "0.6": { corr: 0.6, min: 20 }, "0.7": { corr: 0.7, min: 20 } }, middle: "0.6", says: "drop losers first, then keep the best of any that move together" },
});
/**
 * The names a rule keeps. `s` = [{ name, registeredAt, n, r }] on past trades, r = average R; corrOf(a, b) on past days, null = can't be told.
 * A strategy with too few trades to call is kept: no record is not a bad one.
 */
export function keepBy(rule, s, corrOf) {
  const losing = (x) => rule.min && x.n >= rule.min && x.r < 0;
  const order = s.filter((x) => !losing(x)).sort((a, b) => (rule.min ? (b.r ?? -Infinity) - (a.r ?? -Infinity) : a.registeredAt - b.registeredAt) || (a.name < b.name ? -1 : 1)), kept = [];
  for (const x of order) if (!rule.corr || !kept.some((k) => (corrOf(k.name, x.name) ?? -1) >= rule.corr)) kept.push(x);
  return kept.map((x) => x.name);
}

/** The words a strategy gets. Fixed before any result; a strategy can be a drag and a clone at once. */
export const EDGE = Object.freeze({ min: 30, level: 1 - 0.05 / 34 }), DRAG = Object.freeze({ periods: 3, min: 5 });
/** `since` = { n, r, range } on trades after the strategy's rules were fixed; `excess` = R above a random entry on the same coin and side; periods = [{ n, r }]. */
export function edgeOf({ since, sinceExcess }) { return since.n >= EDGE.min && since.r > 0 && !!since.range && since.range[0] > 0 && sinceExcess > 0; }
export function dragOf({ r, excess, periods }) { return r < 0 && excess < 0 && periods.filter((p) => p.n >= DRAG.min && p.r < 0).length >= DRAG.periods; }

/**
 * The best of many strategies by luck alone. Every strategy's trades are shifted to average zero, whole 3-day blocks are redrawn, the best total kept.
 * `together` = one draw of days for all (strategies that share trades win and lose together); false = each its own days, as /proof's line assumes.
 */
export function bestByLuck(list, together, { draws = 2000, seed = SEED, block = BLOCK_DAYS } = {}) {
  const day = (x) => Math.floor(x.t / 864e5), all = list.flat().map(day), from = Math.min(...all), n = Math.max(...all) - from + 1;
  const sums = list.map((rows) => { const m = mean(rows.map((x) => x.base.r)), s = new Float64Array(n); for (const x of rows) s[day(x) - from] += x.base.r - m; return s; });
  const rnd = mulberry32(seed), out = [], pick = () => { const d = []; for (let j = 0; j < n; j += block) { const at = Math.floor(rnd() * n); for (let q = 0; q < block && j + q < n; q++) d.push((at + q) % n); } return d; };
  const real = Math.max(...list.map((rows) => rows.reduce((s, x) => s + x.base.r, 0)));
  for (let i = 0; i < draws; i++) { let days = together ? pick() : null, best = -Infinity; for (const s of sums) { const d = days || pick(); let v = 0; for (const k of d) v += s[k]; best = Math.max(best, v); } out.push(best); }
  out.sort((a, b) => a - b);
  return { typical: out[draws >> 1], real, chance: out.filter((v) => v >= real).length / draws };
}
/** The running total's deepest fall when each trade counts `weightOf(x)`. */
export function weightedDrawdown(rows, weightOf) {
  let sum = 0, top = 0, dd = 0;
  for (const x of [...rows].sort((a, b) => a.t + a.base.min * 6e4 - b.t - b.base.min * 6e4)) { sum += x.base.r * weightOf(x); top = Math.max(top, sum); dd = Math.max(dd, top - sum); }
  return dd;
}
export { DRAWS, MIN_TRADES, inTest };
