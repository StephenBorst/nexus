// The entry-filter study's rules (docs/research/entry-filters-2026-12-27.md): the same strategies and the same exit, one thing changed,
// which signals are taken. Pure, no I/O. Offline only: no worker, screen or agent imports this file, and nothing here can place an order.
// Costs, windows, redraws and random numbers are the exit study's own (exitStudyRules.mjs).
import { atrPct } from "../../workers/nexus-agent-brain/logic.mjs";
import { TESTS, MIN_TRADES, BLOCK_DAYS, DRAWS, SEED, mulberry32, mean, drawdown, inTest } from "./exitStudyRules.mjs";

const H = 3_600_000;

/** Strategies that bet against a move that already happened: the ones the app's own hints are about ("fades only in dislocation"). */
export const FADES = Object.freeze(["rsi_reset_deep", "level_reclaim", "level_reclaim_tight", "quiet_reclaim", "oi_div_reversal", "oi_div_reversal_4h", "oi_div_reversal_4h_long",
  "relative_reversal", "range_z_fade", "liquidation_flush_absorb", "sfp_oi_trap", "oi_flush_snap", "session_fade", "session_fade_short", "session_fade_up_normal", "basis_relative_fade"]);

const against = (label, side) => (label === "RISK_OFF" && side === "LONG") || (label === "RISK_ON" && side === "SHORT");
const outside = (from, to) => (s) => s.hour < from || s.hour >= to;
/**
 * Every setting, fixed before a single result was read. A setting says whether a signal is TAKEN. A missing input never blocks one, as in the app.
 * s = { side, hour (UTC), tape: 0-100 | null, wallets: { side, count } | null, atr: % | null, day: $ traded on Orderly in 24h | null }
 * `ships` = the setting the app has today; it is the one judged. Without it (the trader types a number) the setting is chosen walk-forward.
 */
export const IDEAS = Object.freeze({
  tape: { name: "Market Tape filter", ships: "as in the app (60 / 42)", settings: {
    "as in the app (60 / 42)": (s) => s.tape == null || !against(tapeLabel(s.tape, 60, 42), s.side),
    "stronger tape only (65 / 37)": (s) => s.tape == null || !against(tapeLabel(s.tape, 65, 37), s.side),
    "strongest tape only (70 / 32)": (s) => s.tape == null || !against(tapeLabel(s.tape, 70, 32), s.side) } },
  wallets: { name: "Smart-money filter", ships: "as in the app (3+ against)", settings: {
    "as in the app (3+ against)": (s) => !(s.wallets && s.wallets.count >= 3 && s.wallets.side !== s.side),
    "5+ against": (s) => !(s.wallets && s.wallets.count >= 5 && s.wallets.side !== s.side),
    "8+ against": (s) => !(s.wallets && s.wallets.count >= 8 && s.wallets.side !== s.side) } },
  asia: { name: "Skip Asia hours", ships: "00–08 UTC, as in the app", settings: {
    "00–08 UTC, as in the app": outside(0, 8), "00–07 UTC": outside(0, 7), "00–09 UTC": outside(0, 9) } },
  europe: { name: "Skip Europe hours", ships: "08–15 UTC, as in the app", settings: {
    "08–15 UTC, as in the app": outside(8, 15), "07–15 UTC": outside(7, 15), "08–14 UTC": outside(8, 14) } },
  us: { name: "Skip US hours", ships: "15–24 UTC, as in the app", settings: {
    "15–24 UTC, as in the app": outside(15, 24), "14–24 UTC": outside(14, 24), "16–24 UTC": outside(16, 24) } },
  volMin: { name: "Only when it moves (minimum ATR)", settings: {
    "ATR 0.7% or more, the app’s hint": (s) => s.atr == null || s.atr >= 0.7, "ATR 1% or more": (s) => s.atr == null || s.atr >= 1, "ATR 1.3% or more": (s) => s.atr == null || s.atr >= 1.3 } },
  volMax: { name: "Only when it’s calm (maximum ATR)", settings: {
    "ATR 0.7% or less": (s) => s.atr == null || s.atr <= 0.7, "ATR 1% or less": (s) => s.atr == null || s.atr <= 1, "ATR 1.3% or less": (s) => s.atr == null || s.atr <= 1.3 } },
  volume: { name: "Only coins with enough traded on Orderly", settings: {
    "$10,000 in 24h (today’s live rule)": (s) => s.day == null || s.day >= 1e4, "$100,000 in 24h": (s) => s.day == null || s.day >= 1e5, "$1,000,000 in 24h": (s) => s.day == null || s.day >= 1e6 } },
});
/** What gets judged: every idea on every strategy, and the three the app's hints pin on fades, on the fades alone. */
export const TESTED = Object.freeze([...Object.keys(IDEAS).map((idea) => ({ id: idea, idea, fades: false })), ...["asia", "volMin", "volMax"].map((idea) => ({ id: `${idea}:fades`, idea, fades: true }))]);
export const LEVEL = 1 - 0.05 / TESTED.length;
export const allSettings = () => Object.entries(IDEAS).flatMap(([idea, f]) => Object.entries(f.settings).map(([setting, takes]) => ({ idea, setting, id: `${idea}: ${setting}`, takes })));
export const tapeLabel = (score, on = 60, off = 42) => (score >= on ? "RISK_ON" : score >= off ? "NEUTRAL" : "RISK_OFF");

