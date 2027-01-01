// FLOW MAP (borst 2026-12-11, "#3: Flow Map"): every market on the Lab's table placed by its 4-hour price change (x) and
// its 4-hour open-interest change (y), from the series we already record hourly (oi:hist {t, price, oi, funding}, the
// brain's one row an hour; the same rows the reads use for "4h return and 4h OI change"). $0: no new source, no new
// recorder. Rules here, served by lab-api GET /intel/flow (routes-flow.mjs), drawn by app/pages/lab/FlowMap.tsx.
//
// Four quadrants, plain words, a DESCRIPTION of who added or closed positions, never a signal (FLOW_NOTE, test-pinned):
//   price ↑ OI ↑ New longs · price ↑ OI ↓ Short covering · price ↓ OI ↑ New shorts · price ↓ OI ↓ Long liquidation.
// Layers: a short trail (the same 4h change measured 1, 2 and 3 hours earlier), a funding ring (from the table's own
// funding column; amber only past the Intel tape's stated lines), the regime as a backdrop (regime.mjs, its own words),
// and a mark on a coin where a registered read holds an open paper trade (the table's `reads`).
//
// Honesty (the silent-error rules): a coin is plotted only when BOTH ends of its 4h window carry a real price AND a real
// open interest. The brain stores an OI it couldn't read as 0, so OI ≤ 0 is unread, never "flat". A failed read, a stale
// series, a missing row 4h back or no recording at all = the coin is LISTED with why, never drawn at zero. Funding that
// can't be read = the coin is drawn without a ring and listed. The server finishes every string and every position;
// the page maps [-1, 1] to pixels and nothing else.

import { hourBucket } from "./basisStack.mjs";
import { FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT } from "./intelTape.mjs";
import { fundingEvery } from "./marketTable.mjs";
import { regimeLine, REGIME_NOTE } from "./regimeLine.mjs";
import { okxOiKnownAt } from "./okxOiTime.mjs";

export const FLOW_NOTE = "A description of the move.";
export const FLOW_SUB = "Where each market moved over 4 hours: price across, open interest up. From our hourly recording. Not measured.";
// The one line over the plot (borst 2026-12-11, "cut text clutter"); FLOW_SUB moves into the Legend.
export const FLOW_HEAD = "4h price vs. OI";
export const FLOW_WINDOW_H = 4;   // the window both axes are measured over
export const FLOW_TRAIL_H = 3;    // trail points: the same 4h change, measured 1, 2 and 3 hours earlier
export const FLOW_STALE_MS = 2 * 3_600_000; // the brain writes a row an hour; a newest row older than this = unread
export const FLOW_MIN_CAP_PCT = 0.5;        // the narrowest an axis gets (± this %)
const NICE = [0.5, 1, 2, 3, 5, 10, 15, 20, 30, 50, 100];

export const QUADRANTS = Object.freeze([
  { id: "NEW_LONGS", label: "New longs", line: "Price up, open interest up", axes: "Price ↑ · OI ↑", corner: "tr" },
  { id: "SHORT_COVERING", label: "Short covering", line: "Price up, open interest down", axes: "Price ↑ · OI ↓", corner: "br" },
  { id: "NEW_SHORTS", label: "New shorts", line: "Price down, open interest up", axes: "Price ↓ · OI ↑", corner: "tl" },
  { id: "LONG_LIQUIDATION", label: "Long liquidation", line: "Price down, open interest down", axes: "Price ↓ · OI ↓", corner: "bl" },
]);
const Q_BY_ID = Object.fromEntries(QUADRANTS.map((q) => [q.id, q]));
export const ON_AXIS = "Flat (4h)";
export const ON_AXIS_LINE = "Price or OI didn’t move";

