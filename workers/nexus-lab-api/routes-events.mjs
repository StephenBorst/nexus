// GET /intel/calendar — the events calendar (rules app/lib/eventsCalendar.mjs, 2026-11-15). US macro releases from the
// official sources first (borst 2026-12-04, rules app/lib/officialCalendar.mjs): FRED's release calendar for the dates,
// BLS v2 / BEA / FRED for the official "previous" values, each with its own hourly cache, 7-day last-good copy and
// one-hour backoff after a refused read. ForexFactory's public weekly JSON (this week + next) stays as the fallback and
// fills the gaps (forecasts, releases FRED doesn't list); a release both list is shown once. FOMC decision dates come
// from the Fed's own calendar page (no key, `fomcMeetingDates`); a page that doesn't parse as a schedule = unread "fed"
// and ForexFactory's row stays. The dated world-event
// markets come from the Catalysts board (in-process). A source that fails is named in `unread`, never shown as an empty
// week. Keys come from env only (BLS_API_KEY, BEA_API_KEY, FRED_API_KEY): never logged, never in a reply or a stored
// error (every error string is redacted). A key that isn't set = that source isn't used.
// (Not /intel/events: that path is the older Polymarket events corner, index.js, and stays as it is.)

import { macroEvents, marketEvents, calendar, actualMinutes, joinActuals, CALENDAR_SOURCES } from "../../app/lib/eventsCalendar.mjs";
import {
  OFFICIAL_SOURCES, fredReleaseDates, fredObservations, beaData, beaGdp, beaCorePce,
  officialRows, mergeOfficial, redact, fomcMeetingDates, fomcRows,
} from "../../app/lib/officialCalendar.mjs";
import { MACRO_SERIES } from "../../app/lib/macroPrints.mjs";
import { readBls, beaUrl, MACRO_BLS_DAY_KEY, MACRO_RECORD_KEY, BLS_DAY_CAP_KEYED } from "./macroResolve.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { json } from "./shared.mjs";

export const EVENTS_CACHE_KEY = "intel:events:v1";
export const MACRO_CACHE_KEY = "intel:events:macro:v1";
export const EVENTS_TTL_MS = 5 * 60_000;
export const MACRO_TTL_MS = 60 * 60_000;
export const MACRO_LASTGOOD_MS = 7 * 24 * 60 * 60_000; // rows carry their own dates; past ones drop out of the window
export const MACRO_BACKOFF_MS = 60 * 60_000;            // after a refused read (the feed answers 429 to busy IPs), wait an hour
export const MACRO_FAIL_KEY = "intel:events:macro:fail:v1";
export const FF_URLS = Object.freeze([
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
]);

// Keyed sources: one KV entry each (the parsed rows, small), the same hour / 7-day / one-hour-backoff discipline as FF.
export const KEYED_CACHE_KEY = (src) => `intel:events:${src}:v1`;
export const KEYED_FAIL_KEY = (src) => `intel:events:${src}:fail:v1`;
const FRED_DATES = "https://api.stlouisfed.org/fred/releases/dates";
const FRED_OBS = "https://api.stlouisfed.org/fred/series/observations";
const BLS_IDS = Object.freeze([...new Set(Object.values(MACRO_SERIES).map((s) => s.id))]);
export const FED_FOMC_URL = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";
const FRED_MAX_PAGES = 3;
const DAY_MS = 86_400_000;

const secret = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const isoDay = (t) => new Date(t).toISOString().slice(0, 10);

// { data, err }: err says why a read failed ("http 403", "not json", "fetch: …"), so the reply can name it. A URL that
// carries a key is never logged; the caller redacts the error with the key before it is stored or served.
async function readJson(fetchImpl, url) {
  try {
    const r = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; calendar-reader)" } });
    if (!r.ok) return { data: null, err: `http ${r.status}` };
    const text = await r.text();
    try { return { data: JSON.parse(text), err: null }; } catch { return { data: null, err: "not json" }; }
  } catch (e) { return { data: null, err: `fetch: ${String(e?.message ?? e)}` }; } // cut only after redaction (cachedSource)
}