/**
 * The Market Tape label as the app worked it out while this study ran (2026-12-27), copied here unchanged. The app's own (computeRegime,
 * nexus-agent-brain logic.mjs) stopped counting markets nobody traded that same day, after the results were in: the page's numbers belong to
 * this version, and re-running the study must give them again. The corrected label is judged in that page's addendum (`--corrected-tape`).
 */
export function studiedRegime(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const chg = (m) => {
    const o = parseFloat(m["24h_open"]); const c = parseFloat(m["24h_close"]);
    if (!o || !c) return 0;
    const p = ((c - o) / o) * 100;
    return Math.abs(p) > 50 ? 0 : p;
  };
  const changes = rows.map(chg), breadth = (changes.filter((c) => c > 0).length / changes.length) * 100;
  const btc = rows.find((m) => m.symbol === "PERP_BTC_USDC"), btcChg = btc ? chg(btc) : 0;
  const fundings = rows.map((m) => parseFloat(m.last_funding_rate)).filter((f) => !isNaN(f));
  const fundSkew = fundings.length ? (fundings.filter((f) => f > 0).length / fundings.length) * 100 : 50;
  const score = Math.round(breadth * 0.5 + Math.max(0, Math.min(100, 50 + btcChg * 6)) * 0.4 + (100 - Math.abs(fundSkew - 50) * 2) * 0.1);
  return { score, label: tapeLabel(score) };
}

// ── What the app would have known at a past moment ──────────────────────────────────────────────────────────────────
/**
 * The app's tape score at any past moment, from hourly bars. Orderly's 24h fields come from trades: the open is the first trade inside the 24
 * hours, the close the last one, and a market nobody traded didn't move (checked against live readings, 2026-12-27).
 * markets = { SYMBOL: { t, o, c, a, funding } }, a = dollars traded in the bar
 * `regime` = the rule that turns the rows into a score: the one studied, or the app's corrected one. Both read the same rows.
 */
export function tapeSeries(markets, regime = studiedRegime) {
  const list = Object.entries(markets).map(([symbol, m]) => ({ symbol, m, at: new Map(m.t.map((t, i) => [t, i])) })), memo = new Map();
  return (ms) => {
    const h = Math.floor(ms / H) * H;
    if (!memo.has(h)) {
      const rows = [];
      for (const { symbol, m, at } of list) {
        const end = at.get(h - H); if (end === undefined) continue; // not listed then
        let first = -1, last = -1, rate = NaN;
        for (let i = end; i >= 0 && m.t[i] >= h - 24 * H; i--) if (m.a[i] > 0) { first = i; if (last < 0) last = i; }
        for (const [t, r] of m.funding) { if (t > ms) break; rate = r; }
        // in the window's first bar the first trade is its open; in a later one the bar opens on an older quote, so its close is nearer
        rows.push(last < 0 ? { symbol, "24h_open": 1, "24h_close": 1, "24h_amount": 0, last_funding_rate: rate } : { symbol, "24h_open": m.t[first] === h - 24 * H ? m.o[first] : m.c[first], "24h_close": m.c[last], "24h_amount": m.a[last], last_funding_rate: rate });
      }
      memo.set(h, regime(rows)?.score ?? null);
    }
    return memo.get(h);
  };
}
/** The tracked wallets' lean the agent would have read: the last hourly row, gone after an hour as in the app (routes-smart.mjs, a one-hour life). */
export const WALLETS_LIFE = H;
export function walletsAt(hist, ms) {
  let row = null;
  for (const r of hist) { if (r.t > ms) break; row = r; }
  return row && ms - row.t <= WALLETS_LIFE ? { side: row.side, count: Math.max(row.long, row.short) } : null;
}
/** ATR% as the agent reads it: Orderly's hourly bars, the one still forming included. `forming` = the hour so far as moves from its open (o = 1). */
export function atrAt(bars, ms, forming) {
  const h = Math.floor(ms / H) * H, i = bars.at.get(h);
  if (i === undefined || i < 14) return null;
  const o = bars.o[i], rows = [];
  for (let k = i - 14; k < i; k++) rows.push({ o: bars.o[k], h: bars.h[k], l: bars.l[k], c: bars.c[k] });
  rows.push({ o, h: o * forming.h, l: o * forming.l, c: o * forming.c });
  return atrPct(rows);
}
/** Dollars traded on Orderly over the 24 closed hours before `ms`. */
export function dayAt(bars, ms) {
  const i = bars.at.get(Math.floor(ms / H) * H);
  if (i === undefined || i < 24) return null;
  let s = 0; for (let k = i - 24; k < i; k++) s += bars.a[k];
  return s;
}

