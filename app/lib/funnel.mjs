// ── Funnel instrumentation: the rules (pure) ─────────────────────────────────────────────────────
// Five steps, first visit to first trade, counted per anonymous funnel ID (a random id in the browser; for
// live-agent orders a one-way hash of the wallet, see liveFunnelId). Shared by the app, lab-api and the exec
// worker so the enums, the validation and the rollup math cannot drift.
//
//   landing_cta_click      a button on the landing page (own id space: the landing and the app don't share storage)
//   app_entry              first view of /proof, /lab, /perp or /token (spot), with viewport and source
//   wallet_connected       a wallet is connected
//   orderly_key_enabled    Orderly account + trading key set up (account status EnableTrading)
//   first_order_submitted  first perp / spot / live-agent order
//   claim_share_click      a tap on the post-claim card's "Share your verified record" link (SIDE step: counted once per id, never
//                          part of the cohort chain, so it can't move any conversion rate)
//
// Counting rules (workers/nexus-lab-api/funnelStore.mjs applies them):
//  - each step counts ONCE per id, and each detail (cta, route, surface, source) once per id: reloads and
//    repeat clicks can't inflate anything;
//  - a COHORT is the ids first seen on a day. An id enters the cohort chain at app_entry and a later step only
//    counts once the step before it did, so cohort rates can't pass 100% when a returning visitor connects
//    days after the first visit. Cohort steps are credited to the id's first-seen day.
//  - events are "first time this id did this on this day"; cohorts answer "of the people who arrived that day,
//    how far did they get".
export const FUNNEL_STEPS = ["landing_cta_click", "app_entry", "wallet_connected", "orderly_key_enabled", "first_order_submitted"];
/** The chain with a cohort rate: landing clicks are a different id space, so they stand beside it. */
export const CHAIN = FUNNEL_STEPS.slice(1);
/** Steps that stand beside the chain: an event count, no cohort credit, no place in the conversion rates. */
export const SIDE_STEPS = ["claim_share_click"];
export const ALL_STEPS = [...FUNNEL_STEPS, ...SIDE_STEPS];
export const CTAS = ["nav_launch", "launch_lab", "see_proof", "see_record", "view_x_board", "get_pro", "hold_nexus", "arena", "xray", "feed", "other"];
export const DESTS = ["lab", "proof", "feed", "arena", "analyze", "token", "other"];
export const ROUTES = ["proof", "lab", "perp", "spot"];
export const SURFACES = ["perp", "spot", "agent_live"];
export const SOURCES = ["landing", "x", "telegram", "direct", "other"];
/** m = phone-width browser, d = desktop browser, s = server side (live-agent orders; never accepted over HTTP). */
export const VIEWPORTS = ["m", "d", "s"];
export const SHARDS = 8;
export const MAX_BODY_BYTES = 1024;
export const DEFAULT_DAYS = 14;
export const MAX_DAYS = 30;
export const MOBILE_MAX_WIDTH = 768; // same cut as useIsMobile
export const LANDING_ORIGINS = ["https://nexustradinglabs.com", "https://www.nexustradinglabs.com"];
export const ADMIN_TOKEN_MIN = 16;

const DETAIL = { landing_cta_click: CTAS, app_entry: ROUTES, first_order_submitted: SURFACES };
const ID_RE = /^[a-f0-9]{16,64}$/;
const bad = (error) => ({ ok: false, error });

/** One event off the wire -> { ok, event } | { ok:false, error }. Only known fields survive; every value is an enum or an id. */
export function validateEvent(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("bad_body");
  const { step, id, vp, detail, dest, src } = raw;
  if (!ALL_STEPS.includes(step)) return bad("bad_step");
  if (typeof id !== "string" || !ID_RE.test(id)) return bad("bad_id");
  if (!VIEWPORTS.includes(vp)) return bad("bad_vp");
  const event = { step, id, vp };
  const allowed = DETAIL[step];
  if (allowed) {
    if (!allowed.includes(detail)) return bad("bad_detail");
    event.detail = detail;
  }
  if (step === "landing_cta_click" && dest !== undefined) {
    if (!DESTS.includes(dest)) return bad("bad_dest");
    event.dest = dest;
  }
  if (step === "app_entry") {
    if (src !== undefined && !SOURCES.includes(src)) return bad("bad_src");
    event.src = src || "direct";
  }
  return { ok: true, event };
}

