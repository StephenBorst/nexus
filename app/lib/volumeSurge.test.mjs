// Volume surges (volumeSurge.mjs). Run: node --test app/lib/volumeSurge.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  BAR_MS, SLOTS, SURGE_GROUPS, SURGE_COINS, SURGE_LINE, SURGE_JOIN_MS, IMPULSE_ATR, RVOL_PCT, BASELINE_DAYS,
  slotOf, surgeLines, evaluateBar, mergeSurges, surgeId, macroNear, etClock, surgeView, shadowReport, groupOf,
  TRACK_15M, TRACK_1H, SURGE_TRACKS, slotsOf,
} from "./volumeSurge.mjs";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-04T14:00:00Z") + 60_000; // the 13:45 bar closed a minute ago

/** Seeded 15-minute tape: volume follows the time of day (a US-session hump) with noise; price a small walk. */
function tape({ days = 21, end = NOW, seed = 7, base = 100, last = null } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const bars = [];
  const first = Math.floor((end - days * DAY) / BAR_MS) * BAR_MS;
  let c = 100;
  for (let t = first; t + BAR_MS <= end; t += BAR_MS) {
    const slot = slotOf(t), hump = slot >= 54 && slot < 80 ? 3 : 1;
    const o = c; c = c * (1 + (rnd() - 0.5) * 0.002);
    const h = Math.max(o, c) * (1 + rnd() * 0.0005), l = Math.min(o, c) * (1 - rnd() * 0.0005);
    bars.push({ t, o, h, l, c, v: base * hump * (0.6 + rnd() * 0.8) });
  }
  if (last) { const b = bars[bars.length - 1], p = bars[bars.length - 2]; Object.assign(b, last(b, p)); }
  return bars;
}
const spike = (volX, movePct) => (b, p) => {
  const c = p.c * (1 + movePct / 100);
  return { c, o: p.c, h: Math.max(p.c, c) * 1.0001, l: Math.min(p.c, c) * 0.9999, v: b.v * volX };
};

test("the universe: fixed groups, stable ids, every allowlisted market in exactly one group", () => {
  assert.deepEqual(SURGE_GROUPS.map((g) => [g.id, g.name, [...g.coins]]), [
    ["metals", "Metals", ["XAU", "XAG"]], ["us-equity", "US equity", ["NVDA", "NAS100", "SPX500"]], ["crypto-majors", "Crypto majors", ["BTC", "ETH", "SOL"]],
  ]);
  assert.equal(new Set(SURGE_COINS).size, SURGE_COINS.length);
  assert.equal(groupOf("xag").id, "metals");
  assert.equal(groupOf("DOGE"), null, "off the allowlist = no group, no event");
  assert.equal(SLOTS, 96);
  assert.equal(RVOL_PCT, 99);
  assert.equal(IMPULSE_ATR, 1.5);
  assert.equal(BASELINE_DAYS, 20);
});

test("lines: each slot's own 20-day median, the 99th-percentile RVOL; too little history = no line", () => {
  const lines = surgeLines(tape(), { now: NOW });
  assert.ok(lines);
  assert.ok(lines.slots[60] > lines.slots[10] * 2, "the US-session slot's median is its own, not the day's");
  assert.ok(lines.rvolLine > 1.2 && lines.rvolLine < 2.5, `p99 RVOL on a calm tape: ${lines.rvolLine}`);
  assert.equal(surgeLines(tape({ days: 5 }), { now: NOW }), null, "5 days: slots short of 10 samples, no line");
});