// ── Taking the signals ──────────────────────────────────────────────────────────────────────────────────────────────
/** One strategy's signals in time order → the ones traded. One open trade a coin (`slot` = "coin") or one in all, as our agents trade ("agent"). */
export function taken(signals, takes = () => true, slot = "coin") {
  const free = new Map(), out = [];
  for (const s of signals) {
    const key = slot === "coin" ? s.coin : "";
    if (s.t < (free.get(key) || 0) || !takes(s)) continue; // a skipped signal leaves the place free for the next one
    free.set(key, s.t + s.base.min * 6e4);
    out.push(s);
  }
  return out;
}

// ── Reading the results ─────────────────────────────────────────────────────────────────────────────────────────────
/** The range the difference of two averages could sit in (kept − all), whole 3-day blocks redrawn for both at once. */
export function blockRangeOf(kept, all, valueOf, level = 0.95, { draws = DRAWS, seed = SEED, block = BLOCK_DAYS } = {}) {
  const days = new Map(), add = (rows, at) => { for (const x of rows) { const d = Math.floor(x.t / 864e5), s = days.get(d) || [0, 0, 0, 0]; s[at] += valueOf(x); s[at + 1]++; days.set(d, s); } };
  add(kept, 0); add(all, 2);
  if (days.size < 2 * block || !kept.length) return null;
  const from = Math.min(...days.keys()), n = Math.max(...days.keys()) - from + 1, list = Array.from({ length: n }, (_, i) => days.get(from + i) || [0, 0, 0, 0]);
  const rnd = mulberry32(seed), out = [];
  for (let i = 0; i < draws; i++) {
    let a = 0, b = 0, c = 0, e = 0;
    for (let j = 0; j < n; j += block) { const at = Math.floor(rnd() * n); for (let q = 0; q < block && j + q < n; q++) { const d = list[(at + q) % n]; a += d[0]; b += d[1]; c += d[2]; e += d[3]; } }
    if (b && e) out.push(a / b - c / e);
  }
  out.sort((x, y) => x - y);
  const q = (x) => out[Math.min(out.length - 1, Math.max(0, Math.floor(x * out.length)))];
  return [q((1 - level) / 2), q((1 + level) / 2)];
}
/** Fewer trades always means a smaller drawdown. So the fair yardstick: skipping the same number of trades by lot, the middle of 500 tries. */
export function luckyDrawdown(all, keep, { draws = 500, seed = SEED } = {}) {
  const rnd = mulberry32(seed), out = [];
  for (let i = 0; i < draws; i++) {
    let need = Math.min(keep, all.length), left = all.length; const pick = [];
    for (const x of all) { if (rnd() * left < need) { pick.push(x); need--; } left--; }
    out.push(drawdown(pick, (x) => x.base));
  }
  return out.sort((a, b) => a - b)[draws >> 1];
}
/** Walk-forward: per test window the setting whose kept trades beat all trades by most, on what had closed before it. Under 100 kept = not a choice. */
export const MIN_KEPT = 100;
export function chooser(all, paths, ids) {
  return TESTS.map(([a]) => {
    const past = (rows) => rows.filter((x) => x.t + x.base.min * 6e4 < Date.parse(a)), base = mean(past(all).map((x) => x.base.r));
    return ids.reduce((b, id) => { const k = past(paths.get(id)); if (k.length < MIN_KEPT) return b; const v = mean(k.map((x) => x.base.r)) - base; return !b || v > b.v ? { id, v, n: k.length } : b; }, null) || { id: ids[0], v: null, n: 0 };
  });
}
/** A strategy or a coin counts only where the filter did something: 20+ trades, at least 5 skipped and 5 kept. */
export const MIN_SKIPPED = 5;
export const touched = (all, kept) => { const k = new Set(kept), skipped = all.filter((x) => !k.has(x)).length; return all.length >= MIN_TRADES && kept.length >= MIN_SKIPPED && skipped >= MIN_SKIPPED; };

/** The bar, all of it or nothing. Written down before any result (the page's "The bar"). */
export function judge(s) {
  const checks = [
    ["The trades it keeps do better than all trades, in R and in bps", s.dR > 0 && s.dBps > 0],
    [`The whole ${(LEVEL * 100).toFixed(1)}% range is above zero`, !!s.range && s.range[0] > 0],
    ["Still better at double fees and slippage", s.stressR > 0 && s.stressBps > 0],
    ["Better in at least 2 of the 3 test windows", s.windows.filter((v) => v > 0).length >= 2],
    ["Better on more than half the strategies and half the coins it touches", s.strategies[0] * 2 > s.strategies[1] && s.coins[0] * 2 > s.coins[1]],
    ["Every setting of the idea is better, not just one", s.settings.every((v) => v > 0)],
    ["More R in total, for agents that hold one trade at a time", s.agentR > 0],
    ["No deeper drawdown than skipping as many trades by lot", s.dd <= s.ddLuck],
    ["Better on the 8 coins the strategies weren’t picked on", s.otherCoins > 0],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  return { pass: failed.length === 0, checks, failed, harmful: !!s.range95 && s.range95[1] < 0 };
}
export { inTest };