/** The app route a pathname counts as an entry for, or null. /token is the spot screen (there is no /spot route). */
export function entryRouteOf(pathname) {
  const p = String(pathname || "");
  const at = (r) => p === r || p.startsWith(`${r}/`);
  if (at("/proof")) return "proof";
  if (at("/lab")) return "lab";
  if (at("/perp")) return "perp";
  if (at("/token")) return "spot";
  return null;
}

export const viewportOf = (width) => (Number(width) < MOBILE_MAX_WIDTH ? "m" : "d");

/** Where a visit came from: ?src= (the landing page adds src=landing), else the referrer, else direct. */
export function sourceOf({ srcParam = "", referrer = "" } = {}) {
  const p = String(srcParam || "").toLowerCase().slice(0, 16);
  if (SOURCES.includes(p)) return p;
  let host = "";
  try { host = new URL(referrer).hostname.toLowerCase(); } catch { host = ""; }
  if (!host) return p ? "other" : "direct";
  if (host === "x.com" || host === "t.co" || host === "twitter.com" || host.endsWith(".x.com") || host.endsWith(".twitter.com")) return "x";
  if (host === "t.me" || host === "telegram.org" || host.endsWith(".telegram.org")) return "telegram";
  if (host === "nexustradinglabs.com" || host === "www.nexustradinglabs.com") return "landing";
  if (host.endsWith(".nexustradinglabs.com")) return "direct"; // our own app navigating to itself
  return "other";
}

/** Crawlers and link-preview fetchers: X's card fetcher would otherwise count as an app entry after every share. */
const BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|node-fetch|undici|axios|go-http|java\/|whatsapp|linkedin|pinterest/i;
export const isBot = (ua) => !ua || BOT_RE.test(String(ua));

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The last `days` UTC dates, newest first. */
export const datesBack = (now, days) => Array.from({ length: days }, (_, i) => dayOf(now - i * 86400_000));

export function clampDays(raw) {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, n));
}

/** Fail closed: no token configured (or a short one) = nobody. Compares every char (same shape as the carry engine's carryAdminOk). */
export function adminTokenOk(header, token) {
  const need = typeof token === "string" ? token : "";
  const got = typeof header === "string" ? header : "";
  if (need.length < ADMIN_TOKEN_MIN || got.length !== need.length) return false;
  let diff = 0;
  for (let i = 0; i < need.length; i++) diff |= need.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** The funnel id for a live agent's orders: a one-way hash of the wallet (32 hex). Live orders run on the server, so there's no browser id. */
export async function liveFunnelId(address, subtle = globalThis.crypto?.subtle) {
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(`nexus-funnel-v1:${String(address).toLowerCase()}`));
  return Array.from(new Uint8Array(buf).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Apply one event to an id's record. record: { f: first-seen day, v: first viewport, s: [steps and details seen],
 * c: [steps counted in the cohort chain] } or null. Returns the next record, the increments to book on today's
 * counters (inc: d = unique step events, x = unique details) and on the cohort day's (cinc.k), and whether anything
 * is new. A repeat returns changed:false and books nothing. Keys are `${name}|${viewport}`.
 */
export function applyEvent(record, ev, today) {
  const rec = record && Array.isArray(record.s)
    ? { f: String(record.f), v: record.v, s: record.s.slice(0, 60), c: Array.isArray(record.c) ? record.c.slice() : [] }
    : { f: today, v: ev.vp, s: [], c: [] };
  const inc = { d: {}, x: {} };
  const cinc = { k: {} };
  let changed = false;
  const bump = (m, key) => { m[key] = (m[key] || 0) + 1; };
  if (!rec.s.includes(ev.step)) { rec.s.push(ev.step); bump(inc.d, `${ev.step}|${ev.vp}`); changed = true; }
  const marks = [];
  if (ev.detail) marks.push(`${ev.step}:${ev.detail}`);
  if (ev.dest) marks.push(`dest:${ev.dest}`);
  if (ev.src) marks.push(`src:${ev.src}`);
  for (const m of marks) {
    if (rec.s.includes(m)) continue;
    rec.s.push(m); bump(inc.x, `${m}|${ev.vp}`); changed = true;
  }
  // The chain, in order: a step is credited once the one before it was (so a beacon that lands out of order still counts).
  CHAIN.forEach((step, i) => {
    if (rec.c.includes(step) || !rec.s.includes(step)) return;
    if (i > 0 && !rec.c.includes(CHAIN[i - 1])) return;
    rec.c.push(step); bump(cinc.k, `${step}|${rec.v}`); changed = true;
  });
  return { record: rec, inc, cinc, changed };
}

const SEGMENTS = { all: ["m", "d", "s"], mobile: ["m"], desktop: ["d"] };
const BREAKDOWN = { "landing_cta_click:": "cta", "app_entry:": "route", "first_order_submitted:": "surface", "dest:": "dest", "src:": "src" };
const ratio = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 10000 : null);
const addAll = (to, from) => { for (const [k, v] of Object.entries(from || {})) to[k] = (to[k] || 0) + v; };

