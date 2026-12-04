// ── Volume surges: a market traded far more than it usually does at that time of day, and moved with it ─────────────
// borst 2026-12-04, step 1 of the next Wire evolution. Measured, per market, from Orderly's public 15-minute bars:
//   RVOL   = this closed bar's volume ÷ the MEDIAN volume of the same 15-minute slot (time of day, UTC) over the last 20
//            days. A slot needs ≥ 10 days with volume, else no baseline (no event).
//   line   = the market's own 99th percentile of those RVOLs over the same 20 days (in-sample: the line and the medians
//            come from one window, stated, not hidden). Fewer than 1,000 RVOLs = no line, no event.
//   impulse = |close − previous close| ÷ ATR-14 of the 14 bars before it (true range, in price).
//   A market FIRES on a bar when RVOL ≥ its line AND impulse ≥ 1.5.
// Markets fire into FIXED groups (Metals, US equity, Crypto majors). One event per group: its id is the group + the
// first firing bar's open time (stable), and later firing bars in the group within 30 minutes of its last one update it
// in place (a member keeps its biggest RVOL reading). Each event is stamped SURGE_LINE.
// A macro release within 30 minutes of the first bar is noted in neutral words ("within 30m of 08:30 ET macro release").
// No verdict words: no breakout, rotation, bullish, bearish (test-pinned). Out of alerts and push until pre-registered.
// SHADOW first (borst 2026-12-04): 7 days logged to KV only, so the rate (target ≤ 3 events a day) is checked before any
// Wire row exists. Pure + tested (volumeSurge.test.mjs). Runner: lab-api surgeWatch.mjs on the */5 cron.

import { usDst } from "./officialCalendar.mjs";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const BAR_MS = 15 * MIN;
export const SLOTS = DAY / BAR_MS;          // 96 slots a day
export const BASELINE_DAYS = 20;
export const SLOT_MIN_SAMPLES = 10;
export const RVOL_PCT = 99;
export const LINE_MIN_RVOLS = 1000;
export const ATR_BARS = 14;
export const IMPULSE_ATR = 1.5;
export const SURGE_JOIN_MS = 30 * MIN;
export const MACRO_NEAR_MS = 30 * MIN;
export const SURGE_KEEP_MS = 8 * DAY;
export const SHADOW_DAYS = 7;
export const SHADOW_TARGET_PER_DAY = 3;
export const SURGE_LINE = "A measured surge, not a read.";

export const SURGE_GROUPS = Object.freeze([
  Object.freeze({ id: "metals", name: "Metals", coins: Object.freeze(["XAU", "XAG"]) }),
  Object.freeze({ id: "us-equity", name: "US equity", coins: Object.freeze(["NVDA", "NAS100", "SPX500"]) }),
  Object.freeze({ id: "crypto-majors", name: "Crypto majors", coins: Object.freeze(["BTC", "ETH", "SOL"]) }),
]);
export const SURGE_COINS = Object.freeze(SURGE_GROUPS.flatMap((g) => g.coins));
export const surgeSymbol = (coin) => `PERP_${coin}_USDC`;
export const groupOf = (coin) => SURGE_GROUPS.find((g) => g.coins.includes(String(coin ?? "").toUpperCase())) ?? null;

const pctl = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
export const slotOf = (t) => Math.floor((((t % DAY) + DAY) % DAY) / BAR_MS);

/** Clean bars: [{t, o, h, l, c, v}] with t on a 15-minute open, one per t (the last wins), oldest first. */
export function cleanBars(bars) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const t = Number(b?.t), h = Number(b?.h), l = Number(b?.l), c = Number(b?.c), v = Number(b?.v);
    if (!Number.isFinite(t) || t % BAR_MS !== 0 || !(h > 0) || !(l > 0) || !(c > 0) || !(v >= 0)) continue;
    m.set(t, { t, o: Number(b?.o) > 0 ? Number(b.o) : c, h, l, c, v });
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

/**
 * The market's own baseline from its last 20 days of CLOSED 15-minute bars: each slot's median volume and the 99th
 * percentile of every bar's RVOL against it. Null when there isn't enough history (no line = no event).
 * @returns {{ slots: (number|null)[], rvolLine: number, samples: number, from: number, to: number } | null}
 */
export function surgeLines(bars, { now = Date.now(), days = BASELINE_DAYS } = {}) {
  const from = now - days * DAY;
  const rows = cleanBars(bars).filter((b) => b.t >= from && b.t + BAR_MS <= now);
  const bySlot = Array.from({ length: SLOTS }, () => []);
  for (const b of rows) bySlot[slotOf(b.t)].push(b.v);
  const slots = bySlot.map((vs) => (vs.length >= SLOT_MIN_SAMPLES ? median(vs) : null));
  const rvols = [];
  for (const b of rows) { const m = slots[slotOf(b.t)]; if (m > 0) rvols.push(b.v / m); }
  if (rvols.length < LINE_MIN_RVOLS) return null;
  rvols.sort((a, b) => a - b);
  return { slots, rvolLine: pctl(rvols, RVOL_PCT), samples: rvols.length, from, to: now };
}

