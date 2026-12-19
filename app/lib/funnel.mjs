// ── Funnel instrumentation: first visit → first trade (borst 2026-12-19, "PR 1: minimal funnel instrumentation") ──────────
// Five steps and nothing else. This file is the one set of rules shared by the app (app/lib/funnelClient.ts), the landing
// (nexus-landing funnel.js mirrors slug + dest) and lab-api (workers/nexus-lab-api/routes-funnel.mjs): what an event may
// carry, per-session de-duplication, the daily rollup and the report math. Pure + tested (funnel.test.mjs).
//
// What is NEVER carried: wallet address, IP, user agent, raw referrer, order size/price/side, keys or signatures. An event is
// a step name, mobile|desktop, a random per-tab session id, and one small tag (cta, destination path, route, source
// category or order surface). Counts only: the rollup stores numbers per day, never one row per visitor.
export const FUNNEL_STEPS = Object.freeze([
  "landing_cta_click", "app_entry", "wallet_connected", "orderly_key_enabled", "first_order_submitted",
]);
export const DEVICES = Object.freeze(["mobile", "desktop"]);
export const ENTRY_ROUTES = Object.freeze(["proof", "lab", "perp", "spot"]);
export const ORDER_SURFACES = Object.freeze(["perp", "spot", "agent_live"]);
export const MOBILE_MAX_WIDTH = 768; // the same breakpoint as useIsMobile (app/pages/lab/useIsMobile.ts)
export const FUNNEL_KEY = (day) => `funnel:daily:v1:${day}`;
export const FUNNEL_DEFAULT_DAYS = 14;
export const FUNNEL_MAX_DAYS = 90;
export const FUNNEL_MAP_MAX_KEYS = 40; // a spammer inventing tags cannot grow a day's record: past this, new tags count as "other"

const SID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const DEST_RE = /^[/][a-z0-9/_-]{0,60}$/;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** "Launch The Lab →" → "launch_the_lab". "" when nothing usable is left. */
export function sanitizeSlug(v) {
  const s = String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40).replace(/_+$/, "");
  return SLUG_RE.test(s) ? s : "";
}

/** A phone-sized window (same cut as the Lab's useIsMobile). Unknown width = desktop. */
export function deviceOf(width) {
  const w = Number(width);
  return Number.isFinite(w) && w > 0 && w < MOBILE_MAX_WIDTH ? "mobile" : "desktop";
}

/** The four entry surfaces. /token is the spot surface (/spot itself has no route today). Everything else: null. */
export function entryRouteOf(pathname) {
  const m = /^[/](proof|lab|perp|spot|token)(?:[/]|$)/.exec(String(pathname || "").toLowerCase());
  if (!m) return null;
  return m[1] === "token" ? "spot" : m[1];
}

const REFERRERS = [
  [/^(www[.])?(x|twitter)[.]com$|^t[.]co$/, "x"],
  [/^t[.]me$|^(web[.])?telegram[.]org$/, "telegram"],
  [/^(www[.])?warpcast[.]com$/, "farcaster"],
];
/**
 * Where a session came from, as ONE category: an explicit ?src= (a slug) wins; else the referrer's host mapped to
 * landing / x / telegram / farcaster / other; none = direct. The raw referrer is never sent.
 */
export function sourceOf({ srcParam = "", referrer = "", selfHost = "" } = {}) {
  const p = sanitizeSlug(srcParam);
  if (p) return p;
  if (!referrer) return "direct";
  let host;
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { return "direct"; }
  if (host === String(selfHost).toLowerCase()) return "internal";
  if (host === "nexustradinglabs.com" || host === "www.nexustradinglabs.com") return "landing";
  for (const [re, name] of REFERRERS) if (re.test(host)) return name;
  return "other";
}

/** Which funnel steps an Orderly account status proves. Connected(1) and up = a wallet is connected; EnableTrading(5) = key set up. */
export function walletStepsFor(status, address) {
  const s = Number(status);
  if (!address || !Number.isFinite(s)) return [];
  const out = [];
  if (s >= 1) out.push("wallet_connected");
  if (s === 5) out.push("orderly_key_enabled");
  return out;
}