// ── Windows (borst 2026-12-20): 1h / 4h / 24h ─────────────────────────────────────────────────────────────────────
// The same hourly recording read over a different window: changeAt already took the window, and the brain still writes one row an
// hour, so the three windows are map lookups over the series coinFlow already parsed (no new fetch, no new recorder). Each window
// has its OWN axis floor and ladder: 4h keeps its floor (± 0.5%) and its original rungs, so the default payload is byte-for-byte
// what it was (app/lib/flowMapGolden4h.json pins it). 1h gets 0.2 and 0.3 rungs under the old ladder; 24h gets a 1.5 rung, because
// the old ladder jumps 1 → 2. The default response carries NO window or replay key; only a non-default one does.
const NICE_24H = [1.5, 2, 3, 5, 10, 15, 20, 30, 50, 100];
export const FLOW_DEFAULT_WINDOW = "4h";
export const FLOW_REPLAY_H = 24; // the opt-in replay series: up to this many hourly positions per coin, ending at the newest hour

/**
 * @typedef {"1h"|"4h"|"24h"} FlowWindowId
 * @typedef {{ id:FlowWindowId, hours:number, minCap:number, nice:readonly number[], words:string }} FlowWindow one window: its hours, the narrowest axis (± %), its rungs, and how the sub line says it
 */

/** @type {Readonly<Record<FlowWindowId, FlowWindow>>} */
export const FLOW_WINDOWS = Object.freeze({
  "1h": Object.freeze({ id: "1h", hours: 1, minCap: 0.2, nice: Object.freeze([0.2, 0.3, ...NICE]), words: "1 hour" }),
  "4h": Object.freeze({ id: "4h", hours: FLOW_WINDOW_H, minCap: FLOW_MIN_CAP_PCT, nice: NICE, words: "4 hours" }),
  "24h": Object.freeze({ id: "24h", hours: 24, minCap: 1.5, nice: Object.freeze(NICE_24H), words: "24 hours" }),
});

/**
 * A window param, strictly allowlisted: exactly "1h", "4h" or "24h" (case and edge spaces ignored); anything else is the default.
 * @param {unknown} v the raw query value
 * @returns {FlowWindowId}
 */
export function flowWindow(v) {
  const k = typeof v === "string" ? v.trim().toLowerCase() : "";
  return /** @type {FlowWindowId} */ (Object.prototype.hasOwnProperty.call(FLOW_WINDOWS, k) ? k : FLOW_DEFAULT_WINDOW);
}

/**
 * The replay flag, normalised: only the strings "1" and "true" (case and edge spaces ignored) switch it on.
 * @param {unknown} v the raw query value
 * @returns {boolean}
 */
export function flowReplay(v) {
  const k = typeof v === "string" ? v.trim().toLowerCase() : "";
  return k === "1" || k === "true";
}

/**
 * The words that name a window. 4h is the existing constants, untouched; 1h and 24h say the window and, for the trail, that it is
 * the rolling change as it read 1, 2 and 3 hours ago (the trail is hourly on every window). A description, never a call.
 * @param {unknown} windowId
 * @returns {{ head:string, sub:string, trail:string, flat:string }}
 */
export function flowCopy(windowId) {
  const W = FLOW_WINDOWS[flowWindow(windowId)];
  if (W.id === FLOW_DEFAULT_WINDOW) return { head: FLOW_HEAD, sub: FLOW_SUB, trail: "Dot = now · tap a dot to see its trail: the same 4h change 1, 2 and 3 hours ago", flat: ON_AXIS };
  return {
    head: `${W.id} price vs. OI`,
    sub: `Where each market moved over ${W.words}: price across, open interest up. From our hourly recording. Not measured.`,
    trail: `Dot = now · tap a dot to see its trail: the rolling ${W.id} change as it read 1, 2 and 3 hours ago`,
    flat: `Flat (${W.id})`,
  };
}

// ── OKX's open interest beside ours (borst 2027-01-01) ───────────────────────────────────────────────────────────────
// The dots, quadrants and axes are Orderly's book and stay so. A tapped coin also says what OKX's open interest did over the same
// window. BOTH are counted in COINS (Orderly's `open_interest` is coins, OKX's row carries `coin`): dollars rise with the price, so a
// dollar change would plot the price twice. The two are never added up or averaged, and what they say together is not worded.
export const OKX_LEGEND = "Open interest is counted in coins, so a price move alone never shows as new positions. The dots are Orderly’s; tap a coin for OKX’s";

