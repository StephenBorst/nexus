// Volume surges (borst 2026-12-04; rules app/lib/volumeSurge.mjs). Shadow week done, GRADUATED to the Wire 2026-12-11. On the */5 cron: each allowlisted
// market Orderly lists (read live from its all-markets board, so a market it drops or adds shows up by name) gets its
// own baseline from 20 days of public 15-minute bars (kept 6h in LAB_STORE `surge:lines:v1:{COIN}`), and its last
// closed bar is checked against it. Firing bars go into the event log `surge:state:v1` (8 days, updated in place).
// The log is read by `GET /intel/surge/shadow` (read-only) and by the Wire (routes-wire.mjs → surgeWireRows: plain words,
// no direction, at most 3 rows a UTC day). Still no bell, push or Telegram until the rule is pre-registered. This runner
// writes only its own KV keys; it moves, signs and trades nothing.
// The 15m track is BTC / ETH / SOL (NVDA dropped 2026-12-11: about a quarter of its 15-minute bars carry no volume). The 1h track (XAU / XAG / NAS100 / SPX500) is RETIRED (borst
// 2026-12-11, ship-or-kill after its week): 0 events in 7 days, 20–39% of its hourly bars carried no volume, so its own
// 99th-percentile line sat at 966× to 8,352× normal volume, a line no real hour reaches. Its keys (`surge:1h:*`) age out.

import {
  SURGE_GROUPS, BASELINE_DAYS, TRACK_15M, ATR_BARS, RVOL_PCT, IMPULSE_ATR, MACRO_NEAR_MS,
  SLOT_MIN_SAMPLES, SHADOW_DAYS, SHADOW_TARGET_PER_DAY, SURGE_LINE,
  surgeSymbol, surgeLines, surgeLinesDiag, evaluateBar, mergeSurges, surgeView, shadowReport,
} from "../../app/lib/volumeSurge.mjs";
import { orderlyGet, mapLimit, ORDERLY_CONCURRENCY, whyFailed } from "./orderlyGet.mjs";
import { json } from "./shared.mjs";

const ORDERLY = "https://api-evm.orderly.org";
const DAY = 86_400_000;
export const SURGE_STATE_KEY = "surge:state:v1";
export const SURGE_START_KEY = "surge:shadow:start:v1";
export const surgeLinesKey = (coin) => `surge:lines:v2:${coin}`; // v2 (2026-12-04): + `diag`
export const SURGE_LINES_TTL_MS = 6 * 3600_000;
export const SURGE_CHUNK_DAYS = 5;        // one /tv/history read covers 5 days of 15-minute bars (480)
export const SURGE_RECENT_BARS = ATR_BARS + 4;
export const SURGE_REBUILDS_PER_RUN = 2;  // baselines rebuilt per run per track at most: spreads the load

/** Orderly bars with volume at a resolution ("15" | "60"), [{t, o, h, l, c, v}] oldest first; a refused read = []. */
export async function readBars(coin, fromMs, toMs, { get = orderlyGet, resolution = "15" } = {}) {
  const url = `${ORDERLY}/tv/history?symbol=${surgeSymbol(coin)}&resolution=${resolution}&from=${Math.floor(fromMs / 1000)}&to=${Math.ceil(toMs / 1000)}`;
  try {
    const d = await get(url);
    if (!d || d.s !== "ok" || !Array.isArray(d.t)) return [];
    const out = [];
    for (let i = 0; i < d.t.length; i++) {
      out.push({ t: Number(d.t[i]) * 1000, o: Number(d.o?.[i]), h: Number(d.h?.[i]), l: Number(d.l?.[i]), c: Number(d.c?.[i]), v: Number(d.v?.[i]) });
    }
    return out;
  } catch { return []; }
}
/** Orderly 15-minute bars (the 15m track). */
export const readBars15 = (coin, fromMs, toMs, opts = {}) => readBars(coin, fromMs, toMs, { ...opts, resolution: "15" });

/** Each track's keys + reads. The 15m entry is the shadow as it shipped (keys unchanged). */
export const SURGE_TRACK_IO = Object.freeze({
  "15m": Object.freeze({ track: TRACK_15M, stateKey: SURGE_STATE_KEY, linesKey: surgeLinesKey, runStartKey: null, chunkDays: SURGE_CHUNK_DAYS, getBars: readBars15 }),
});

