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
// ONE TRACK (borst 2026-12-11): XAU / XAG / NAS100 / SPX500 were too thin on 15m (52–62% of bars at zero volume) and
// moved to a 1-hour track on 2026-12-04 (option B). Its week: 0 events, 20–39% of its hourly bars still at zero volume,
// so its own 99th-percentile line sat at 966× to 8,352× normal. Retired, not wired. The track parameter stays so a
// future bar size is one entry, not a rewrite.
// GRADUATED to the Wire (borst 2026-12-11, after the shadow week: 3 events in 7 days, at most 2 a day, under the ≤ 3 target):
// the 15m track is BTC / ETH / SOL only. NVDA left it (about a quarter of its 15-minute bars carry no volume, so its
// line sits far above what a real bar reaches; 2 of the week's 3 events were NVDA). `surgeWireRows` below turns the
// stored events into Wire rows: plain words, no direction, at most 3 a UTC day. Still out of the bell, push and Telegram
// until the rule is pre-registered.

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
/** The Wire shows at most this many surge rows for one UTC day (the shadow week's target, now a cap; earliest first). */
export const SURGE_WIRE_MAX_PER_DAY = SHADOW_TARGET_PER_DAY;
export const SURGE_WIRE_LINE = `${SURGE_LINE} Measured against the same time of day over the last 20 days.`;
export const SURGE_WIRE_SOURCE = "Orderly 15-minute bars";

/** A track = one bar size and the markets read on it. The 15m track is the default everywhere (its behaviour unchanged). */
export const TRACK_15M = Object.freeze({
  id: "15m", label: "15m", barMs: BAR_MS, joinMs: SURGE_JOIN_MS, lineMinRvols: LINE_MIN_RVOLS, idPrefix: "surge",
  coins: Object.freeze(["BTC", "ETH", "SOL"]),
});
export const SURGE_TRACKS = Object.freeze([TRACK_15M]);
export const slotsOf = (track = TRACK_15M) => DAY / track.barMs;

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
export const slotOf = (t, barMs = BAR_MS) => Math.floor((((t % DAY) + DAY) % DAY) / barMs);