// ── per-session de-duplication (client) ───────────────────────────────────────────────────────────────────────────
/** The stored session blob → { sid, src, seen[] }, or null when absent / tampered. */
export function parseSession(raw) {
  if (typeof raw !== "string" || !raw) return null;
  let j; try { j = JSON.parse(raw); } catch { return null; }
  if (!isObj(j) || typeof j.sid !== "string" || !SID_RE.test(j.sid) || !Array.isArray(j.seen)) return null;
  return { sid: j.sid, src: typeof j.src === "string" && SLUG_RE.test(j.src) ? j.src : "", seen: j.seen.filter((k) => typeof k === "string").slice(-40) };
}
/**
 * Claim a step for this session: { fresh, sid, src, next }. `fresh` is true only the first time this key is claimed, so a
 * reload or a re-render never fires twice. `init` = { newSid(), srcNow() } builds the session the first time.
 */
export function claimStep(raw, key, init) {
  let s = parseSession(raw);
  if (!s) s = { sid: init.newSid(), src: init.srcNow(), seen: [] };
  const fresh = !s.seen.includes(key);
  if (fresh) s = { ...s, seen: [...s.seen, key].slice(-40) };
  return { fresh, sid: s.sid, src: s.src, next: JSON.stringify(s) };
}

// ── event validation (worker) ─────────────────────────────────────────────────────────────────────────────────────
/** { ok:true, event } with ONLY the allowed fields, or { ok:false, error }. Unknown fields are dropped, never stored. */
export function validateEvent(raw) {
  if (!isObj(raw)) return { ok: false, error: "bad_event" };
  const { step, device, sid } = raw;
  if (!FUNNEL_STEPS.includes(step)) return { ok: false, error: "bad_step" };
  if (!DEVICES.includes(device)) return { ok: false, error: "bad_device" };
  if (typeof sid !== "string" || !SID_RE.test(sid)) return { ok: false, error: "bad_sid" };
  const ev = { step, device, sid };
  if (step === "landing_cta_click") {
    if (typeof raw.cta !== "string" || !SLUG_RE.test(raw.cta)) return { ok: false, error: "bad_cta" };
    ev.cta = raw.cta;
    if (raw.dest !== undefined) {
      if (typeof raw.dest !== "string" || !DEST_RE.test(raw.dest)) return { ok: false, error: "bad_dest" };
      ev.dest = raw.dest;
    }
  } else if (step === "app_entry") {
    if (!ENTRY_ROUTES.includes(raw.route)) return { ok: false, error: "bad_route" };
    ev.route = raw.route;
    if (raw.src !== undefined) {
      if (typeof raw.src !== "string" || !SLUG_RE.test(raw.src)) return { ok: false, error: "bad_src" };
      ev.src = raw.src;
    }
  } else if (step === "first_order_submitted") {
    if (!ORDER_SURFACES.includes(raw.surface)) return { ok: false, error: "bad_surface" };
    ev.surface = raw.surface;
  }
  return { ok: true, event: ev };
}

/** Same session + same step (+ same CTA for clicks) = one event. */
export const dedupeKey = (ev) => `${ev.sid}|${ev.step}${ev.step === "landing_cta_click" ? `|${ev.cta}` : ""}`;

/** Best-effort memory of recent event keys, for one worker isolate (the client's session claim is the real dedupe). */
export function makeSeenSet(max = 5000) {
  const s = new Set();
  return {
    claim(key) { if (s.has(key)) return false; if (s.size >= max) s.clear(); s.add(key); return true; },
    get size() { return s.size; },
  };
}

// ── the daily rollup ──────────────────────────────────────────────────────────────────────────────────────────────
const MAPS = ["ctas", "dests", "routes", "srcs", "surfaces"];
const zeroSteps = () => Object.fromEntries(FUNNEL_STEPS.map((s) => [s, { mobile: 0, desktop: 0 }]));
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);

export function emptyDay() {
  return { v: 1, steps: zeroSteps(), ctas: {}, dests: {}, routes: {}, srcs: {}, surfaces: {} };
}