async function readJson(kv, key, fallback) {
  try { return JSON.parse((await kv.get(key)) || "null") ?? fallback; } catch { return fallback; }
}

async function linesFor(kv, coin, now, getBars, budget, io) {
  const { track, linesKey, chunkDays } = io;
  const hit = await readJson(kv, linesKey(coin), null);
  if (hit && now - (hit.at || 0) < SURGE_LINES_TTL_MS) return hit.lines;
  // Over this run's rebuild budget: an expired baseline still serves (it moves slowly); none yet = skip this run.
  if (budget.left <= 0) return hit ? hit.lines : undefined;
  budget.left -= 1;
  const bars = [];
  for (let to = now; to > now - (BASELINE_DAYS + 1) * DAY; to -= chunkDays * DAY) {
    bars.push(...await getBars(coin, to - chunkDays * DAY, to));
  }
  const lines = surgeLines(bars, { now, track });
  const diag = surgeLinesDiag(bars, { now, track });
  // A market with too little history is kept as null for the same 6h, so it isn't re-read every run; `diag` says why.
  try { await kv.put(linesKey(coin), JSON.stringify({ at: now, lines, diag }), { expirationTtl: 86_400 }); } catch { /* best-effort */ }
  return lines;
}

async function startOnce(kv, key, now) {
  let at = Number(await kv.get(key));
  if (!Number.isFinite(at) || at <= 0) { at = now; try { await kv.put(key, String(now)); } catch { /* best-effort */ } }
  return at;
}

/**
 * One run of one track ("15m", the only one since the 1h track retired 2026-12-11). deps: listed() → Orderly's symbols (a Set; empty = unread, then every
 * market on the track is tried), getBars(coin, from, to) (default: the track's own resolution), macro() → calendar MACRO
 * rows ([{at, title}]) or null.
 */
export async function runSurgeWatch(env, { now = Date.now(), track = "15m", listed = async () => new Set(), getBars, macro = async () => null, mapOpts } = {}) {
  const io = SURGE_TRACK_IO[track];
  if (!io) throw new Error(`unknown surge track ${track}`);
  getBars = getBars ?? io.getBars;
  const kv = env.LAB_STORE;
  const T = io.track;
  await startOnce(kv, SURGE_START_KEY, now); // the one shadow clock
  if (io.runStartKey) await startOnce(kv, io.runStartKey, now);
  let symbols = new Set();
  try { symbols = await listed(); } catch { symbols = new Set(); }
  const missing = symbols.size ? T.coins.filter((c) => !symbols.has(surgeSymbol(c))) : [];
  const coins = T.coins.filter((c) => !missing.includes(c));
  const hits = [], checked = {}, unread = [];
  const budget = { left: SURGE_REBUILDS_PER_RUN };
  await mapLimit(coins, ORDERLY_CONCURRENCY, async (coin) => {
    try {
      const lines = await linesFor(kv, coin, now, getBars, budget, io);
      if (lines === undefined) { checked[coin] = "baseline queued"; return; }
      const recent = await getBars(coin, now - (SURGE_RECENT_BARS + 1) * T.barMs, now);
      if (!recent.length) { unread.push(coin); return; }
      const r = evaluateBar(lines, recent, { now, track: T });
      checked[coin] = r.why ?? (r.fired ? "fired" : "quiet");
      if (r.fired) hits.push({ coin, t: r.t, rvol: r.rvol, movePct: r.movePct, impulse: r.impulse });
    } catch (e) { unread.push(coin); checked[coin] = `error: ${whyFailed(e)}`; }
  }, mapOpts);
  const prev = await readJson(kv, io.stateKey, { events: [], seen: {} });
  const { state, created, updated } = mergeSurges(prev, hits, { now, track: T });
  // The macro note is frozen on the event once one is found (the calendar keeps 6h of past releases).
  if (created.length || updated.length) {
    let cal = null;
    try { cal = await macro(); } catch { cal = null; }
    for (const e of state.events) {
      if (!created.includes(e.id) && !updated.includes(e.id)) continue;
      const v = surgeView(e, { macro: cal, now, track: T });
      if (v.macro && !e.macro) e.macro = v.macro;
    }
  }
  state.run = { at: now, missing, unread, checked };
  try { await kv.put(io.stateKey, JSON.stringify(state), { expirationTtl: 9 * 86_400 }); } catch { /* best-effort */ }
  return { track, checked: coins.length, hits: hits.length, created: created.length, updated: updated.length, missing, unread };
}