test("threshold gating: fires only when RVOL ≥ the market's own line AND the move ≥ 1.5× its 15m ATR", () => {
  const lines = surgeLines(tape(), { now: NOW });
  const both = evaluateBar(lines, tape({ last: spike(8, 0.6) }), { now: NOW });
  assert.equal(both.fired, true);
  assert.equal(both.t, Date.parse("2026-12-04T13:45:00Z"));
  assert.ok(both.rvol >= lines.rvolLine && both.impulse >= 1.5);
  const volOnly = evaluateBar(lines, tape({ last: spike(8, 0.0001) }), { now: NOW });
  assert.equal(volOnly.fired, false, "volume without a move doesn't fire");
  const moveOnly = evaluateBar(lines, tape({ last: spike(1, 0.6) }), { now: NOW });
  assert.equal(moveOnly.fired, false, "a move on normal volume doesn't fire");
  const justUnder = evaluateBar(lines, tape({ last: (b, p) => ({ ...spike(1, 0.6)(b, p), v: lines.slots[slotOf(b.t)] * lines.rvolLine * 0.99 }) }), { now: NOW });
  assert.equal(justUnder.fired, false, "1% under the line = quiet");
  const justOver = evaluateBar(lines, tape({ last: (b, p) => ({ ...spike(1, 0.6)(b, p), v: lines.slots[slotOf(b.t)] * lines.rvolLine }) }), { now: NOW });
  assert.equal(justOver.fired, true, "on the line = fires");
});

test("only CLOSED bars, and nothing fires on a missing number", () => {
  const lines = surgeLines(tape(), { now: NOW });
  const bars = tape({ last: spike(8, 0.6) });
  const open = [...bars, { t: Date.parse("2026-12-04T14:00:00Z"), o: 1, h: 999, l: 1, c: 999, v: 1e9 }];
  assert.equal(evaluateBar(lines, open, { now: NOW }).t, Date.parse("2026-12-04T13:45:00Z"), "the bar still open is never read");
  assert.equal(evaluateBar(null, bars, { now: NOW }).why, "no baseline");
  assert.equal(evaluateBar(lines, bars.filter((_, i) => i !== bars.length - 2), { now: NOW }).why, "previous bar missing");
  assert.equal(evaluateBar(lines, bars.slice(-5), { now: NOW }).why, "ATR window incomplete");
  assert.equal(evaluateBar(lines, [], { now: NOW }).fired, false);
});

const T0 = Date.parse("2026-12-04T13:30:00Z");
const hit = (coin, t, rvol = 6, movePct = 1.2, impulse = 2) => ({ coin, t, rvol, movePct, impulse });

test("stable grouped ids: one event per group, the same id on every run; a bar read three times counts once", () => {
  assert.equal(surgeId("metals", T0), "surge-metals-20261204-1330");
  const a = mergeSurges(null, [hit("XAU", T0, 4), hit("XAG", T0, 6.4), hit("BTC", T0)], { now: T0 + BAR_MS + 60e3 });
  assert.deepEqual(a.created.sort(), ["surge-crypto-majors-20261204-1330", "surge-metals-20261204-1330"]);
  assert.deepEqual(Object.keys(a.state.events.find((e) => e.group === "metals").members).sort(), ["XAG", "XAU"]);
  // The same bar on the next two runs: nothing new, nothing updated.
  const b = mergeSurges(a.state, [hit("XAU", T0, 4), hit("XAG", T0, 6.4)], { now: T0 + BAR_MS + 6 * 60e3 });
  assert.deepEqual([b.created, b.updated], [[], []]);
  assert.equal(b.state.events.length, 2);
});