/**
 * Day records ({ d, x, k } summed over the shards) -> per-segment steps and breakdowns.
 * events = unique first-time events on those days; cohort = ids first seen on those days that got this far;
 * fromPrev / fromEntry = cohort rates (null when the denominator is 0). `landing` is indicative only:
 * landing clicks and app entries come from different id spaces.
 */
export function rollup(records) {
  const d = {}; const x = {}; const k = {};
  for (const r of records) { addAll(d, r.d); addAll(x, r.x); addAll(k, r.k); }
  const out = {};
  for (const [name, vps] of Object.entries(SEGMENTS)) {
    const at = (m, key) => vps.reduce((n, vp) => n + (m[`${key}|${vp}`] || 0), 0);
    const entry = at(k, CHAIN[0]);
    const steps = FUNNEL_STEPS.map((step) => {
      const row = { step, events: at(d, step) };
      const i = CHAIN.indexOf(step);
      if (i >= 0) {
        row.cohort = at(k, step);
        const prev = i > 0 ? at(k, CHAIN[i - 1]) : 0;
        row.fromPrev = i > 0 ? ratio(row.cohort, prev) : null;
        row.fromEntry = i > 0 ? ratio(row.cohort, entry) : null;
      }
      return row;
    });
    const breakdown = { cta: {}, route: {}, surface: {}, dest: {}, src: {} };
    for (const [key, n] of Object.entries(x)) {
      const cut = key.lastIndexOf("|");
      if (!vps.includes(key.slice(cut + 1))) continue;
      const base = key.slice(0, cut);
      for (const [prefix, field] of Object.entries(BREAKDOWN)) {
        if (base.startsWith(prefix)) { const v = base.slice(prefix.length); breakdown[field][v] = (breakdown[field][v] || 0) + n; }
      }
    }
    const clicks = steps[0].events;
    out[name] = { steps, side: Object.fromEntries(SIDE_STEPS.map((s) => [s, at(d, s)])), breakdown, landing: { clicks, entriesFromLanding: breakdown.src.landing || 0, entriesPerClick: ratio(breakdown.src.landing || 0, clicks) } };
  }
  return out;
}

/** The digest's one line for a day's rollup, or null when nothing was counted. */
export function funnelLine(roll) {
  const by = Object.fromEntries(roll.all.steps.map((s) => [s.step, s]));
  const mobile = roll.mobile.steps.find((s) => s.step === "app_entry")?.cohort || 0;
  const live = roll.all.breakdown.surface.agent_live || 0;
  if (!by.landing_cta_click.events && !by.app_entry.cohort && !live) return null;
  const pct = (r) => (r == null ? "-" : `${Math.round(r * 100)}%`);
  return `landing clicks ${by.landing_cta_click.events} · entries ${by.app_entry.cohort} (${mobile} mobile) → wallets ${by.wallet_connected.cohort} (${pct(by.wallet_connected.fromPrev)}) → keys ${by.orderly_key_enabled.cohort} (${pct(by.orderly_key_enabled.fromPrev)}) → first orders ${by.first_order_submitted.cohort} (${pct(by.first_order_submitted.fromPrev)})${live ? ` · live-agent first orders ${live}` : ""}`;
}
