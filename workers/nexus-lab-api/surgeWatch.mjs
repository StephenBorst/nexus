// Volume surges, SHADOW mode (borst 2026-12-04; rules app/lib/volumeSurge.mjs). On the */5 cron: each allowlisted
// market Orderly lists (read live from its all-markets board, so a market it drops or adds shows up by name) gets its
// own baseline from 20 days of public 15-minute bars (kept 6h in LAB_STORE `surge:lines:v1:{COIN}`), and its last
// closed bar is checked against it. Firing bars go into the event log `surge:state:v1` (8 days, updated in place).
// SHADOW: KV only. No Wire row, no bell, no push, no Telegram: nothing reads this log but `GET /intel/surge/shadow`,
// read-only, so the rate can be checked for 7 days before any row is shown. Moves, signs and trades nothing.
// TWO TRACKS (borst 2026-12-04, option B): the 15m track (BTC / ETH / SOL / NVDA) runs exactly as before, same keys; the
// 1h track (XAU / XAG / NAS100 / SPX500, too thin on 15m) keeps its own keys (`surge:1h:*`), reads 1-hour bars, and
// ends on the same 7-day clock (`surge:shadow:start:v1`); its own first run is `surge:1h:start:v1`.

import {
  SURGE_GROUPS, BASELINE_DAYS, TRACK_15M, TRACK_1H, ATR_BARS, RVOL_PCT, IMPULSE_ATR, MACRO_NEAR_MS,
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
export const SURGE_1H_STATE_KEY = "surge:1h:state:v1";
export const SURGE_1H_START_KEY = "surge:1h:start:v1";
export const surge1hLinesKey = (coin) => `surge:1h:lines:v1:${coin}`;
export const SURGE_LINES_TTL_MS = 6 * 3600_000;
export const SURGE_CHUNK_DAYS = 5;        // one /tv/history read covers 5 days of 15-minute bars (480)
export const SURGE_1H_CHUNK_DAYS = 7;     // … or 7 days of 1-hour bars (168): 3 reads for the 21 days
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
/** Orderly 1-hour bars (the 1h track). */
export const readBars60 = (coin, fromMs, toMs, opts = {}) => readBars(coin, fromMs, toMs, { ...opts, resolution: "60" });

/** Each track's keys + reads. The 15m entry is the shadow as it shipped (keys unchanged). */
export const SURGE_TRACK_IO = Object.freeze({
  "15m": Object.freeze({ track: TRACK_15M, stateKey: SURGE_STATE_KEY, linesKey: surgeLinesKey, runStartKey: null, chunkDays: SURGE_CHUNK_DAYS, getBars: readBars15 }),
  "1h": Object.freeze({ track: TRACK_1H, stateKey: SURGE_1H_STATE_KEY, linesKey: surge1hLinesKey, runStartKey: SURGE_1H_START_KEY, chunkDays: SURGE_1H_CHUNK_DAYS, getBars: readBars60 }),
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
 * One run of one track ("15m" default, or "1h"). deps: listed() → Orderly's symbols (a Set; empty = unread, then every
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
export const SURGE_1H_RULES = rulesFor(TRACK_1H);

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

/** GET /intel/surge/shadow: the shadow log as stored (read-only, never builds or reads Orderly). Top level = the 15m
 *  track as it shipped; `oneHour` = the 1h track, on the same clock. */
export async function handleSurgeShadow(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "surge" && parts[2] === "shadow" && !parts[3] && request.method === "GET")) return null;
  const kv = env.LAB_STORE;
  const start = Number(await kv.get(SURGE_START_KEY)) || null;
  const m15 = await trackBlock(kv, SURGE_TRACK_IO["15m"], start, now);
  const h1 = await trackBlock(kv, SURGE_TRACK_IO["1h"], start, now);
  return json({
    v: 2, mode: "shadow", line: SURGE_LINE, builtAt: now, start, rules: SURGE_RULES,
    report: m15.report, events: m15.events, markets: m15.markets, lines: m15.lines,
    oneHour: { start, liveSince: h1.liveSince, rules: SURGE_1H_RULES, report: h1.report, events: h1.events, markets: h1.markets, lines: h1.lines },
  }, request);
}