/**
 * Why a market has (or lacks) a line, in counts: closed bars read in the 20 days, the share with zero volume, slots with
 * a usable median (≥ 10 days with volume and a median above zero), and RVOLs measured. Served on the shadow route so a
 * missing line is explained by its numbers, never guessed at.
 */
export function surgeLinesDiag(bars, { now = Date.now(), days = BASELINE_DAYS } = {}) {
  const from = now - days * DAY;
  const rows = cleanBars(bars).filter((b) => b.t >= from && b.t + BAR_MS <= now);
  const bySlot = Array.from({ length: SLOTS }, () => []);
  for (const b of rows) bySlot[slotOf(b.t)].push(b.v);
  const meds = bySlot.map((vs) => (vs.length >= SLOT_MIN_SAMPLES ? median(vs) : null));
  let rvols = 0;
  for (const b of rows) if (meds[slotOf(b.t)] > 0) rvols++;
  const zero = rows.filter((b) => b.v === 0).length;
  return {
    bars: rows.length, expected: days * SLOTS, zeroVolPct: rows.length ? Math.round((zero / rows.length) * 100) : null,
    slotsUsable: meds.filter((m) => m > 0).length, slotsZeroMedian: meds.filter((m) => m === 0).length,
    slotsShort: meds.filter((m) => m == null).length, rvols, rvolsNeeded: LINE_MIN_RVOLS,
    firstBar: rows.length ? rows[0].t : null,
  };
}

/**
 * The last CLOSED bar against the market's lines. `fired` only when every number is read: a missing baseline, previous
 * bar or ATR window = not fired, with the reason.
 * @returns {{ t, fired: boolean, why: string|null, rvol?: number, movePct?: number, impulse?: number, line?: number }}
 */
export function evaluateBar(lines, bars, { now = Date.now() } = {}) {
  const rows = cleanBars(bars).filter((b) => b.t + BAR_MS <= now);
  if (!rows.length) return { t: null, fired: false, why: "no closed bar" };
  const i = rows.length - 1, bar = rows[i];
  if (!lines) return { t: bar.t, fired: false, why: "no baseline" };
  const base = lines.slots?.[slotOf(bar.t)];
  if (!(base > 0)) return { t: bar.t, fired: false, why: "no baseline for this slot" };
  const prev = rows[i - 1];
  if (!prev || prev.t !== bar.t - BAR_MS) return { t: bar.t, fired: false, why: "previous bar missing" };
  const win = rows.slice(Math.max(0, i - ATR_BARS), i);
  if (win.length < ATR_BARS || win[0].t !== bar.t - ATR_BARS * BAR_MS) return { t: bar.t, fired: false, why: "ATR window incomplete" };
  let sum = 0;
  for (let k = 0; k < win.length; k++) {
    const w = win[k], pc = k > 0 ? win[k - 1].c : (rows[i - ATR_BARS - 1]?.c ?? w.o);
    sum += Math.max(w.h - w.l, Math.abs(w.h - pc), Math.abs(w.l - pc));
  }
  const atr = sum / win.length;
  if (!(atr > 0)) return { t: bar.t, fired: false, why: "ATR is zero" };
  const rvol = bar.v / base, movePct = (bar.c / prev.c - 1) * 100, impulse = Math.abs(bar.c - prev.c) / atr;
  const fired = rvol >= lines.rvolLine && impulse >= IMPULSE_ATR;
  return { t: bar.t, fired, why: null, rvol, movePct, impulse, line: lines.rvolLine };
}

export const surgeId = (groupId, t) => `surge-${groupId}-${new Date(t).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}`;

/**
 * Hits ({coin, t, rvol, movePct, impulse}) → the event log, updated in place. A hit on a bar this market already logged
 * (`seen`) is ignored, so a bar read on three runs counts once. Returns the new state and the ids created / updated.
 */
export function mergeSurges(state, hits, { now = Date.now() } = {}) {
  const events = (state?.events ?? []).filter((e) => now - e.last <= SURGE_KEEP_MS).map((e) => ({ ...e, members: { ...e.members } }));
  const seen = { ...(state?.seen ?? {}) };
  const created = [], updated = [];
  for (const h of [...(hits ?? [])].sort((a, b) => a.t - b.t || b.rvol - a.rvol)) {
    const g = groupOf(h?.coin);
    if (!g || !Number.isFinite(h.t) || (seen[h.coin] ?? -Infinity) >= h.t) continue;
    seen[h.coin] = h.t;
    const reading = { t: h.t, rvol: h.rvol, movePct: h.movePct, impulse: h.impulse };
    const open = events.filter((e) => e.group === g.id && h.t >= e.first && h.t - e.last <= SURGE_JOIN_MS).sort((a, b) => b.last - a.last)[0];
    if (open) {
      const was = open.members[h.coin];
      if (!was || reading.rvol > was.rvol) open.members[h.coin] = reading;
      open.last = Math.max(open.last, h.t);
      open.updatedAt = now;
      if (!created.includes(open.id) && !updated.includes(open.id)) updated.push(open.id);
    } else {
      const e = { id: surgeId(g.id, h.t), group: g.id, first: h.t, last: h.t, members: { [h.coin]: reading }, seenAt: now, updatedAt: now };
      events.push(e);
      created.push(e.id);
    }
  }
  return { state: { events: events.sort((a, b) => a.first - b.first), seen }, created, updated };
}