/** The rules as served, per track (one copy, from the rules module). */
const rulesFor = (T) => Object.freeze({
  bar: T.label, baselineDays: BASELINE_DAYS, slotMinSamples: SLOT_MIN_SAMPLES, rvolPct: RVOL_PCT, lineMinRvols: T.lineMinRvols,
  atrBars: ATR_BARS, impulseAtr: IMPULSE_ATR, joinMin: T.joinMs / 60_000, macroNearMin: MACRO_NEAR_MS / 60_000,
  shadowDays: SHADOW_DAYS, targetPerDay: SHADOW_TARGET_PER_DAY,
  groups: SURGE_GROUPS.map((g) => ({ id: g.id, name: g.name, coins: g.coins.filter((c) => T.coins.includes(c)) }))
    .filter((g) => g.coins.length).map((g) => ({ ...g, symbols: g.coins.map(surgeSymbol) })),
});
export const SURGE_RULES = rulesFor(TRACK_15M);
/** NVDA left the 15m track at graduation (its keys `surge:lines:v2:NVDA` age out; its old events are never shown on the Wire). */
export const SURGE_NVDA_DROPPED = Object.freeze({
  at: "2026-12-11", coin: "NVDA",
  why: "About a quarter of its 15-minute bars carry no volume, so its line sits far above what a real bar reaches. 2 of the shadow week's 3 events were NVDA.",
});
/** What the route says about the retired 1h track, so a reader never takes its absence for an unread board. */
export const SURGE_1H_RETIRED = Object.freeze({
  at: "2026-12-11", coins: Object.freeze(["XAU", "XAG", "NAS100", "SPX500"]),
  why: "0 events in 7 days. 20–39% of its hourly bars had no volume, so its line sat at 966× to 8,352× normal volume. Retired, not wired.",
});

async function trackBlock(kv, io, start, now) {
  const T = io.track;
  const state = await readJson(kv, io.stateKey, { events: [], seen: {} });
  const runStart = io.runStartKey ? (Number(await kv.get(io.runStartKey)) || null) : start;
  const lines = {};
  for (const c of T.coins) {
    const hit = await readJson(kv, io.linesKey(c), null);
    lines[c] = hit ? { rvolLine: hit.lines ? Number(hit.lines.rvolLine.toFixed(2)) : null, samples: hit.lines?.samples ?? null, at: hit.at,
      why: hit.lines ? null : "not enough history with volume", diag: hit.diag ?? null } : null;
  }
  const events = (state.events ?? []).filter((e) => now - e.first <= SHADOW_DAYS * DAY)
    .map((e) => ({ ...surgeView(e, { now, track: T }), macro: e.macro ?? null })).sort((a, b) => b.first - a.first);
  return {
    report: shadowReport(state.events ?? [], { start, now, countFrom: runStart ?? start }), events,
    markets: { missing: state.run?.missing ?? null, unread: state.run?.unread ?? null, checked: state.run?.checked ?? null, lastRun: state.run?.at ?? null },
    lines, liveSince: runStart,
  };
}

/** GET /intel/surge/shadow: the log as stored (read-only, never builds or reads Orderly). Top level = the 15m
 *  track; `retired.oneHour` says why the 1h track is gone and `retired.nvda15m` why NVDA left the 15m track (v3, 2026-12-11). */
export async function handleSurgeShadow(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "surge" && parts[2] === "shadow" && !parts[3] && request.method === "GET")) return null;
  const kv = env.LAB_STORE;
  const start = Number(await kv.get(SURGE_START_KEY)) || null;
  const m15 = await trackBlock(kv, SURGE_TRACK_IO["15m"], start, now);
  return json({
    v: 3, mode: "shadow", line: SURGE_LINE, builtAt: now, start, rules: SURGE_RULES,
    report: m15.report, events: m15.events, markets: m15.markets, lines: m15.lines,
    retired: { oneHour: SURGE_1H_RETIRED, nvda15m: SURGE_NVDA_DROPPED },
  }, request);
}