test("lifecycle in place: a firing bar within 30 min joins the event (biggest reading kept), later = a new event", () => {
  const a = mergeSurges(null, [hit("XAU", T0, 4)], { now: T0 }).state;
  const b = mergeSurges(a, [hit("XAU", T0 + BAR_MS, 9), hit("XAG", T0 + 2 * BAR_MS, 3)], { now: T0 + 3 * BAR_MS });
  assert.deepEqual(b.updated, ["surge-metals-20261204-1330"]);
  const e = b.state.events[0];
  assert.equal(e.last, T0 + 2 * BAR_MS);
  assert.equal(e.members.XAU.rvol, 9, "the member keeps its biggest RVOL");
  const c = mergeSurges(b.state, [hit("XAU", T0 + 2 * BAR_MS + SURGE_JOIN_MS + BAR_MS)], { now: T0 + 6 * BAR_MS });
  assert.equal(c.created.length, 1, "more than 30 min after the last firing bar = a new event");
  assert.equal(c.state.events.length, 2);
  // Events older than 8 days drop off the log.
  const d = mergeSurges(c.state, [], { now: T0 + 9 * DAY });
  assert.equal(d.state.events.length, 0);
  assert.equal(mergeSurges(null, [hit("DOGE", T0)], { now: T0 }).created.length, 0, "off the allowlist = nothing");
});

test("macro-window tagging: within 30 min either side of the first bar, neutral words, ET by the daylight rule", () => {
  const ev = { first: Date.parse("2026-12-04T13:45:00Z") };
  const nfp = { at: Date.parse("2026-12-04T13:30:00Z"), title: "Non-Farm Employment Change" };
  assert.deepEqual(macroNear(ev, [nfp]), nfp);
  assert.equal(macroNear(ev, [{ ...nfp, at: ev.first - 31 * 60e3 }]), null, "31 minutes = no note");
  assert.equal(macroNear(ev, [{ ...nfp, at: ev.first + 30 * 60e3 }]).title, nfp.title, "a release 30 min after counts too");
  assert.equal(macroNear(ev, null), null);
  assert.equal(etClock(nfp.at), "08:30 ET", "winter: UTC−5");
  assert.equal(etClock(Date.parse("2026-07-15T12:30:00Z")), "08:30 ET", "summer: UTC−4");
  assert.equal(etClock(Date.parse("2026-12-09T19:00:00Z")), "14:00 ET");
});

test("the row in words: the template, the lead = biggest RVOL, every row stamped, no verdict words, no colour words", () => {
  const e = mergeSurges(null, [hit("XAU", T0, 4.1, 1.9, 2.3), hit("XAG", T0, 6.4, 2.8, 3.1)], { now: T0 }).state.events[0];
  const v = surgeView(e, { macro: [{ at: T0, title: "CPI m/m", kind: "MACRO" }], now: T0 + BAR_MS });
  assert.equal(v.title, "VOLUME SURGE · XAG-PERP & XAU-PERP — +2.8% · 6.4x normal 15m volume");
  assert.deepEqual(v.lines, ["XAG-PERP +2.8% · 6.4x normal 15m volume · 3.1x its 15m ATR", "XAU-PERP +1.9% · 4.1x normal 15m volume · 2.3x its 15m ATR"]);
  assert.equal(v.macro, "within 30m of 08:30 ET macro release (CPI m/m)");
  assert.equal(v.line, SURGE_LINE);
  assert.equal(SURGE_LINE, "A measured surge, not a read.");
  assert.equal(v.status, "OPEN");
  assert.equal(surgeView(e, { now: T0 + 2 * DAY }).status, "CLOSED");
  const down = surgeView(mergeSurges(null, [hit("NVDA", T0, 12, -3.04), hit("NAS100", T0, 5, -1), hit("SPX500", T0, 4, -0.8)], { now: T0 }).state.events[0], { now: T0 });
  assert.equal(down.title, "VOLUME SURGE · NVDA-PERP, NAS100-PERP & SPX500-PERP — −3.0% · 12x normal 15m volume");
  const words = JSON.stringify([v, down]).toLowerCase();
  for (const w of ["breakout", "breakdown", "rotation", "bullish", "bearish", "buy", "sell", "signal", "edge", "green", "red", "pump", "dump"]) {
    assert.ok(!new RegExp(`\\b${w}\\b`).test(words), `no "${w}"`);
  }
});

