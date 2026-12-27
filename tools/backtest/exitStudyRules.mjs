// The exit study's rules (docs/research/exit-benchmarks-2026-12-27.md): the same entries, one thing changed, the way out. Pure, no I/O.
// Offline only: no worker, screen or agent imports this file (exitStudy.test.mjs), and nothing here can place an order.
//
// A trade is walked on 1-minute bars, in R (1R = its own stop distance). Two kinds of order, as they really behave:
//   the engine's own exits look at the price ONCE a minute (the bar's close) and close at market there, past the level or not;
//   an order resting at Orderly works all the time: it fills AT its level inside the minute.
// Inside one minute nobody knows the order of the high and the low, so the one against the trade always comes first.

/** Every setting, fixed before a single result was read. Distances are for the house exit (target 1.5R); a strategy with its own target
 *  has them scaled by target ÷ 1.5. `rest`: "limit" = post-only at the target, "trigger" = Orderly's take-profit, closes at market. */
export const HOUSE_TARGET_R = 1.5;
export const FAMILIES = Object.freeze({
  rest: { name: "Target resting at Orderly", settings: {
    "limit order": { rest: "limit" }, "take-profit trigger": { rest: "trigger" } } },
  breakeven: { name: "Stop to break-even (after fees)", settings: {
    "at +0.75R": { be: 0.75 }, "at +1R": { be: 1 }, "at +1.25R": { be: 1.25 } } },
  trail: { name: "Orderly's own trailing stop", settings: {
    "1R behind from entry, target kept": { trail: { from: 0, dist: 1 } }, "1R behind from entry, no target": { trail: { from: 0, dist: 1 }, target: null },
    "1R behind from +1R, no target": { trail: { from: 1, dist: 1 }, target: null }, "0.5R behind from +1R, no target": { trail: { from: 1, dist: 0.5 }, target: null } } },
  scale: { name: "Half off early", settings: {
    "half at +0.75R, rest at target": { half: 0.75 }, "half at +1R, rest at target, stop to break-even": { half: 1, be: 1 },
    "half at +1R, rest at 2.5R, stop to break-even": { half: 1, be: 1, target: 2.5 }, "half at +1R, rest trails 1R behind to 4R": { half: 1, trail: { from: 1, dist: 1 }, target: 4 } } },
  flat: { name: "Close a trade going nowhere", settings: {
    "after 4h": { flatH: 4 }, "after 8h": { flatH: 8 }, "after 12h": { flatH: 12 } } },
  flip: { name: "Close when the strategy signals the other way", settings: { "on the opposite signal": { flip: true } } },
});
export const FLAT_BAND_R = 0.35;
/** Break-even = the price that pays back both taker fees, as everywhere in the app (forkExit.mjs FORK_BE_BUFFER_PCT). */
export const BE_PCT = 0.05;
/** A resting limit fills only once the price trades this far THROUGH it: touching isn't filling. */
export const THROUGH_BPS = 1;
/** Orderly takes a trailing distance of 0.1% to 5%. */
export const TRAIL_PCT = Object.freeze([0.1, 5]);
export const FEE_BPS = 2.5; // taker, each side. A resting limit that fills pays 0.

export const allSettings = () => Object.entries(FAMILIES).flatMap(([family, f]) => Object.entries(f.settings).map(([setting, x]) => ({ family, setting, id: `${family}: ${setting}`, x })));

/** One setting on one trade's contract. {} = the exit the strategy trades today. */
export function planOf(x, contract, slPct) {
  const k = contract.rMultiple / HOUSE_TARGET_R, at = (v) => (v == null ? 0 : v * k);
  const clamp = (r) => Math.min(Math.max(r, TRAIL_PCT[0] / slPct), TRAIL_PCT[1] / slPct);
  return {
    slPct, holdMin: contract.maxHoldH * 60, target: x.target === null ? Infinity : x.target ? x.target * k : contract.rMultiple,
    rest: x.rest || null, be: at(x.be), beLevel: BE_PCT / slPct, half: at(x.half),
    trail: x.trail ? { from: at(x.trail.from), dist: clamp(at(x.trail.dist)) } : null,
    flatMin: x.flatH ? x.flatH * 60 : 0, flip: x.flip === true,
  };
}

