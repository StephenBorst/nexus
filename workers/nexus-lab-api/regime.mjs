// Market regime: the snapshot, the forward-only stamp ledger and GET /intel/regime (borst 2026-12-05, Phase 1).
// Rules + words: app/lib/regimeLine.mjs. Tests: regime.test.mjs.
//
// Every */5 minutes (index.js) this job:
//   1. reads BTC's recorded hourly tape (candle:hist:PERP_BTC_USDC, NEXUS_AGENT) and the high-impact US releases on
//      /intel/calendar, and stores the regime NOW in LAB_STORE `intel:regime:v1`;
//   2. stamps every registered read's NEW paper entries and NEW live signals (the signal its own paper agent sees) with
//      the regime AT THE ITEM'S OWN TIME, into LAB_STORE `regime:stamps:v1:{YYYY-MM}` (the month of the item's time).
// Forward-only: an item whose own time is before `regime:stamps:start:v1` (set by the first run) is never stamped; a
// stamp is written once and never rewritten. Nothing frozen or signed is read or touched: exec's agent:state stays
// exec's (read only), no grade, no judgment page, no /proof hash moves. Everything here is reconstructible from public
// data (Orderly's hourly bars + the calendar), so a stamp can be re-derived by anyone.
import { hourMap, trend4hByHour } from "./explorerReads.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { REGIME_RULES, REGIME_NOTE, regimeLine } from "../../app/lib/regimeLine.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withLock, LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";

const H = 3600000;
const MIN = 60000;
export const REGIME_KEY = "intel:regime:v1";
export const STAMPS_START_KEY = "regime:stamps:start:v1";
export const stampsKey = (month) => `regime:stamps:v1:${month}`;
// v1 (2026-12-05 03:10Z deploy) EXTREME ≥ 90th · v2 (same day, borst) EXTREME ≥ 95th. Every stamp carries its `rv`, so a
// study reads one version; stamps are never rewritten.
export const REGIME_RULE_VERSION = 2;
export const STAMP_WAIT_MS = 3 * H;      // an item waits for its bar / the calendar this long, then is stamped as unread
export const REGIME_STALE_MS = 20 * MIN; // a stored snapshot older than this is served marked `stale`

const monthOf = (t) => new Date(t).toISOString().slice(0, 7);
const ms = (x) => { if (x == null) return null; const n = typeof x === "number" ? x : Date.parse(x); return Number.isFinite(n) ? n : null; };
const coinOf = (sym) => String(sym || "").replace(/^PERP_/i, "").replace(/_USDC$/i, "").toUpperCase();

/**
 * hour → { atrPct, pct, n, state, barClose } at each hourly bar's close: the last COMPLETE UTC 4h bar closed at or
 * before it (all four hours present, as trend4hByHour), its ATR-14 = the mean of the last 14 true ranges between
 * consecutive complete 4h bars, as a fraction of its close; ranked against the last `volWindowBars` such values (itself
 * included): pct = 100 × (values ≤ it) ÷ n. State null until `volMinBars` values exist.
 */
export function volByHour(hm, rules = REGIME_RULES) {
  const hours = [...hm.keys()].sort((a, b) => a - b);
  const out = new Map();
  const bars = [];
  const trs = [];
  const atrs = [];
  let cur = null;
  for (const hr of hours) {
    if (hr % 4 === 3) {
      const w = [hr - 3, hr - 2, hr - 1, hr].map((k) => hm.get(k));
      if (w.every(Boolean)) {
        const bar = { h: Math.max(...w.map((x) => x.h)), l: Math.min(...w.map((x) => x.l)), c: w[3].c };
        const prev = bars[bars.length - 1];
        bars.push(bar);
        if (prev) {
          trs.push(Math.max(bar.h - bar.l, Math.abs(bar.h - prev.c), Math.abs(bar.l - prev.c)));
          if (trs.length >= rules.atrBars) {
            const last = trs.slice(-rules.atrBars);
            const atrPct = last.reduce((s, x) => s + x, 0) / rules.atrBars / bar.c;
            atrs.push(atrPct);
            const win = atrs.slice(-rules.volWindowBars);
            const n = win.length;
            const pct = n >= rules.volMinBars ? Math.round((100 * win.filter((x) => x <= atrPct).length) / n) : null;
            const state = pct == null ? null : pct <= rules.lowPct ? "LOW" : pct >= rules.extremePct ? "EXTREME" : "NORMAL";
            cur = { atrPct: Math.round(atrPct * 1e6) / 1e6, pct, n, state, barClose: (hr + 1) * H };
          }
        }
      }
    }
    out.set(hr, cur);
  }
  return out;
}

/** The 4h close each trend value came from: hour → close time of the last complete 4h bar at or before it. */
function trendBarByHour(hm) {
  const out = new Map();
  let last = null;
  for (const hr of [...hm.keys()].sort((a, b) => a - b)) {
    if (hr % 4 === 3 && [hr - 3, hr - 2, hr - 1].every((k) => hm.has(k))) last = (hr + 1) * H;
    out.set(hr, last);
  }
  return out;
}

