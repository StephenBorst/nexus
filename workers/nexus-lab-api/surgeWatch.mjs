// Volume surges, SHADOW mode (borst 2026-12-04; rules app/lib/volumeSurge.mjs). On the */5 cron: each allowlisted
// market Orderly lists (read live from its all-markets board, so a market it drops or adds shows up by name) gets its
// own baseline from 20 days of public 15-minute bars (kept 6h in LAB_STORE `surge:lines:v1:{COIN}`), and its last
// closed bar is checked against it. Firing bars go into the event log `surge:state:v1` (8 days, updated in place).
// SHADOW: KV only. No Wire row, no bell, no push, no Telegram: nothing reads this log but `GET /intel/surge/shadow`,
// read-only, so the rate can be checked for 7 days before any row is shown. Moves, signs and trades nothing.

import {
  SURGE_COINS, SURGE_GROUPS, BAR_MS, BASELINE_DAYS, ATR_BARS, RVOL_PCT, IMPULSE_ATR, SURGE_JOIN_MS, MACRO_NEAR_MS,
  SLOT_MIN_SAMPLES, LINE_MIN_RVOLS, SHADOW_DAYS, SHADOW_TARGET_PER_DAY, SURGE_LINE,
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
export const SURGE_REBUILDS_PER_RUN = 2;  // 20-day baselines rebuilt per run at most (5 reads each): spreads the load

/** Orderly 15-minute bars with volume, [{t, o, h, l, c, v}] oldest first; a refused read = [] (never a guess). */
export async function readBars15(coin, fromMs, toMs, { get = orderlyGet } = {}) {
  const url = `${ORDERLY}/tv/history?symbol=${surgeSymbol(coin)}&resolution=15&from=${Math.floor(fromMs / 1000)}&to=${Math.ceil(toMs / 1000)}`;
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

async function readJson(kv, key, fallback) {
  try { return JSON.parse((await kv.get(key)) || "null") ?? fallback; } catch { return fallback; }
}

async function linesFor(kv, coin, now, getBars, budget) {
  const hit = await readJson(kv, surgeLinesKey(coin), null);
  if (hit && now - (hit.at || 0) < SURGE_LINES_TTL_MS) return hit.lines;
  // Over this run's rebuild budget: an expired baseline still serves (it moves slowly); none yet = skip this run.
  if (budget.left <= 0) return hit ? hit.lines : undefined;
  budget.left -= 1;
  const bars = [];
  for (let to = now; to > now - (BASELINE_DAYS + 1) * DAY; to -= SURGE_CHUNK_DAYS * DAY) {
    bars.push(...await getBars(coin, to - SURGE_CHUNK_DAYS * DAY, to));
  }
  const lines = surgeLines(bars, { now });
  const diag = surgeLinesDiag(bars, { now });
  // A market with too little history is kept as null for the same 6h, so it isn't re-read every run; `diag` says why.
  try { await kv.put(surgeLinesKey(coin), JSON.stringify({ at: now, lines, diag }), { expirationTtl: 86_400 }); } catch { /* best-effort */ }
  return lines;
}

/**
 * One run. deps: listed() → Orderly's symbols (a Set; empty = unread, then every allowlisted market is tried),
 * getBars(coin, from, to), macro() → calendar MACRO rows ([{at, title}]) or null.
 */
export async function runSurgeWatch(env, { now = Date.now(), listed = async () => new Set(), getBars = readBars15, macro = async () => null, mapOpts } = {}) {
  const kv = env.LAB_STORE;
  let start = Number(await kv.get(SURGE_START_KEY));
  if (!Number.isFinite(start) || start <= 0) { start = now; try { await kv.put(SURGE_START_KEY, String(now)); } catch { /* best-effort */ } }
  let symbols = new Set();
  try { symbols = await listed(); } catch { symbols = new Set(); }
  const missing = symbols.size ? SURGE_COINS.filter((c) => !symbols.has(surgeSymbol(c))) : [];
  const coins = SURGE_COINS.filter((c) => !missing.includes(c));
  const hits = [], checked = {}, unread = [];
  const budget = { left: SURGE_REBUILDS_PER_RUN };
  await mapLimit(coins, ORDERLY_CONCURRENCY, async (coin) => {
    try {
      const lines = await linesFor(kv, coin, now, getBars, budget);
      if (lines === undefined) { checked[coin] = "baseline queued"; return; }
      const recent = await getBars(coin, now - (SURGE_RECENT_BARS + 1) * BAR_MS, now);
      if (!recent.length) { unread.push(coin); return; }
      const r = evaluateBar(lines, recent, { now });
      checked[coin] = r.why ?? (r.fired ? "fired" : "quiet");
      if (r.fired) hits.push({ coin, t: r.t, rvol: r.rvol, movePct: r.movePct, impulse: r.impulse });
    } catch (e) { unread.push(coin); checked[coin] = `error: ${whyFailed(e)}`; }
  }, mapOpts);
  const prev = await readJson(kv, SURGE_STATE_KEY, { events: [], seen: {} });
  const { state, created, updated } = mergeSurges(prev, hits, { now });
  // The macro note is frozen on the event once one is found (the calendar keeps 6h of past releases).
  if (created.length || updated.length) {
    let cal = null;
    try { cal = await macro(); } catch { cal = null; }
    for (const e of state.events) {
      if (!created.includes(e.id) && !updated.includes(e.id)) continue;
      const v = surgeView(e, { macro: cal, now });
      if (v.macro && !e.macro) e.macro = v.macro;
    }
  }
  state.run = { at: now, missing, unread, checked };
  try { await kv.put(SURGE_STATE_KEY, JSON.stringify(state), { expirationTtl: 9 * 86_400 }); } catch { /* best-effort */ }
  return { checked: coins.length, hits: hits.length, created: created.length, updated: updated.length, missing, unread };
}

/** The rules as served (one copy, from the rules module). */
export const SURGE_RULES = Object.freeze({
  bar: "15m", baselineDays: BASELINE_DAYS, slotMinSamples: SLOT_MIN_SAMPLES, rvolPct: RVOL_PCT, lineMinRvols: LINE_MIN_RVOLS,
  atrBars: ATR_BARS, impulseAtr: IMPULSE_ATR, joinMin: SURGE_JOIN_MS / 60_000, macroNearMin: MACRO_NEAR_MS / 60_000,
  shadowDays: SHADOW_DAYS, targetPerDay: SHADOW_TARGET_PER_DAY,
  groups: SURGE_GROUPS.map((g) => ({ id: g.id, name: g.name, coins: [...g.coins], symbols: g.coins.map(surgeSymbol) })),
});

/** GET /intel/surge/shadow: the shadow log as stored (read-only, never builds or reads Orderly). */
export async function handleSurgeShadow(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "surge" && parts[2] === "shadow" && !parts[3] && request.method === "GET")) return null;
  const kv = env.LAB_STORE;
  const state = await readJson(kv, SURGE_STATE_KEY, { events: [], seen: {} });
  const start = Number(await kv.get(SURGE_START_KEY)) || null;
  const lines = {};
  for (const c of SURGE_COINS) {
    const hit = await readJson(kv, surgeLinesKey(c), null);
    lines[c] = hit ? { rvolLine: hit.lines ? Number(hit.lines.rvolLine.toFixed(2)) : null, samples: hit.lines?.samples ?? null, at: hit.at,
      why: hit.lines ? null : "not enough history with volume", diag: hit.diag ?? null } : null;
  }
  const events = (state.events ?? []).filter((e) => now - e.first <= SHADOW_DAYS * DAY)
    .map((e) => ({ ...surgeView(e, { now }), macro: e.macro ?? null })).sort((a, b) => b.first - a.first);
  return json({
    v: 1, mode: "shadow", line: SURGE_LINE, builtAt: now, start, rules: SURGE_RULES,
    report: shadowReport(state.events ?? [], { start, now }), events,
    markets: { missing: state.run?.missing ?? null, unread: state.run?.unread ?? null, checked: state.run?.checked ?? null, lastRun: state.run?.at ?? null },
    lines,
  }, request);
}