/**
 * OKX's open-interest change in coins over the window, as one finished line.
 * OKX's `t` is its bar's open, so each row is placed at the hour its value was known (the bar's close). The window ends at the map's own
 * hour when OKX has it; our recorder gets it at :11, so for the first minutes of an hour it is the hour before, and the line says so.
 * A row recorded late still counts: this describes that hour, it is not a trade that had to know it in time.
 * @param {Array<{ t: number, coin: number }>|null|undefined} rows OKX’s recorded rows; null = the read failed; undefined = OKX isn't recorded for this coin
 * @param {number} at the map point's own hour (epoch ms)
 * @param {number} windowH
 * @returns {string}
 */
export function okxLine(rows, at, windowH) {
  const say = (t) => `Open interest on OKX${t}`;
  if (rows === undefined) return say(": not recorded");
  if (!Array.isArray(rows)) return say(": unread");
  const coins = new Map();
  for (const r of rows) if (r && Number.isFinite(r.t) && fin(r.coin) > 0) coins.set(hourBucket(okxOiKnownAt(r)), Number(r.coin));
  const H = hourBucket(at);
  const end = [H, H - 1, H - 2].find((h) => coins.has(h));
  if (end === undefined) return say(": no recent reading");
  const was = coins.get(end - windowH);
  if (was === undefined) return say(`: no reading ${windowH}h earlier`);
  return say(` ${signedPct((coins.get(end) / was - 1) * 100)}${end === H ? "" : ` · ${windowH}h to ${hhmm(end * 3_600_000)} UTC`} · both in coins`);
}