/** The high-impact US releases from /intel/calendar rows: [{ at, title }]. null in = null out (unread). */
export function highImpactMacro(events, rules = REGIME_RULES) {
  if (!Array.isArray(events)) return null;
  return events
    .filter((e) => e && e.kind === "MACRO" && e.impact === rules.macroImpact && Number.isFinite(Number(e.at)))
    .map((e) => ({ at: Number(e.at), title: String(e.title || "") }))
    .sort((a, b) => a.at - b.at);
}

/** ACTIVE when t falls from 15 min before to 30 min after a release; the release named. null when unread. */
export function macroAt(t, macro, rules = REGIME_RULES) {
  if (!Array.isArray(macro)) return { state: null, event: null };
  const hit = macro.find((m) => t >= m.at - rules.macroBeforeMin * MIN && t <= m.at + rules.macroAfterMin * MIN);
  return { state: hit ? "ACTIVE" : "CLEAR", event: hit ? { at: hit.at, title: hit.title } : null };
}

/** Everything the regime reads, built once from BTC's hourly tape: { hm, trend, trendBar, vol }. */
export function regimeInputs(btcCandles, rules = REGIME_RULES) {
  const hm = hourMap(btcCandles || []);
  return { hm, trend: trend4hByHour(hm), trendBar: trendBarByHour(hm), vol: volByHour(hm, rules) };
}

/**
 * The regime at time t (ms): the hourly bar that closed at or before t (hour floor(t/H) − 1, trendGate.trendLabel's
 * rule) gives the trend and vol; the calendar gives macro. `ready` = that bar is recorded (nothing after t is read).
 */
export function regimeAt(t, inputs, macro, rules = REGIME_RULES) {
  const h = Math.floor(t / H) - 1;
  const ready = inputs.hm.has(h);
  const v = ready ? inputs.vol.get(h) : null;
  return {
    ready,
    trend: { state: ready ? inputs.trend.get(h) ?? null : null, barClose: ready ? inputs.trendBar.get(h) ?? null : null },
    vol: { state: v?.state ?? null, pct: v?.pct ?? null, atrPct: v?.atrPct ?? null, barClose: v?.barClose ?? null },
    macro: macroAt(t, macro, rules),
  };
}

/** The snapshot now: the newest recorded bar (stale past `staleBarH` = trend / vol unread), the next release named. */
export function regimeSnapshot(inputs, macro, now, rules = REGIME_RULES) {
  const hours = [...inputs.hm.keys()];
  const newest = hours.length ? Math.max(...hours) : null;
  const barClose = newest == null ? null : (newest + 1) * H;
  const fresh = barClose != null && now - barClose <= rules.staleBarH * H;
  const at = fresh ? regimeAt(barClose + 1, inputs, macro, rules) : null;
  const next = Array.isArray(macro) ? macro.find((m) => m.at > now) ?? null : null;
  const snap = {
    v: 1, rv: REGIME_RULE_VERSION, builtAt: now, lastBarClose: barClose,
    trend: at ? at.trend : { state: null, barClose: null },
    vol: at ? at.vol : { state: null, pct: null, atrPct: null, barClose: null },
    macro: macroAt(now, macro, rules),
    nextMacro: next,
    unread: [...(!fresh ? ["btc tape"] : []), ...(!Array.isArray(macro) ? ["calendar"] : [])],
  };
  return { ...snap, line: regimeLine(snap), note: REGIME_NOTE, rules };
}

/** The items to stamp from one read's run: its paper entries (open + closed rows) and its live signal. Forward of start. */
export function runItems(axis, state, signal, start) {
  const items = [];
  const add = (kind, sym, dir, t) => {
    const side = dir === "SHORT" ? "SHORT" : dir === "LONG" ? "LONG" : null;
    if (!side || !sym || !Number.isFinite(t) || t < start) return;
    const coin = coinOf(sym);
    items.push({ id: `${kind === "paper" ? "p" : "s"}:${axis}:${coin}:${side}:${t}`, kind, read: axis, coin, side, t });
  };
  if (state && typeof state === "object") {
    const p = state.current_position;
    if (p && p.paper && !p.dry) add("paper", p.symbol, p.direction, ms(p.opened_at));
    for (const r of Array.isArray(state.paper_trades) ? state.paper_trades : []) add("paper", r?.symbol, r?.direction, ms(r?.opened_at));
  }
  if (signal && typeof signal === "object" && signal.symbol) add("signal", signal.symbol, signal.direction, ms(signal.sourceT));
  return items;
}

/** One stamp: the item + the regime at its own time. null = wait (its bar or the calendar not read yet, < 3h old). */
export function stampFor(item, inputs, macro, now, rules = REGIME_RULES) {
  const r = regimeAt(item.t, inputs, macro, rules);
  const waiting = !r.ready || r.macro.state == null;
  if (waiting && now - item.t < STAMP_WAIT_MS) return null;
  return {
    ...item, rv: REGIME_RULE_VERSION, stampedAt: now,
    trend: r.trend.state, trendBar: r.trend.barClose,
    vol: r.vol.state, volPct: r.vol.pct,
    macro: r.macro.state, ...(r.macro.event ? { macroEvent: r.macro.event } : {}),
  };
}