test("the shadow week: rows per UTC day from the start, days over 3 named, done after 7 days", () => {
  const start = Date.parse("2026-12-04T15:00:00Z");
  const ev = (iso) => ({ first: Date.parse(iso) });
  const r = shadowReport([ev("2026-12-04T10:00:00Z"), ev("2026-12-04T16:00:00Z"), ...["01", "02", "03", "04"].map((h) => ev(`2026-12-06T${h}:00:00Z`))], { start, now: Date.parse("2026-12-07T00:00:00Z") });
  assert.deepEqual(r.days, [{ day: "2026-12-04", rows: 1 }, { day: "2026-12-05", rows: 0 }, { day: "2026-12-06", rows: 4 }, { day: "2026-12-07", rows: 0 }]);
  assert.deepEqual(r.daysOver, ["2026-12-06"]);
  assert.equal(r.maxPerDay, 4);
  assert.equal(r.weekDone, false);
  assert.equal(shadowReport([], { start, now: start + 7 * DAY }).weekDone, true);
});

import { surgeLinesDiag } from "./volumeSurge.mjs";
test("a missing line is explained in counts: zero-volume bars, usable slots, RVOLs measured", () => {
  const full = surgeLinesDiag(tape(), { now: NOW });
  assert.equal(full.slotsUsable, 96);
  assert.equal(full.zeroVolPct, 0);
  assert.ok(full.rvols >= 1000);
  // A thin market: most bars trade nothing, so most slots' median is 0 and no line can be drawn.
  const thin = tape().map((b, i) => ({ ...b, v: i % 7 === 0 ? b.v : 0 })); // ~1 day in 7 trades in any slot
  const d = surgeLinesDiag(thin, { now: NOW });
  assert.equal(surgeLines(thin, { now: NOW }), null);
  assert.ok(d.zeroVolPct >= 80);
  assert.equal(d.slotsUsable, 0);
  assert.equal(d.slotsZeroMedian, 96);
  assert.equal(d.rvols, 0);
});

// ── The 1-hour track (borst 2026-12-04, option B): XAU / XAG / NAS100 / SPX500 on 1h bars, the 15m track unchanged ──
const H = 3_600_000;
const NOW_H = Date.parse("2026-12-04T14:00:00Z") + 60_000; // the 13:00 hour closed a minute ago
function hourTape({ days = 21, end = NOW_H, seed = 9, base = 400, last = null, zeroEvery = 0 } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const bars = [];
  let c = 100, i = 0;
  for (let t = Math.floor((end - days * DAY) / H) * H; t + H <= end; t += H, i++) {
    const hr = new Date(t).getUTCHours(), hump = hr >= 13 && hr < 20 ? 3 : 1;
    const o = c; c = c * (1 + (rnd() - 0.5) * 0.004);
    const h = Math.max(o, c) * (1 + rnd() * 0.001), l = Math.min(o, c) * (1 - rnd() * 0.001);
    bars.push({ t, o, h, l, c, v: zeroEvery && i % zeroEvery === 0 ? 0 : base * hump * (0.6 + rnd() * 0.8) });
  }
  if (last) { const b = bars[bars.length - 1], p = bars[bars.length - 2]; Object.assign(b, last(b, p)); }
  return bars;
}