const bare = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
const fin = (v) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** hour → {price, oi}: the FIRST row in an hour wins (priceByHour's rule); price ≤ 0 skipped, OI ≤ 0 = unread (null). */
export function rowsByHour(hist) {
  const m = new Map();
  for (const r of Array.isArray(hist) ? hist : []) {
    const price = fin(r?.price);
    if (!(price > 0) || !Number.isFinite(Number(r?.t))) continue;
    const h = hourBucket(r.t);
    if (m.has(h)) continue;
    const oi = fin(r?.oi);
    m.set(h, { price, oi: oi > 0 ? oi : null });
  }
  return m;
}

/** The 4h change ending at hour h, in %: {x: price, y: OI}; null when either end lacks a real price or OI. */
export function changeAt(byHour, h, windowH = FLOW_WINDOW_H) {
  const a = byHour.get(h);
  const b = byHour.get(h - windowH);
  if (!a || !b || a.oi == null || b.oi == null) return null;
  return { x: ((a.price - b.price) / b.price) * 100, y: ((a.oi - b.oi) / b.oi) * 100 };
}

/** price ↑/↓ × OI ↑/↓ → a quadrant id; exactly 0 on either = null (on an axis). */
export function quadrantOf(x, y) {
  if (!(x !== 0 && y !== 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return x > 0 ? (y > 0 ? "NEW_LONGS" : "SHORT_COVERING") : (y > 0 ? "NEW_SHORTS" : "LONG_LIQUIDATION");
}

/**
 * @typedef {{ x:number, y:number, at:number }} FlowTrailPoint a trail point as measured: the 4h change ending at the hour whose bucket start is `at` (epoch ms)
 * @typedef {{ x:number, y:number, at:number }} FlowPlotTrailPoint a trail point on the plot, x and y in units on [-1, 1]; `at` as in FlowTrailPoint
 * @typedef {{ axis:string, side?:string }} FlowPaperRead one registered read holding an open paper trade on the coin (the table's row.reads entry)
 */

/**
 * One coin's series → its point, or why it isn't drawn.
 * @param {Array|null|undefined} hist oi:hist rows; null = the read failed; [] / undefined = nothing recorded
 * @param {number} [now] epoch ms
 * @param {number} [windowH] the window in hours (1, 4 or 24; default 4)
 * @param {number} [replayH] 0 = no replay series; N > 0 = also the change at each of the last N hours, as `replay`
 * @returns {{ now:{x:number,y:number}, trail:FlowTrailPoint[], at:number, replay?:FlowTrailPoint[] } | { unread:string } | { notRecorded:true }}
 *   trail = the 4h change 3, 2, 1 hours before the newest hour, oldest first. An hour with no real change is skipped, so each
 *   point carries its own `at` (epoch ms of its hour bucket) and a gap shows in the stamps, never in the index.
 */
export function coinFlow(hist, now = Date.now(), windowH = FLOW_WINDOW_H, replayH = 0) {
  if (hist === null) return { unread: "OI history unread" };
  if (!Array.isArray(hist) || hist.length === 0) return { notRecorded: true };
  const newest = hist.reduce((m, r) => (Number(r?.t) > m ? Number(r.t) : m), -Infinity);
  if (!Number.isFinite(newest)) return { notRecorded: true };
  if (now - newest > FLOW_STALE_MS) return { unread: `last OI row ${Math.floor((now - newest) / 3_600_000)}h old` };
  const byHour = rowsByHour(hist);
  const H = hourBucket(newest);
  const cur = changeAt(byHour, H, windowH);
  if (!cur) {
    const a = byHour.get(H);
    const b = byHour.get(H - windowH);
    if (!a) return { unread: "no price in the latest row" };
    if (!b) return { unread: `no row ${windowH}h earlier` };
    return { unread: "open interest not read" };
  }
  const trail = [];
  for (let k = FLOW_TRAIL_H; k >= 1; k--) { const p = changeAt(byHour, H - k, windowH); if (p) trail.push({ ...p, at: (H - k) * 3_600_000 }); }
  // The opt-in replay: the same change at each of the last `replayH` hours, oldest first. An hour with no real change is skipped,
  // its stamp simply absent, never filled in.
  /** @type {FlowTrailPoint[]} */
  const replay = [];
  for (let k = replayH - 1; k >= 0; k--) { const p = changeAt(byHour, H - k, windowH); if (p) replay.push({ ...p, at: (H - k) * 3_600_000 }); }
  return { now: cur, trail, at: H * 3_600_000, ...(replayH > 0 ? { replay } : {}) };
}

/**
 * The axis half-width: a nice number ≥ the 90th-percentile |value| (so one outlier cannot squash the rest), ≥ the window's floor.
 * @param {number[]} values
 * @param {number} [minCap] the narrowest axis (± %); default 0.5, the 4h floor
 * @param {readonly number[]} [nice] the rungs, ascending; default the 4h ladder
 * @returns {number}
 */
export function axisCap(values, minCap = FLOW_MIN_CAP_PCT, nice = NICE) {
  const a = values.filter(Number.isFinite).map(Math.abs).sort((p, q) => p - q);
  if (!a.length) return 1;
  const q90 = a[Math.min(a.length - 1, Math.ceil(a.length * 0.9) - 1)];
  const want = Math.max(minCap, q90 * 1.15);
  return nice.find((n) => n >= want) ?? Math.ceil(want / 50) * 50;
}

const unit = (v, cap) => Math.round(Math.max(-1, Math.min(1, v / cap)) * 1000) / 1000;
export const signedPct = (v, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}%`;
const capTick = (cap) => `${cap}%`;
const hhmm = (ms) => new Date(ms).toISOString().slice(11, 16);

/** The funding ring: read from the table's own column. state `past` = beyond the Intel tape's stated line (amber). */
export function fundingRing(row) {
  const f = row ? fin(row.funding8hPct) : null;
  if (f == null) return null;
  const past = f > FUNDING_LONGS_PCT || f < FUNDING_SHORTS_PCT;
  const sign = f > 0 ? 1 : f < 0 ? -1 : 0;
  const every = fundingEvery(row);
  const who = sign > 0 ? "longs pay" : sign < 0 ? "shorts pay" : "no one pays";
  return { state: past ? "past" : "in", sign, text: `Funding ${signedPct(f, 4)} / 8h${every ? ` (charged every ${every})` : ""} · ${who}${past ? " · past the stated line" : ""}` };
}

/**
 * The whole map.
 * @param {{ table: any, regime: any, hists: Record<string, Array|null|undefined>, okx?: Record<string, Array|null>|null, now?: number, window?: unknown, replay?: boolean }} input
 * `okx` = coin → OKX’s recorded rows (null = unread; a coin left out = OKX isn't recorded for it): adds `okx`, one line, to each point.
 * `window` is "1h" | "4h" | "24h" (anything else = 4h); `replay: true` adds `replay` (up to 24 hourly {x, y, at}) to each point. Neither
 * key appears on the default payload, so a request with no params is the same bytes as before the windows existed.
 * Each point carries `at` (epoch ms of its newest hour bucket), `trail` as Array<FlowPlotTrailPoint>, and `paperReads`
 * (Array<FlowPaperRead> when the paper runs were read, matching `paper`'s count; null when unread).
 *   table = GET /intel/table (null = unread); regime = GET /intel/regime (null = unread); hists = coin → oi:hist rows.
 * @returns {Record<string, any>} the served map; a non-default response also carries `window` and/or `replay: true`
 */
export function flowMap({ table, regime, hists = {}, okx = null, now = Date.now(), window: win = FLOW_DEFAULT_WINDOW, replay = false } = {}) {
  const W = FLOW_WINDOWS[flowWindow(win)];
  const wantReplay = replay === true;
  const copy = flowCopy(W.id);
  const unread = [];
  const rows = Array.isArray(table?.rows) ? table.rows : null;
  if (!rows) unread.push("markets");
  if (!regime || regime.ok === false) unread.push("regime");
  const paperRead = !!rows && !(table?.unread || []).includes("reads") && rows.every((r) => Array.isArray(r?.reads));
  if (rows && !paperRead) unread.push("paper runs");

  const raw = [];
  const listed = [];       // coins not drawn, each with why
  const noFunding = [];    // drawn, but funding unread
  const notRecorded = [];
  for (const r of rows || []) {
    const coin = bare(r?.coin);
    if (!coin) continue;
    const f = coinFlow(Object.prototype.hasOwnProperty.call(hists, coin) ? hists[coin] : undefined, now, W.hours, wantReplay ? FLOW_REPLAY_H : 0);
    if (f.notRecorded) { notRecorded.push(coin); continue; }
    if (f.unread) { listed.push({ coin, why: f.unread }); continue; }
    const ring = fundingRing(r);
    if (!ring) noFunding.push(coin);
    raw.push({ coin, f, ring, paper: paperRead ? r.reads.length : null, paperReads: paperRead ? r.reads.map((x) => ({ axis: x?.axis, side: x?.side })) : null });
  }

  const xCap = axisCap(raw.flatMap((p) => [p.f.now.x]), W.minCap, W.nice);
  const yCap = axisCap(raw.flatMap((p) => [p.f.now.y]), W.minCap, W.nice);
  const points = raw.map(({ coin, f, ring, paper, paperReads }) => {
    const q = quadrantOf(f.now.x, f.now.y);
    const offScale = Math.abs(f.now.x) > xCap || Math.abs(f.now.y) > yCap;
    const where = q ? Q_BY_ID[q].label : copy.flat;
    return {
      coin, quadrant: q, where,
      price: signedPct(f.now.x), oi: signedPct(f.now.y), mag: Math.abs(f.now.x),
      at: f.at,
      pos: { x: unit(f.now.x, xCap), y: unit(f.now.y, yCap) },
      trail: f.trail.map((t) => ({ x: unit(t.x, xCap), y: unit(t.y, yCap), at: t.at })),
      ...(wantReplay ? { replay: (f.replay || []).map((t) => ({ x: unit(t.x, xCap), y: unit(t.y, yCap), at: t.at })) } : {}),
      offScale,
      line: `${coin} · price ${signedPct(f.now.x)} · open interest ${signedPct(f.now.y)} · ${W.id} to ${hhmm(f.at)} UTC`,
      label: `${coin} · ${where}${offScale ? " · off the scale, drawn on the border" : ""}`,
      funding: ring,
      paper: paper == null ? null : paper,
      paperReads: paperReads == null ? null : paperReads,
      ...(okx ? { okx: okxLine(Object.prototype.hasOwnProperty.call(okx, coin) ? okx[coin] : undefined, f.at, W.hours) } : {}),
      paperLine: paper ? `${paper === 1 ? "A strategy holds" : `${paper} strategies hold`} an open paper trade here` : null,
    };
  }).map((pt) => ({ ...pt, detail: [pt.line, pt.okx, pt.funding?.text, pt.paperLine].filter(Boolean).join(" · ") }));

  // `members` = the Buckets view: each coin's own 4h price and OI change as finished strings, biggest price move first.
  const members = (pts) => [...pts].sort((a, b) => b.mag - a.mag || a.coin.localeCompare(b.coin)).map((p) => ({ coin: p.coin, price: p.price, oi: p.oi }));
  const groups = [...QUADRANTS.map((q) => { const pts = points.filter((p) => p.quadrant === q.id); return { id: q.id, label: q.label, line: q.line, axes: q.axes, coins: pts.map((p) => p.coin), members: members(pts) }; }),
    (() => { const pts = points.filter((p) => !p.quadrant); return { id: "ON_AXIS", label: copy.flat, line: ON_AXIS_LINE, axes: null, coins: pts.map((p) => p.coin), members: members(pts) }; })()]
    .filter((g) => g.coins.length || g.id !== "ON_AXIS");

  const unreadLines = [
    ...listed.map((l) => ({ coin: l.coin, what: "Open interest", why: l.why })),
    ...noFunding.map((coin) => ({ coin, what: "Funding", why: "funding unread, drawn without a ring" })),
  ];

  // The 2×2 under the plot, laid out like the plot's own corners (borst 2026-12-11): row 1 = top (OI up), row 2 = bottom.
  const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
  const grid = ["NEW_SHORTS", "NEW_LONGS", "LONG_LIQUIDATION", "SHORT_COVERING"].map((id) => byId[id]);
  const flat = byId.ON_AXIS || null;
  const missingN = listed.length + notRecorded.length;
  const partN = noFunding.length;
  const missing = {
    count: missingN + partN,
    label: missingN + partN === 0 ? null
      : [missingN ? `Not drawn (${missingN})` : null, partN ? `funding unread (${partN})` : null].filter(Boolean).join(" · "),
  };

  return {
    v: 1, builtAt: now, note: FLOW_NOTE, sub: copy.sub, head: copy.head,
    grid, flat, missing,
    scale: `Scale: price ±${capTick(xCap)} across · open interest ±${capTick(yCap)} up · a point past it is drawn on the border, hollow`,
    axes: { x: `Price, ${W.id}`, y: `Open interest, ${W.id}`, xCap: capTick(xCap), yCap: capTick(yCap) },
    quadrants: QUADRANTS,
    points: points.map(({ mag, ...p }) => p), groups,
    unreadCoins: unreadLines,
    notRecorded: { coins: notRecorded, line: notRecorded.length ? `No open-interest history recorded for ${notRecorded.length} ${notRecorded.length === 1 ? "market" : "markets"} on the table: ${notRecorded.join(", ")}` : null },
    regime: regime && regime.ok !== false
      ? { line: regimeLine(regime), trend: regime.trend?.state ?? null, vol: regime.vol?.state ?? null, macro: regime.macro?.state ?? null, stale: !!regime.stale, note: REGIME_NOTE }
      : { line: regimeLine(null), trend: null, vol: null, macro: null, stale: false, note: REGIME_NOTE },
    legend: [
      copy.sub,
      ...(okx ? [OKX_LEGEND] : []),
      copy.trail,
      `Ring = funding (dashed when shorts pay); white past ${signedPct(FUNDING_LONGS_PCT)} / ${signedPct(FUNDING_SHORTS_PCT)} per 8h`,
      "Diamond = a strategy holds an open paper trade on this coin",
    ],
    unread,
    plotted: points.length,
    total: rows ? rows.length : 0,
    ...(W.id !== FLOW_DEFAULT_WINDOW ? { window: W.id } : {}),
    ...(wantReplay ? { replay: true } : {}),
  };
}