/** A stored day (JSON text or object) → a clean record, or null when it is not one of ours (the writer then skips, never overwrites). */
export function parseDay(raw) {
  let j; try { j = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  if (!isObj(j) || j.v !== 1 || !isObj(j.steps)) return null;
  const day = emptyDay();
  for (const s of FUNNEL_STEPS) for (const d of DEVICES) day.steps[s][d] = count(j.steps?.[s]?.[d]);
  for (const m of MAPS) {
    if (!isObj(j[m])) continue;
    for (const [k, v] of Object.entries(j[m])) {
      if (k.length <= 64 && count(v) > 0 && Object.keys(day[m]).length < FUNNEL_MAP_MAX_KEYS) day[m][k] = count(v);
    }
  }
  return day;
}

function bump(map, key) {
  const k = has(map, key) || Object.keys(map).length < FUNNEL_MAP_MAX_KEYS ? key : "other";
  return { ...map, [k]: (has(map, k) ? map[k] : 0) + 1 };
}
/** One more event on a day record (returns a new record). */
export function applyEvent(day, ev) {
  const cur = day.steps[ev.step];
  const d = { ...day, steps: { ...day.steps, [ev.step]: { ...cur, [ev.device]: cur[ev.device] + 1 } } };
  if (ev.step === "landing_cta_click") { d.ctas = bump(day.ctas, ev.cta); if (ev.dest) d.dests = bump(day.dests, ev.dest); }
  if (ev.step === "app_entry") { d.routes = bump(day.routes, ev.route); d.srcs = bump(day.srcs, ev.src || "direct"); }
  if (ev.step === "first_order_submitted") d.surfaces = bump(day.surfaces, ev.surface);
  return d;
}

// ── the report (GET /admin/funnel) ────────────────────────────────────────────────────────────────────────────────
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/** ?days= → 1..90, default 14 (junk = default). */
export function clampDays(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return FUNNEL_DEFAULT_DAYS;
  return Math.min(n, FUNNEL_MAX_DAYS);
}
/** The UTC days ending today, oldest first. */
export function dayRange(nowMs, days) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) out.push(dayOf(nowMs - i * 86400000));
  return out;
}
const rate = (to, from) => (from > 0 ? Math.round((to / from) * 10000) / 10000 : null);

function topMap(maps) {
  const sum = {};
  for (const m of maps) for (const [k, v] of Object.entries(m)) sum[k] = (has(sum, k) ? sum[k] : 0) + v;
  return Object.fromEntries(Object.entries(sum).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 25));
}

export const REPORT_NOTE = "Counts, not a joined cohort: landing clicks and app entries are different people's sessions, wallet_connected and "
  + "orderly_key_enabled fire once per browser session (a returning, already-connected user fires them again), and "
  + "first_order_submitted fires once per browser, ever. Read hops as ratios of counts; a rate above 1 is possible.";

/**
 * entries = [{ day, record }] where record is a clean day record, null (no events that day = zeros) or undefined
 * (could not be read: listed in unreadDays, report flagged partial).
 */
export function buildReport(entries) {
  const live = entries.filter((e) => e.record);
  const unreadDays = entries.filter((e) => e.record === undefined).map((e) => e.day);
  const sum = zeroSteps();
  for (const e of live) for (const s of FUNNEL_STEPS) for (const d of DEVICES) sum[s][d] += e.record.steps[s][d];
  const totals = Object.fromEntries(FUNNEL_STEPS.map((s) => [s, { mobile: sum[s].mobile, desktop: sum[s].desktop, all: sum[s].mobile + sum[s].desktop }]));
  const conv = (pick) => {
    const hops = [];
    for (let i = 1; i < FUNNEL_STEPS.length; i++) {
      const from = FUNNEL_STEPS[i - 1]; const to = FUNNEL_STEPS[i];
      const fromCount = pick(totals[from]); const toCount = pick(totals[to]);
      hops.push({ from, to, fromCount, toCount, rate: rate(toCount, fromCount) });
    }
    const a = pick(totals.app_entry); const b = pick(totals.first_order_submitted);
    return { hops, visitToFirstOrder: { from: "app_entry", to: "first_order_submitted", fromCount: a, toCount: b, rate: rate(b, a) } };
  };
  return {
    days: entries.length,
    from: entries[0]?.day ?? null,
    to: entries[entries.length - 1]?.day ?? null,
    steps: [...FUNNEL_STEPS],
    totals,
    conversion: { all: conv((t) => t.all), mobile: conv((t) => t.mobile), desktop: conv((t) => t.desktop) },
    daily: entries.map((e) => ({ day: e.day, steps: e.record ? e.record.steps : null })),
    breakdown: Object.fromEntries(MAPS.map((m) => [m, topMap(live.map((e) => e.record[m]))])),
    partial: unreadDays.length > 0,
    unreadDays,
    note: REPORT_NOTE,
  };
}