/** Clean bars: [{t, o, h, l, c, v}] with t on a bar open (15 minutes by default), one per t (the last wins), oldest first. */
export function cleanBars(bars, barMs = BAR_MS) {
  const m = new Map();
  for (const b of Array.isArray(bars) ? bars : []) {
    const t = Number(b?.t), h = Number(b?.h), l = Number(b?.l), c = Number(b?.c), v = Number(b?.v);
    if (!Number.isFinite(t) || t % barMs !== 0 || !(h > 0) || !(l > 0) || !(c > 0) || !(v >= 0)) continue;
    m.set(t, { t, o: Number(b?.o) > 0 ? Number(b.o) : c, h, l, c, v });
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

/**
 * The market's own baseline from its last 20 days of CLOSED 15-minute bars: each slot's median volume and the 99th
 * percentile of every bar's RVOL against it. Null when there isn't enough history (no line = no event).
 * @returns {{ slots: (number|null)[], rvolLine: number, samples: number, from: number, to: number } | null}
 */
export function surgeLines(bars, { now = Date.now(), days = BASELINE_DAYS, track = TRACK_15M } = {}) {
  const from = now - days * DAY, ms = track.barMs;
  const rows = cleanBars(bars, ms).filter((b) => b.t >= from && b.t + ms <= now);
  const bySlot = Array.from({ length: slotsOf(track) }, () => []);
  for (const b of rows) bySlot[slotOf(b.t, ms)].push(b.v);
  const slots = bySlot.map((vs) => (vs.length >= SLOT_MIN_SAMPLES ? median(vs) : null));
  const rvols = [];
  for (const b of rows) { const m = slots[slotOf(b.t, ms)]; if (m > 0) rvols.push(b.v / m); }
  if (rvols.length < track.lineMinRvols) return null;
  rvols.sort((a, b) => a - b);
  return { slots, rvolLine: pctl(rvols, RVOL_PCT), samples: rvols.length, from, to: now };
}

/**
 * Why a market has (or lacks) a line, in counts: closed bars read in the 20 days, the share with zero volume, slots with
 * a usable median (≥ 10 days with volume and a median above zero), and RVOLs measured. Served on the shadow route so a
 * missing line is explained by its numbers, never guessed at.
 */
export function surgeLinesDiag(bars, { now = Date.now(), days = BASELINE_DAYS, track = TRACK_15M } = {}) {
  const from = now - days * DAY, ms = track.barMs;
  const rows = cleanBars(bars, ms).filter((b) => b.t >= from && b.t + ms <= now);
  const bySlot = Array.from({ length: slotsOf(track) }, () => []);
  for (const b of rows) bySlot[slotOf(b.t, ms)].push(b.v);
  const meds = bySlot.map((vs) => (vs.length >= SLOT_MIN_SAMPLES ? median(vs) : null));
  let rvols = 0;
  for (const b of rows) if (meds[slotOf(b.t, ms)] > 0) rvols++;
  const zero = rows.filter((b) => b.v === 0).length;
  return {
    bars: rows.length, expected: days * slotsOf(track), zeroVolPct: rows.length ? Math.round((zero / rows.length) * 100) : null,
    slotsUsable: meds.filter((m) => m > 0).length, slotsZeroMedian: meds.filter((m) => m === 0).length,
    slotsShort: meds.filter((m) => m == null).length, rvols, rvolsNeeded: track.lineMinRvols,
    firstBar: rows.length ? rows[0].t : null,
  };
}

/**
 * The last CLOSED bar against the market's lines. `fired` only when every number is read: a missing baseline, previous
 * bar or ATR window = not fired, with the reason.
 * @returns {{ t, fired: boolean, why: string|null, rvol?: number, movePct?: number, impulse?: number, line?: number }}
 */
export function evaluateBar(lines, bars, { now = Date.now(), track = TRACK_15M } = {}) {
  const ms = track.barMs;
  const rows = cleanBars(bars, ms).filter((b) => b.t + ms <= now);
  if (!rows.length) return { t: null, fired: false, why: "no closed bar" };
  const i = rows.length - 1, bar = rows[i];
  if (!lines) return { t: bar.t, fired: false, why: "no baseline" };
  const base = lines.slots?.[slotOf(bar.t, ms)];
  if (!(base > 0)) return { t: bar.t, fired: false, why: "no baseline for this slot" };
  const prev = rows[i - 1];
  if (!prev || prev.t !== bar.t - ms) return { t: bar.t, fired: false, why: "previous bar missing" };
  const win = rows.slice(Math.max(0, i - ATR_BARS), i);
  if (win.length < ATR_BARS || win[0].t !== bar.t - ATR_BARS * ms) return { t: bar.t, fired: false, why: "ATR window incomplete" };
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

export const surgeId = (groupId, t, prefix = "surge") => `${prefix}-${groupId}-${new Date(t).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}`;

/**
 * Hits ({coin, t, rvol, movePct, impulse}) → the event log, updated in place. A hit on a bar this market already logged
 * (`seen`) is ignored, so a bar read on three runs counts once. Returns the new state and the ids created / updated.
 */
export function mergeSurges(state, hits, { now = Date.now(), track = TRACK_15M } = {}) {
  const events = (state?.events ?? []).filter((e) => now - e.last <= SURGE_KEEP_MS).map((e) => ({ ...e, members: { ...e.members } }));
  const seen = { ...(state?.seen ?? {}) };
  const created = [], updated = [];
  for (const h of [...(hits ?? [])].sort((a, b) => a.t - b.t || b.rvol - a.rvol)) {
    const g = groupOf(h?.coin);
    if (!g || !Number.isFinite(h.t) || (seen[h.coin] ?? -Infinity) >= h.t) continue;
    seen[h.coin] = h.t;
    const reading = { t: h.t, rvol: h.rvol, movePct: h.movePct, impulse: h.impulse };
    const open = events.filter((e) => e.group === g.id && h.t >= e.first && h.t - e.last <= track.joinMs).sort((a, b) => b.last - a.last)[0];
    if (open) {
      const was = open.members[h.coin];
      if (!was || reading.rvol > was.rvol) open.members[h.coin] = reading;
      open.last = Math.max(open.last, h.t);
      open.updatedAt = now;
      if (!created.includes(open.id) && !updated.includes(open.id)) updated.push(open.id);
    } else {
      const e = { id: surgeId(g.id, h.t, track.idPrefix), group: g.id, first: h.t, last: h.t, members: { [h.coin]: reading }, seenAt: now, updatedAt: now };
      events.push(e);
      created.push(e.id);
    }
  }
  return { state: { events: events.sort((a, b) => a.first - b.first), seen }, created, updated };
}

/**
 * The macro release nearest the event's first bar; null when none. 15m: within 30 minutes either side of the bar's
 * open. 1h: inside the first hourly bar or the 30 minutes before it (±30 min of an hourly open would miss half the bar).
 */
export function macroNear(event, macro, track = TRACK_15M) {
  const lo = event.first - MACRO_NEAR_MS, hi = track.barMs > BAR_MS ? event.first + track.barMs - 1 : event.first + MACRO_NEAR_MS;
  let best = null;
  for (const m of Array.isArray(macro) ? macro : []) {
    const at = Number(m?.at);
    if (!Number.isFinite(at) || !m?.title || at < lo || at > hi) continue;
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
export function surgeView(event, { macro = null, now = Date.now(), track = TRACK_15M } = {}) {
  const g = SURGE_GROUPS.find((x) => x.id === event.group);
  const members = Object.entries(event.members ?? {}).map(([coin, r]) => ({ coin, ...r })).sort((a, b) => b.rvol - a.rvol);
  const lead = members[0];
  const near = macroNear(event, macro, track);
  return {
    id: event.id, group: event.group, groupName: g?.name ?? event.group, first: event.first, last: event.last,
    status: now - event.last <= track.joinMs + track.barMs ? "OPEN" : "CLOSED",
    coins: members.map((m) => m.coin),
    title: `VOLUME SURGE · ${joinNames(members.map((m) => perp(m.coin)))} — ${signed(lead.movePct)} · ${times(lead.rvol)} normal ${track.label} volume`,
    lines: members.map((m) => `${perp(m.coin)} ${signed(m.movePct)} · ${times(m.rvol)} normal ${track.label} volume · ${times(m.impulse)} its ${track.label} ATR`),
    macro: !near ? null : track.barMs > BAR_MS
      ? `${etClock(near.at)} macro release (${near.title}) in this ${track.label} bar or the 30m before`
      : `within 30m of ${etClock(near.at)} macro release (${near.title})`,
    line: SURGE_LINE,
  };
}

/** The shadow week: events per UTC day since the start, and whether the week is done. */
export function shadowReport(events, { start, now = Date.now(), countFrom = start } = {}) {
  // `start` = the shadow week's clock (one for both tracks); `countFrom` = when THIS track's runs began (the 1h track
  // joined later the same day), so its days count from its own first run and it ends on the same date.
  const s = Number(start), cf = Number.isFinite(Number(countFrom)) && countFrom != null ? Number(countFrom) : s;
  const byDay = new Map();
  if (Number.isFinite(cf)) for (let t = cf - (cf % DAY); t <= now; t += DAY) byDay.set(new Date(t).toISOString().slice(0, 10), 0);
  for (const e of Array.isArray(events) ? events : []) {
    if (Number.isFinite(cf) && (e.seenAt ?? e.first) < cf) continue; // counted from when the run first saw it
    const day = new Date(e.first).toISOString().slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
  }
  const days = [...byDay.entries()].sort().map(([day, rows]) => ({ day, rows }));
  const max = days.reduce((m, d) => Math.max(m, d.rows), 0);
  return {
    start: Number.isFinite(s) ? s : null, countFrom: Number.isFinite(cf) ? cf : null, days, total: days.reduce((n, d) => n + d.rows, 0), maxPerDay: max,
    daysOver: days.filter((d) => d.rows > SHADOW_TARGET_PER_DAY).map((d) => d.day),
    target: SHADOW_TARGET_PER_DAY, weekDone: Number.isFinite(s) && now - s >= SHADOW_DAYS * DAY,
  };
}

// ── The Wire row (borst 2026-12-11) ──────────────────────────────────────────────────────────────────────────────────
// The stored events as stream rows, in plain words. The fact is the volume (how many times its usual volume for that time
// of day) and, beside it, how far price moved in the bar as a size, never a side: no sign, no up / down, no breakout, no
// bullish / bearish (test-pinned). One row per event, the same id on every build, so a later bar updates it in place.
// Only the track's own coins count (an old NVDA event in the log is left out). At most SURGE_WIRE_MAX_PER_DAY a UTC day,
// the earliest first (a row never vanishes when a bigger one arrives later); the last row of a day with more says so.

const xTimes = (x) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}x`;
const sizePct = (x) => `${Math.abs(x).toFixed(1)}%`;
const wireNames = (xs) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const sentence = (t) => { const x = String(t ?? "").trim(); return x ? `${x[0].toUpperCase()}${x.slice(1)}${/[.!?]$/.test(x) ? "" : "."}` : ""; };

/**
 * @param {Array} events the stored log (`surge:state:v1` events)
 * @param {{ now?: number, paperOpen?: (coin: string) => number | null }} [o] paperOpen = how many of our reads hold a paper
 *   trade on that coin now, or null when that is unread (then the line is left out, never a zero)
 * @returns {Array<{ id, kind: "SURGE", t, coin, coins, title, detail, source, graded }>}
 */
export function surgeWireRows(events, { now = Date.now(), paperOpen = () => null, track = TRACK_15M } = {}) {
  const ours = new Set(track.coins);
  const live = (Array.isArray(events) ? events : []).map((e) => {
    const members = Object.entries(e?.members ?? {}).filter(([coin, r]) => ours.has(coin) && Number.isFinite(r?.rvol)).map(([coin, r]) => ({ coin, ...r }));
    return members.length && Number.isFinite(e?.first) && Number.isFinite(e?.last) && e.first <= now + 60_000 ? { e, members: members.sort((a, b) => b.rvol - a.rvol) } : null;
  }).filter(Boolean).sort((a, b) => a.e.first - b.e.first);
  const perDay = new Map();
  const out = [];
  for (const { e, members } of live) {
    const day = new Date(e.first).toISOString().slice(0, 10);
    const n = (perDay.get(day) ?? 0) + 1;
    perDay.set(day, n);
    if (n > SURGE_WIRE_MAX_PER_DAY) continue;
    const lead = members[0];
    const names = members.map((m) => perp(m.coin));
    const title = members.length === 1
      ? `${names[0]} traded ${xTimes(lead.rvol)} its usual ${track.label === "15m" ? "15-minute" : track.label} volume`
      : `${wireNames(names)} traded far above their usual ${track.label === "15m" ? "15-minute" : track.label} volume`;
    const move = (m) => (Number.isFinite(m.movePct) ? `price moved ${sizePct(m.movePct)} in the bar` : null);
    const paper = members.length === 1 ? paperOpen(lead.coin) : null;
    const parts = members.length === 1
      ? [sentence(Number.isFinite(lead.movePct) ? `Price moved ${sizePct(lead.movePct)} in that bar${Number.isFinite(lead.impulse) ? `, ${xTimes(lead.impulse)} the average size of the ${ATR_BARS} bars before it` : ""}` : "")]
      : [sentence(members.map((m) => `${perp(m.coin)} ${xTimes(m.rvol)} its usual volume${move(m) ? `, ${move(m)}` : ""}`).join("; "))];
    if (e.macro) parts.push(sentence(e.macro));
    if (Number.isFinite(paper) && paper >= 1) parts.push(`${paper} of our paper reads ${paper === 1 ? "holds" : "hold"} a ${lead.coin} trade now.`);
    out.push({ id: e.id, kind: "SURGE", t: Math.min(e.last + track.barMs, now), coin: lead.coin, coins: members.map((m) => m.coin), title, detail: parts.filter(Boolean).join(" "), source: SURGE_WIRE_SOURCE, graded: SURGE_WIRE_LINE, day, nth: n });
  }
  // A day over the cap says so on its last shown row (never silent).
  for (const [day, n] of perDay) {
    if (n <= SURGE_WIRE_MAX_PER_DAY) continue;
    const last = out.filter((r) => r.day === day).pop();
    if (last) last.detail = `${last.detail} ${n - SURGE_WIRE_MAX_PER_DAY} more volume surge${n - SURGE_WIRE_MAX_PER_DAY === 1 ? "" : "s"} on ${day} (UTC) held back: the Wire shows ${SURGE_WIRE_MAX_PER_DAY} a day.`.trim();
  }
  return out.map(({ day, nth, ...row }) => row).filter((r) => Number.isFinite(r.t) && r.t <= now + 60_000);
}