/**
 * One source behind its cache: fresh copy < 1h = served; a refused read isn't retried for an hour (failKey); the last
 * good copy serves for 7 days, marked stale. `read()` → { data, err }. Every error is redacted with `secrets` before it
 * is stored or returned.
 */
async function cachedSource(env, { key, failKey, read, secrets = [] }, now) {
  let cached = null, fail = null;
  try { cached = JSON.parse((await env.LAB_STORE.get(key)) || "null"); } catch { cached = null; }
  if (cached && now - cached.at < MACRO_TTL_MS) return { rows: cached.rows, stale: false, err: null, at: cached.at };
  try { fail = JSON.parse((await env.LAB_STORE.get(failKey)) || "null"); } catch { fail = null; }
  const lastGood = cached && now - cached.at < MACRO_LASTGOOD_MS ? cached : null;
  if (fail && now - fail.at < MACRO_BACKOFF_MS) {
    const err = redact(`${fail.err} (retry after ${new Date(fail.at + MACRO_BACKOFF_MS).toISOString()})`, secrets);
    return lastGood ? { rows: lastGood.rows, stale: true, err, at: lastGood.at } : { rows: null, stale: false, err, at: null };
  }
  let res;
  try { res = await read(); } catch (e) { res = { data: null, err: `read: ${String(e?.message ?? e)}` }; }
  if (res.data != null) {
    try { await env.LAB_STORE.put(key, JSON.stringify({ at: now, rows: res.data }), { expirationTtl: 8 * 86400 }); } catch { /* best-effort */ }
    return { rows: res.data, stale: false, err: null, at: now };
  }
  const err = redact(res.err ?? "unread", secrets).slice(0, 160); // redact first: a cut key would slip past redaction
  try { await env.LAB_STORE.put(failKey, JSON.stringify({ at: now, err }), { expirationTtl: 2 * 3600 }); } catch { /* best-effort */ }
  if (lastGood) return { rows: lastGood.rows, stale: true, err, at: lastGood.at };
  return { rows: null, stale: false, err, at: null };
}

/** ForexFactory: this week (required) + next week (it posts late in the week, so a missing file isn't a failure). */
async function readForexFactory(fetchImpl) {
  const [a, b] = await Promise.all(FF_URLS.map((u) => readJson(fetchImpl, u)));
  if (!Array.isArray(a.data)) return { data: null, err: a.err ?? "not a list" };
  return { data: [...a.data, ...(Array.isArray(b.data) ? b.data : [])], err: null };
}

/** FRED: our releases' dates from yesterday through the next 15 days (paged, ≤ 3 pages) + the fed funds upper bound. */
export async function readFred(fetchImpl, key, now) {
  const from = isoDay(now - DAY_MS), until = isoDay(now + 15 * DAY_MS);
  const dates = [];
  for (let page = 0, offset = 0; page < FRED_MAX_PAGES; page++) {
    const q = new URLSearchParams({ api_key: key, file_type: "json", realtime_start: from, include_release_dates_with_no_data: "true",
      order_by: "release_date", sort_order: "asc", limit: "1000", offset: String(offset) });
    const { data, err } = await readJson(fetchImpl, `${FRED_DATES}?${q}`);
    const p = data ? fredReleaseDates(data) : null;
    if (!p) return { data: null, err: err ?? (data?.error_message ? `fred error ${String(data.error_code ?? "")}`.trim() : "not a FRED reply") };
    dates.push(...p.rows.filter((r) => r.date <= until));
    offset += p.got;
    if (!p.got || offset >= p.count || p.last > until) break;
  }
  // The fed funds target in force (set on FF's FOMC rows; a failed read leaves FF's previous).
  const q = new URLSearchParams({ series_id: "DFEDTARU", api_key: key, file_type: "json", sort_order: "desc", limit: "40" });
  const { data: obs } = await readJson(fetchImpl, `${FRED_OBS}?${q}`);
  const fed = obs ? fredObservations(obs) : null;
  return { data: { dates, fed }, err: null };
}