const readJson = async (kv, key) => { try { const raw = await kv.get(key); return raw ? JSON.parse(raw) : null; } catch { return null; } };

/** The five-minute job. deps: dispatch (the worker's own handler, for /intel/calendar), now. Returns counts for the log. */
export async function runRegime(env, { dispatch, now = Date.now(), lockOpts } = {}) {
  const agentKv = env.NEXUS_AGENT || env.LAB_STORE;
  const kv = env.LAB_STORE;
  const candles = await readJson(agentKv, "candle:hist:PERP_BTC_USDC");
  let events = null;
  try { const res = await dispatch("/intel/calendar"); events = res.ok ? ((await res.json()).events ?? null) : null; } catch { events = null; }
  const macro = highImpactMacro(events);
  const inputs = regimeInputs(candles);
  const snap = regimeSnapshot(inputs, macro, now);
  await kv.put(REGIME_KEY, JSON.stringify(snap));

  return withLock(env, LOCK_KEYS.regimeStamps(), async () => {
    let start = Number(await kv.get(STAMPS_START_KEY));
    if (!Number.isFinite(start) || start <= 0) { start = now; await kv.put(STAMPS_START_KEY, String(start)); }
    // Unread claims = stamp nothing this run (silent-error sweep, 2026-12-06): {} would stamp a claimed read's house
    // run as its run. Items are stamped once each from `start`, so the next run catches up.
    let claims;
    try { claims = await readPaperClaims(env); } catch { return { line: snap.line, stamped: 0, waiting: 0, seen: 0, unread: "paper claims" }; }
    const items = [];
    for (const r of REGISTERED_READS) {
      const run = paperRun(r.axis, null, null, { wallet: claims[r.axis]?.wallet || null });
      if (!run?.wallet) continue;
      const w = run.wallet.toLowerCase();
      const [state, signal] = await Promise.all([readJson(agentKv, `agent:state:${w}`), readJson(agentKv, `agent:signal:${w}`)]);
      items.push(...runItems(r.axis, state, signal, start));
    }
    const docs = new Map();
    const docFor = async (month) => {
      // strict: a misread month must never be written back as a fresh empty one (it would drop the month's stamps)
      if (!docs.has(month)) docs.set(month, { doc: (await readJsonStrict(kv, stampsKey(month), { isShape: (v) => Array.isArray(v?.stamps) })) || { v: 1, month, stamps: [] }, dirty: false });
      return docs.get(month);
    };
    let stamped = 0, waiting = 0;
    for (const it of items) {
      const d = await docFor(monthOf(it.t));
      if (d.doc.stamps.some((s) => s.id === it.id)) continue;
      const s = stampFor(it, inputs, macro, now);
      if (!s) { waiting++; continue; }
      d.doc.stamps.push(s);
      d.dirty = true;
      stamped++;
    }
    for (const [month, d] of docs) if (d.dirty) await kv.put(stampsKey(month), JSON.stringify(d.doc));
    return { line: snap.line, stamped, waiting, seen: items.length };
  }, lockOpts ?? { ttlMs: 60_000, waitMs: 0 });
}

/** Counts per label over a month's stamps (no outcome, no grade: the ledger only). */
export function stampCounts(stamps) {
  const out = { total: 0, signal: 0, paper: 0, trend: {}, vol: {}, macro: {} };
  for (const s of stamps || []) {
    out.total++;
    out[s.kind === "paper" ? "paper" : "signal"]++;
    for (const k of ["trend", "vol", "macro"]) { const v = s[k] ?? "unread"; out[k][v] = (out[k][v] || 0) + 1; }
  }
  return out;
}

/**
 * GET /intel/regime            the stored snapshot (+ `stale` when older than 20 min) and the ledger's counts this month
 * GET /intel/regime?month=YYYY-MM  that month's stamps in full (public: every input is public data)
 */
export async function handleRegime(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "regime" && !parts[2] && request.method === "GET")) return null;
  const kv = env.LAB_STORE;
  const month = new URL(request.url).searchParams.get("month");
  const start = Number(await kv.get(STAMPS_START_KEY)) || null;
  if (month) {
    if (!/^\d{4}-\d{2}$/.test(month)) return json({ error: "bad month" }, request, 400);
    const doc = (await readJson(kv, stampsKey(month))) || { v: 1, month, stamps: [] };
    return json({ month, start, rules: REGIME_RULES, note: REGIME_NOTE, counts: stampCounts(doc.stamps), stamps: doc.stamps }, request);
  }
  const snap = await readJson(kv, REGIME_KEY);
  const doc = (await readJson(kv, stampsKey(monthOf(now)))) || { stamps: [] };
  if (!snap) return json({ ok: false, error: "regime_unread", line: regimeLine(null), note: REGIME_NOTE, stamps: { start, month: monthOf(now), counts: stampCounts(doc.stamps) } }, request, 503);
  return json({ ...snap, stale: now - Number(snap.builtAt) > REGIME_STALE_MS, stamps: { start, month: monthOf(now), counts: stampCounts(doc.stamps) } }, request);
}