/**
 * Walk one trade. `bars` = { o, h, l, c } typed arrays of prices, one a minute from the entry; bar 0 opens at the entry price.
 * @param {{ o: Float64Array, h: Float64Array, l: Float64Array, c: Float64Array }} bars
 * @param {boolean} long @param {ReturnType<typeof planOf>} p @param {{ through?: number, flipMin?: number|null, trailOnClose?: boolean }} [opt]
 * @returns {null | { parts: { size: number, r: number, min: number, taker: boolean }[], reason: string, min: number }} null = the bars end first
 */
export function walk(bars, long, p, { through = THROUGH_BPS, flipMin = null, trailOnClose = false } = {}) {
  const entry = bars.o[0], k = (long ? 1 : -1) * 100 / (entry * p.slPct), n = bars.c.length;
  const touch = p.target + (p.rest === "limit" ? through / 100 / p.slPct : 0);
  const parts = [];
  let left = 1, armed = false, halfDone = p.half === 0, best = -Infinity;
  const end = (r, m, reason, taker = true) => { parts.push({ size: left, r, min: m + 1, taker }); return { parts, reason, min: m + 1 }; };
  for (let m = 0; m < n; m++) {
    const c = (bars.c[m] - entry) * k;
    if (!Number.isFinite(c)) continue; // a minute nobody recorded: the engine saw nothing
    const open = (bars.o[m] - entry) * k, up = ((long ? bars.h[m] : bars.l[m]) - entry) * k, down = ((long ? bars.l[m] : bars.h[m]) - entry) * k;
    // 1) what rests at Orderly, the move against us first
    if (p.trail && !trailOnClose) {
      const on = (level, from) => end(Math.min(level, from), m, "TRAIL");
      if (p.trail.from === 0 && best === -Infinity) best = 0;
      if (best > -Infinity && best >= p.trail.from && down <= best - p.trail.dist) return on(best - p.trail.dist, open);
      if (up >= p.trail.from && up > best) {
        best = up;
        if (c <= best - p.trail.dist) return on(best - p.trail.dist, Infinity); // new high and back again inside the minute
      }
    }
    if (p.rest && up >= touch) return end(p.rest === "limit" ? p.target : Math.max(p.target, open), m, "TP", p.rest !== "limit");
    // 2) what the engine does once a minute, in its own order (nexus-agent-exec/logic.mjs evaluateExit)
    const held = m + 1;
    if (p.flip && flipMin != null && held >= flipMin) return end(c, m, "FLIP");
    if (p.be > 0 && c >= p.be) armed = true;
    if (armed && c <= p.beLevel) return end(c, m, "BE");
    if (c <= -1) return end(c, m, "SL");
    if (held >= p.holdMin) return end(c, m, "TIMEOUT");
    if (held === p.flatMin && Math.abs(c) <= FLAT_BAND_R) return end(c, m, "FLAT");
    if (p.trail && trailOnClose) { if (c >= p.trail.from || best > -Infinity) best = Math.max(best, c); if (best >= p.trail.from && c <= best - p.trail.dist) return end(c, m, "TRAIL"); }
    if (!halfDone && c >= p.half) { parts.push({ size: 0.5, r: c, min: held, taker: true }); left = 0.5; halfDone = true; }
    if (!p.rest && c >= p.target) return end(c, m, "TP");
  }
  return null;
}

/** What a walk paid: net bps and R after fees, slippage and funding. `slip` = bps a market order loses to the book, `fundingBps(min)` = paid until then. */
export function netOf(w, slPct, { slip, fundingBps, fee = FEE_BPS, stress = 1 }) {
  const cost = (fee + slip) * stress;
  let bps = -cost, hold = 0;
  for (const x of w.parts) {
    bps += x.size * (x.r * slPct * 100 - (x.taker ? cost : 0) - fundingBps(x.min));
    hold += x.size * x.min / 60;
  }
  return { bps, r: bps / (slPct * 100), hold, reason: w.reason, min: w.min };
}