/** The Fed's FOMC calendar page → the meeting days (this year + next). Only the parsed days are cached, never the page. */
export async function readFed(fetchImpl, now) {
  try {
    const r = await fetchImpl(FED_FOMC_URL, { headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; calendar-reader)" } });
    if (!r.ok) return { data: null, err: `http ${r.status}` };
    const days = fomcMeetingDates(await r.text(), { now });
    return days ? { data: days, err: null } : { data: null, err: "page didn't read as a schedule" };
  } catch (e) { return { data: null, err: `fetch: ${String(e?.message ?? e)}` }; }
}

/** BLS v2 (key in the body): the mapped series' monthly values, under the same daily counter the resolver uses. */
export async function readBlsCalendar(env, fetchImpl, key, now) {
  const kv = env.LAB_STORE, day = isoDay(now);
  const used = Number(await kv.get(MACRO_BLS_DAY_KEY(day))) || 0;
  if (used >= BLS_DAY_CAP_KEYED) return { data: null, err: "day cap" };
  try { await kv.put(MACRO_BLS_DAY_KEY(day), String(used + 1), { expirationTtl: 2 * 86400 }); } catch { /* best-effort */ }
  // Two years back + this year: a y/y change in January needs the November two years before.
  const res = await readBls(BLS_IDS, { key, fetchImpl, year: new Date(now).getUTCFullYear(), back: 2 });
  return res.values ? { data: res.values, err: null } : { data: null, err: res.err ?? "unread" };
}

/** BEA: GDP (T10101, quarterly) + the PCE price index (T20804, monthly), this year and last. */
export async function readBea(fetchImpl, key, now) {
  const get = async (table, freq) => {
    const { data, err } = await readJson(fetchImpl, beaUrl(table, freq, key, now));
    return data ? beaData(data) : { err };
  };
  const [g, p] = await Promise.all([get("T10101", "Q"), get("T20804", "M")]);
  const gdp = g.data ? beaGdp(g.data) : null, corePce = p.data ? beaCorePce(p.data) : null;
  const has = (o) => o && Object.keys(o).length > 0;
  if (!has(gdp) && !has(corePce)) return { data: null, err: g.err ?? p.err ?? "no rows" };
  return { data: { gdp: has(gdp) ? gdp : null, corePce: has(corePce) ? corePce : null }, err: null };
}

/** deps: dispatch (the worker's own handler), fetchImpl. */
export async function composeEvents(env, { dispatch, fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const keys = { fred: secret(env.FRED_API_KEY), bls: secret(env.BLS_API_KEY), bea: secret(env.BEA_API_KEY) };
  const secrets = Object.values(keys).filter(Boolean);
  const keyed = (src, read) => (keys[src] ? cachedSource(env, { key: KEYED_CACHE_KEY(src), failKey: KEYED_FAIL_KEY(src), read, secrets }, now) : null);
  const [ff, fred, bls, bea, fed] = await Promise.all([
    cachedSource(env, { key: MACRO_CACHE_KEY, failKey: MACRO_FAIL_KEY, read: () => readForexFactory(fetchImpl), secrets }, now),
    keyed("fred", () => readFred(fetchImpl, keys.fred, now)),
    keyed("bls", () => readBlsCalendar(env, fetchImpl, keys.bls, now)),
    keyed("bea", () => readBea(fetchImpl, keys.bea, now)),
    cachedSource(env, { key: KEYED_CACHE_KEY("fed"), failKey: KEYED_FAIL_KEY("fed"), read: () => readFed(fetchImpl, now), secrets }, now),
  ]);

  const fromFred = fred?.rows ? officialRows(fred.rows.dates, { bls: bls?.rows ?? null, bea: bea?.rows ?? null, beaAt: bea?.at ?? null }) : null;
  const fomc = fomcRows(fed.rows, { fed: fred?.rows?.fed ?? null, from: isoDay(now - DAY_MS), until: isoDay(now + 15 * DAY_MS) });
  // The FOMC page dates one row a meeting; it never stands in for the week: with FRED and ForexFactory both unread the
  // macro calendar is unread ("macro"), whatever FOMC rows it still shows.
  const official = fromFred || fomc?.length ? [...(fromFred ?? []), ...(fomc ?? [])] : null;
  const macro = macroEvents(mergeOfficial(official, ff.rows, { fed: fred?.rows?.fed ?? null }), { now });

  const unread = [];
  if (macro == null || (!fromFred && ff.rows == null)) unread.push("macro");
  const inUse = { fred, bls, bea, fed };
  for (const [name, src] of Object.entries(inUse)) if (src && src.rows == null) unread.push(name);
  if (fromFred && ff.rows == null) unread.push("forexfactory");

  let board = null;
  try { const r = await dispatch("/intel/catalysts-board"); board = r && r.ok ? await r.json() : null; } catch { board = null; }
  // A catalyst board that couldn't read Polymarket says so (`error` = nothing read, `unread` = pages missing): its
  // markets are unread, never an empty week (silent-error sweep 2026-12-06).
  const markets = board && board.error ? null : marketEvents(board, { now });
  if (markets == null || (board && Array.isArray(board.unread) && board.unread.length)) unread.push("markets");

  // The times in use: FRED's when it was read, else ForexFactory's (the FOMC page alone dates one row a meeting). Errors: FF's alone (as before) when no key is set,
  // else each failing source by name. Every string redacted once more on the way out.
  const dates = fromFred ? fred : ff;
  const named = [["fred", fred], ["bls", bls], ["bea", bea], ["fed", fed], ["forexfactory", ff]].filter(([, s]) => s?.err).map(([n, s]) => `${n}: ${s.err}`);
  const macroError = secrets.length ? (named.length ? named.join("; ") : null)
    : [ff.err, fed.err ? `fed: ${fed.err}` : null].filter(Boolean).join("; ") || null;
  const sources = { ...Object.fromEntries(Object.entries(inUse).filter(([, s]) => s).map(([n]) => [n, OFFICIAL_SOURCES[n]])), ...CALENDAR_SOURCES };

  return {
    v: 1, builtAt: now, events: calendar({ macro: macro ?? [], markets: markets ?? [] }),
    unread, macroStale: dates.stale, macroAt: dates.at, macroError: redact(macroError, secrets), sources,
  };
}

/** What printed, joined on every request from the resolver's records, so an actual never waits out the board's 5 minutes. */
export async function withActuals(env, board, now) {
  const records = new Map(await Promise.all(actualMinutes(board.events, now).map(async (at) => {
    try { return [at, await readJsonStrict(env.LAB_STORE, MACRO_RECORD_KEY(at))]; } catch { return [at, undefined]; }
  })));
  return { ...board, events: joinActuals(board.events, records, now) };
}

export async function handleEvents(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "calendar" && !parts[2] && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  try {
    const hit = JSON.parse((await env.LAB_STORE.get(EVENTS_CACHE_KEY)) || "null");
    if (hit && now - hit.builtAt < EVENTS_TTL_MS) return json(await withActuals(env, hit, now), request);
  } catch { /* best-effort */ }
  const out = await composeEvents(env, { ...deps, now });
  if (!(out.unread.includes("macro") && out.unread.includes("markets"))) {
    try { await env.LAB_STORE.put(EVENTS_CACHE_KEY, JSON.stringify(out), { expirationTtl: 900 }); } catch { /* best-effort */ }
  }
  return json(await withActuals(env, out, now), request);
}