test("two tracks: the 15m track keeps BTC / ETH / SOL / NVDA and its rule; the thin four move to 1h, nothing in both", () => {
  assert.deepEqual([...TRACK_15M.coins], ["BTC", "ETH", "SOL", "NVDA"]);
  assert.deepEqual([...TRACK_1H.coins], ["XAU", "XAG", "NAS100", "SPX500"]);
  assert.deepEqual([TRACK_15M.barMs, TRACK_15M.joinMs, TRACK_15M.lineMinRvols, TRACK_15M.idPrefix], [BAR_MS, SURGE_JOIN_MS, 1000, "surge"]);
  assert.deepEqual([TRACK_1H.barMs, TRACK_1H.joinMs, TRACK_1H.lineMinRvols, TRACK_1H.idPrefix], [H, H, 250, "surge1h"]);
  assert.deepEqual([slotsOf(TRACK_15M), slotsOf(TRACK_1H)], [96, 24]);
  // The 1h line needs the same share of the window as 15m: 1,000 of 1,920 ≈ 250 of 480.
  assert.ok(Math.abs(1000 / (20 * 96) - 250 / (20 * 24)) < 0.001);
  const all = SURGE_TRACKS.flatMap((t) => t.coins);
  assert.deepEqual([...all].sort(), [...SURGE_COINS].sort(), "every allowlisted market sits on exactly one track");
  assert.equal(new Set(all).size, all.length);
  assert.equal(slotOf(Date.parse("2026-12-04T13:59:00Z"), H), 13);
});

test("1h gating: the same rule on hourly bars (own slot medians, own p99, ≥ 1.5× its 1h ATR); 15m bars never pass as 1h", () => {
  const base = hourTape();
  const lines = surgeLines(base, { now: NOW_H, track: TRACK_1H });
  assert.ok(lines && lines.slots.length === 24 && lines.samples >= 250 && lines.rvolLine > 1);
  const fired = evaluateBar(lines, hourTape({ last: spike(8, 1.2) }), { now: NOW_H, track: TRACK_1H });
  assert.equal(fired.fired, true);
  assert.equal(fired.t, Date.parse("2026-12-04T13:00:00Z"));
  assert.equal(evaluateBar(lines, hourTape({ last: spike(8, 0.01) }), { now: NOW_H, track: TRACK_1H }).fired, false, "volume without the move = quiet");
  assert.equal(evaluateBar(lines, hourTape({ last: spike(1.05, 1.2) }), { now: NOW_H, track: TRACK_1H }).fired, false, "the move without the volume = quiet");
  // The open hour never counts.
  const open = [...hourTape({ last: spike(8, 1.2) }), { t: Date.parse("2026-12-04T14:00:00Z"), o: 1, h: 2, l: 0.5, c: 1.5, v: 1e9 }];
  assert.equal(evaluateBar(lines, open, { now: NOW_H, track: TRACK_1H }).t, Date.parse("2026-12-04T13:00:00Z"));
  // 15-minute bars handed to the 1h track are dropped (not on an hour) or leave holes: no line.
  assert.equal(surgeLines(tape({ end: NOW_H }).filter((b) => b.t % H !== 0), { now: NOW_H, track: TRACK_1H }), null);
  // A thin hourly tape: too few RVOLs = no line, and the diag says so in counts.
  const thin = hourTape({ zeroEvery: 1 });
  assert.equal(surgeLines(thin, { now: NOW_H, track: TRACK_1H }), null);
  const d = surgeLinesDiag(thin, { now: NOW_H, track: TRACK_1H });
  assert.deepEqual([d.expected, d.zeroVolPct, d.rvolsNeeded, d.rvols], [480, 100, 250, 0]);
});