// ── Reading the results ─────────────────────────────────────────────────────────────────────────────────────────────
export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const BLOCK_DAYS = 3, DRAWS = 10_000, SEED = 20261227;
/** The range a mean could sit in, by redrawing whole 3-day blocks of trades: signals of one day, and days next to each other, move together. */
export function blockRange(rows, valueOf, level = 0.95, { draws = DRAWS, seed = SEED, block = BLOCK_DAYS } = {}) {
  const days = new Map();
  for (const x of rows) { const d = Math.floor(x.t / 864e5), s = days.get(d) || [0, 0]; s[0] += valueOf(x); s[1]++; days.set(d, s); }
  if (days.size < 2 * block) return null;
  const from = Math.min(...days.keys()), n = Math.max(...days.keys()) - from + 1, all = Array.from({ length: n }, (_, i) => days.get(from + i) || [0, 0]);
  const rnd = mulberry32(seed), out = [];
  for (let i = 0; i < draws; i++) {
    let s = 0, k = 0;
    for (let j = 0; j < n; j += block) { const at = Math.floor(rnd() * n); for (let q = 0; q < block && j + q < n; q++) { const d = all[(at + q) % n]; s += d[0]; k += d[1]; } }
    if (k) out.push(s / k);
  }
  out.sort((a, b) => a - b);
  const q = (x) => out[Math.min(out.length - 1, Math.max(0, Math.floor(x * out.length)))];
  return [q((1 - level) / 2), q((1 + level) / 2)];
}
/** The deepest fall of the running total, in R, trades booked as they close. */
export function drawdown(rows, resOf) {
  let sum = 0, top = 0, dd = 0;
  for (const x of [...rows].sort((a, b) => a.t + resOf(a).min * 6e4 - b.t - resOf(b).min * 6e4)) { sum += resOf(x).r; top = Math.max(top, sum); dd = Math.max(dd, top - sum); }
  return dd;
}

/** Walk-forward: the settings are chosen on trades already closed when a test window opens, then used on that window only. */
export const FROM = "2026-10-17", TESTS = Object.freeze([["2026-11-14", "2026-11-26"], ["2026-11-26", "2026-12-08"], ["2026-12-08", "2026-12-20"]]);
export const LEVEL = 1 - 0.05 / Object.keys(FAMILIES).length; // six ideas tried, so each needs more than the usual 95%
export const MIN_TRADES = 20;
export const inTest = (t) => TESTS.findIndex(([a, b]) => t >= Date.parse(a) && t < Date.parse(b));
/** Per test window: the family's setting with the best average R gain on what had closed before it, under every setting. */
export function chooser(rows, family) {
  const ids = Object.keys(FAMILIES[family].settings).map((s) => `${family}: ${s}`);
  return TESTS.map(([a]) => {
    const past = rows.filter((x) => Math.max(x.base.min, ...ids.map((i) => x.res[i].min)) * 6e4 + x.t < Date.parse(a));
    return ids.reduce((b, i) => { const v = mean(past.map((x) => x.res[i].r - x.base.r)); return !b || v > b.v ? { id: i, v, n: past.length } : b; }, null);
  });
}

/** The bar, all of it or nothing. Written down before any result (the page's "The bar"). */
export function judge(s) {
  const checks = [
    ["Better on unseen trades, in R and in bps", s.dR > 0 && s.dBps > 0],
    [`The whole ${(LEVEL * 100).toFixed(1)}% range is above zero`, !!s.range && s.range[0] > 0],
    ["Still better at double fees and slippage", s.stressR > 0 && s.stressBps > 0],
    ["Better in at least 2 of the 3 test windows", s.windows.filter((v) => v > 0).length >= 2],
    ["Better on more than half the strategies and half the coins", s.strategies[0] * 2 > s.strategies[1] && s.coins[0] * 2 > s.coins[1]],
    ["Every setting of the idea is better, not just one", s.settings.every((v) => v > 0)],
    ["No deeper drawdown", s.dd <= s.ddBase],
    ["Better on the 8 coins the strategies weren’t picked on", s.otherCoins > 0],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  return { pass: failed.length === 0, checks, failed };
}