/** The macro release nearest the event's first bar, within 30 minutes either side; null when none. */
export function macroNear(event, macro) {
  let best = null;
  for (const m of Array.isArray(macro) ? macro : []) {
    const at = Number(m?.at);
    if (!Number.isFinite(at) || !m?.title || Math.abs(at - event.first) > MACRO_NEAR_MS) continue;
    if (!best || Math.abs(at - event.first) < Math.abs(best.at - event.first)) best = { at, title: String(m.title) };
  }
  return best;
}

/** "08:30 ET" for a UTC time, by the US daylight rule. */
export function etClock(at) {
  const d = new Date(at), y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, day = d.getUTCDate();
  // The ET date can be the day before the UTC date; the DST switch happens at 02:00 ET, never near a release.
  const off = usDst(y, mo, day) ? 4 : 5;
  const et = new Date(at - off * HOUR);
  return `${String(et.getUTCHours()).padStart(2, "0")}:${String(et.getUTCMinutes()).padStart(2, "0")} ET`;
}

const signed = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;
const times = (x) => `${x >= 10 ? x.toFixed(0) : x.toFixed(1)}x`;
const perp = (coin) => `${coin}-PERP`;
const joinNames = (xs) => (xs.length <= 2 ? xs.join(" & ") : `${xs.slice(0, -1).join(", ")} & ${xs[xs.length - 1]}`);

/**
 * An event in words, the same template every time:
 *   title  "VOLUME SURGE · XAG-PERP & XAU-PERP — +2.8% · 6.4x normal 15m volume" (the lead = the biggest RVOL)
 *   lines  one per market: "XAU-PERP +1.9% · 4.1x normal 15m volume · 2.3x its 15m ATR"
 *   macro  "within 30m of 08:30 ET macro release (CPI m/m)" or null
 *   line   SURGE_LINE
 */
export function surgeView(event, { macro = null, now = Date.now() } = {}) {
  const g = SURGE_GROUPS.find((x) => x.id === event.group);
  const members = Object.entries(event.members ?? {}).map(([coin, r]) => ({ coin, ...r })).sort((a, b) => b.rvol - a.rvol);
  const lead = members[0];
  const near = macroNear(event, macro);
  return {
    id: event.id, group: event.group, groupName: g?.name ?? event.group, first: event.first, last: event.last,
    status: now - event.last <= SURGE_JOIN_MS + BAR_MS ? "OPEN" : "CLOSED",
    coins: members.map((m) => m.coin),
    title: `VOLUME SURGE · ${joinNames(members.map((m) => perp(m.coin)))} — ${signed(lead.movePct)} · ${times(lead.rvol)} normal 15m volume`,
    lines: members.map((m) => `${perp(m.coin)} ${signed(m.movePct)} · ${times(m.rvol)} normal 15m volume · ${times(m.impulse)} its 15m ATR`),
    macro: near ? `within 30m of ${etClock(near.at)} macro release (${near.title})` : null,
    line: SURGE_LINE,
  };
}

/** The shadow week: events per UTC day since the start, and whether the week is done. */
export function shadowReport(events, { start, now = Date.now() } = {}) {
  const s = Number(start);
  const byDay = new Map();
  if (Number.isFinite(s)) for (let t = s - (s % DAY); t <= now; t += DAY) byDay.set(new Date(t).toISOString().slice(0, 10), 0);
  for (const e of Array.isArray(events) ? events : []) {
    if (Number.isFinite(s) && (e.seenAt ?? e.first) < s) continue; // counted from when the run first saw it
    const day = new Date(e.first).toISOString().slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  const days = [...byDay.entries()].sort().map(([day, rows]) => ({ day, rows }));
  const max = days.reduce((m, d) => Math.max(m, d.rows), 0);
  return {
    start: Number.isFinite(s) ? s : null, days, total: days.reduce((n, d) => n + d.rows, 0), maxPerDay: max,
    daysOver: days.filter((d) => d.rows > SHADOW_TARGET_PER_DAY).map((d) => d.day),
    target: SHADOW_TARGET_PER_DAY, weekDone: Number.isFinite(s) && now - s >= SHADOW_DAYS * DAY,
  };
}