test("1h events: own id prefix, join within 60 min, words say 1h", () => {
  const t0 = Date.parse("2026-12-04T13:00:00Z");
  const hit = (coin, t, rvol, movePct = 1.1) => ({ coin, t, rvol, movePct, impulse: 2.4 });
  let r = mergeSurges({}, [hit("XAU", t0, 6.1), hit("XAG", t0, 9.3, 1.8)], { now: t0 + H + 60e3, track: TRACK_1H });
  assert.deepEqual(r.created, ["surge1h-metals-20261204-1300"]);
  r = mergeSurges(r.state, [hit("XAU", t0 + H, 7.5)], { now: t0 + 2 * H + 60e3, track: TRACK_1H });
  assert.deepEqual([r.created, r.updated], [[], ["surge1h-metals-20261204-1300"]], "the next hour joins (≤ 60 min)");
  r = mergeSurges(r.state, [hit("XAU", t0 + 3 * H, 7.5)], { now: t0 + 4 * H + 60e3, track: TRACK_1H });
  assert.deepEqual(r.created, ["surge1h-metals-20261204-1600"], "two hours later = a new event");
  const v = surgeView(r.state.events[0], { now: t0 + 2 * H + 60e3, track: TRACK_1H });
  assert.equal(v.title, "VOLUME SURGE · XAG-PERP & XAU-PERP — +1.8% · 9.3x normal 1h volume");
  assert.deepEqual(v.lines, ["XAG-PERP +1.8% · 9.3x normal 1h volume · 2.4x its 1h ATR", "XAU-PERP +1.1% · 7.5x normal 1h volume · 2.4x its 1h ATR"]);
  assert.equal(v.status, "OPEN");
  assert.equal(v.line, SURGE_LINE);
  assert.equal(surgeView(r.state.events[0], { now: t0 + 4 * H, track: TRACK_1H }).status, "CLOSED");
  // US equity on 1h = NAS100 + SPX500 under the same fixed group; NVDA stays on 15m.
  assert.equal(surgeId("us-equity", t0, TRACK_1H.idPrefix), "surge1h-us-equity-20261204-1300");
  assert.equal(surgeId("us-equity", t0), "surge-us-equity-20261204-1300", "15m ids unchanged");
});

test("one shadow clock: the 1h track counts from its own first run and ends on the same date as 15m", () => {
  const start = Date.parse("2026-12-04T09:10:00Z"), joined = Date.parse("2026-12-04T15:05:00Z");
  const ev = [{ first: Date.parse("2026-12-04T14:00:00Z"), seenAt: Date.parse("2026-12-04T14:05:00Z") },
    { first: Date.parse("2026-12-04T16:00:00Z"), seenAt: Date.parse("2026-12-04T16:02:00Z") }];
  const r = shadowReport(ev, { start, countFrom: joined, now: start + 7 * DAY });
  assert.equal(r.total, 1, "only events the 1h runs saw count");
  assert.equal(r.countFrom, joined);
  assert.equal(r.weekDone, true, "done on the shared clock");
  assert.equal(shadowReport(ev, { start, countFrom: joined, now: start + 7 * DAY - 60e3 }).weekDone, false);
  assert.equal(shadowReport(ev, { start, now: start + DAY }).countFrom, start, "15m: counts from the start, as before");
});

test("1h macro window: a release inside the hourly bar or the 30m before it, in its own words; 15m words unchanged", () => {
  const e = { first: Date.parse("2026-12-04T13:00:00Z") };
  const at = (iso, title = "CPI m/m") => [{ at: Date.parse(iso), title }];
  assert.equal(macroNear(e, at("2026-12-04T13:45:00Z"), TRACK_1H)?.title, "CPI m/m", "inside the hour");
  assert.equal(macroNear(e, at("2026-12-04T12:30:00Z"), TRACK_1H)?.title, "CPI m/m", "30m before");
  assert.equal(macroNear(e, at("2026-12-04T14:00:00Z"), TRACK_1H), null, "the next hour is not this bar");
  assert.equal(macroNear(e, at("2026-12-04T12:29:00Z"), TRACK_1H), null);
  assert.equal(macroNear(e, at("2026-12-04T13:45:00Z")), null, "15m keeps ±30 min of the open");
  const ev = { id: "x", group: "metals", first: e.first, last: e.first, members: { XAU: { t: e.first, rvol: 5, movePct: 1, impulse: 2 } } };
  assert.equal(surgeView(ev, { macro: at("2026-12-04T13:30:00Z"), track: TRACK_1H, now: e.first }).macro, "08:30 ET macro release (CPI m/m) in this 1h bar or the 30m before");
  assert.equal(surgeView(ev, { macro: at("2026-12-04T13:30:00Z"), now: e.first }).macro, "within 30m of 08:30 ET macro release (CPI m/m)");
});
