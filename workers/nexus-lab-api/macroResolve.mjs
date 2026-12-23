// Macro releases, recorded (borst 2026-12-04; rules app/lib/macroPrints.mjs). On the */5 cron: every US release the
// calendar shows as out (GET /intel/calendar, in-process) is stored ONCE as `macro:release:{at}` (one record per minute:
// CPI m/m, core and y/y are one record), then its blanks are filled as the facts land: the actual from the publisher
// (BLS, one batched request a run, capped a day; BEA for core PCE + advance GDP; FRED for the fed funds rate and, by
// vintage, the later GDP estimates), and BTC's 15-minute move from Orderly's 1-minute bars. A filled field
// is never rewritten. Then the brief (2–3 factual sentences, a template) is stored on the record for the Wire to serve. One run at a time (NexusLock). Moves nothing; reads public data and its own key.

import {
  clusterReleases, newRecord, mergeItems, pendingSeries, fillActuals, pendingFed, fillFedActual, pendingBea, fillBeaActuals, gdpQuarters, VINTAGE_SERIES, blsReply, btcDue, btcMove, nextBrief,
  RELEASED_WINDOW_MS, RESOLVE_MAX_MS, RESOLVE_PICKUP_MS,
} from "../../app/lib/macroPrints.mjs";
import { fredObservations, fredVintages, beaData, beaGdp, beaCorePce, redact } from "../../app/lib/officialCalendar.mjs";
import { withLock, LOCK_KEYS, LockBusy } from "./lock.mjs";
import { readBars } from "./alertBars.mjs";

export const MACRO_RECORD_KEY = (at) => `macro:release:${at}`;
export const MACRO_INDEX_KEY = "macro:released:index";
export const MACRO_BLS_DAY_KEY = (day) => `macro:bls:day:${day}`;
export const MACRO_FED_KEY = "macro:fed:obs:v1"; // FRED DFEDTARU observations (cached an hour, see readFedFunds)
export const FED_TTL_MS = 60 * 60_000;
// The BEA-family prints have their OWN cache, never the calendar's hourly `intel:events:bea:v1`: that copy may have been
// read minutes before the release and would serve the pre-print table for the rest of its hour.
export const MACRO_BEA_KEY = "macro:bea:obs:v1";     // { at, want, data | err }: BEA's core PCE + GDP tables
export const MACRO_GDP_KEY = "macro:gdp:vintage:v2"; // { at, want, data | err }: FRED's GDPC1 + GDPCTPI vintages, by kind
export const MACRO_CLAIMS_KEY = "macro:claims:obs:v1"; // { at, want, data | err }: FRED's ICSA, the last weeks
export const PRINT_TTL_MS = 5 * 60_000 - 30_000;     // 5 min, less the cron's own jitter so each */5 run reads once
export const RECORD_TTL_S = 30 * 86400;
export const INDEX_KEEP_MS = 7 * 86400_000;
export const WITHDRAWN_MARGIN_MS = 10 * 60_000; // never at the edge of the calendar's 6h window
// BLS: 500 queries a day with a key (v2), 25 without (v1, per IP, and Workers share IPs). One request a run at most.
export const BLS_DAY_CAP_KEYED = 400;
export const BLS_DAY_CAP_KEYLESS = 20;
const BLS_V2 = "https://api.bls.gov/publicAPI/v2/timeseries/data/";
const BLS_V1 = "https://api.bls.gov/publicAPI/v1/timeseries/data/";

const readJson = async (kv, k, fallback) => { try { return JSON.parse((await kv.get(k)) || "null") ?? fallback; } catch { return fallback; } };

/** The stored releases from the last 18 hours (for the Wire). A record that can't be read is left out. */
export async function readReleases(env, now = Date.now()) {
  const kv = env.LAB_STORE;
  const index = await readJson(kv, MACRO_INDEX_KEY, []);
  const ats = (Array.isArray(index) ? index : []).filter((at) => Number.isFinite(at) && at <= now && now - at <= RELEASED_WINDOW_MS);
  const recs = await Promise.all(ats.map((at) => readJson(kv, MACRO_RECORD_KEY(at), null)));
  return recs.filter(Boolean);
}

/** One BLS request for these series; { values: {id: {...}} } or { err }. */
export async function readBls(ids, { key, fetchImpl = globalThis.fetch, year, back = 1 }) {
  const body = { seriesid: ids, startyear: String(year - back), endyear: String(year) };
  if (key) body.registrationkey = key;
  try {
    const r = await fetchImpl(key ? BLS_V2 : BLS_V1, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) return { err: `http ${r.status}` };
    const values = blsReply(await r.json());
    return values ? { values } : { err: "not processed" };
  } catch (e) {
    const msg = String(e?.message ?? e);
    return { err: `fetch: ${(key ? msg.split(key).join("[key]") : msg).slice(0, 80)}` }; // redact before the cut
  }
}

const FRED_OBS = "https://api.stlouisfed.org/fred/series/observations";
/**
 * FRED DFEDTARU observations (newest first) for the FOMC actual, cached an hour in KV so a pending meeting doesn't
 * call FRED every 5 minutes; a refused read is cached the same hour (the calendar's backoff discipline). { obs, err }.
 * The key is redacted from any error before it is stored or returned.
 */
async function readFedFunds(env, fetchImpl, key, now) {
  const kv = env.LAB_STORE;
  let cached = null;
  try { cached = JSON.parse((await kv.get(MACRO_FED_KEY)) || "null"); } catch { cached = null; }
  if (cached && now - cached.at < FED_TTL_MS) {
    if (Array.isArray(cached.obs)) return { obs: cached.obs, err: null };
    if (cached.err) return { obs: null, err: cached.err };
  }
  const q = new URLSearchParams({ series_id: "DFEDTARU", api_key: key, file_type: "json", sort_order: "desc", limit: "40" });
  let res;
  try {
    const r = await fetchImpl(`${FRED_OBS}?${q}`, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; calendar-reader)" } });
    if (!r.ok) res = { obs: null, err: `http ${r.status}` };
    else {
      const obs = fredObservations(await r.json());
      res = obs ? { obs, err: null } : { obs: null, err: "not a FRED reply" };
    }
  } catch (e) {
    res = { obs: null, err: `fetch: ${String(e?.message ?? e).split(key).join("[key]").slice(0, 80)}` };
  }
  try { await kv.put(MACRO_FED_KEY, JSON.stringify({ at: now, ...(res.obs ? { obs: res.obs } : { err: res.err }) }), { expirationTtl: 8 * 86400 }); } catch { /* best-effort */ }
  return res;
}

const BEA_DATA = "https://apps.bea.gov/api/data/";
/** One NIPA table, this year and last. The URL carries the key: never log it. */
export const beaUrl = (table, freq, key, now) => {
  const y = new Date(now).getUTCFullYear();
  return `${BEA_DATA}?${new URLSearchParams({ UserID: key, method: "GetData", DataSetName: "NIPA", TableName: table, Frequency: freq,
    Year: `${y - 1},${y}`, ResultFormat: "JSON" })}`;
};

/** GET json; { reply } or { err }. The key is redacted before the error is cut. */
async function getJson(fetchImpl, url, key) {
  try {
    const r = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; calendar-reader)" } });
    return r.ok ? { reply: await r.json() } : { err: `http ${r.status}` };
  } catch (e) { return { err: `fetch: ${redact(String(e?.message ?? e), [key]).slice(0, 80)}` }; }
}

/**
 * A print source behind its own 5-minute KV copy. The copy serves only if it was read AT or AFTER `since` (the newest
 * release waiting on it): a table read before the print can never answer for it. A refusal is kept the same 5 minutes.
 * `want` names what was asked, so a copy holding less isn't used for more.
 */
async function printCache(kv, key, { want, since, now, read }) {
  let c = null;
  try { c = JSON.parse((await kv.get(key)) || "null"); } catch { c = null; }
  if (c && c.at >= since && now - c.at < PRINT_TTL_MS && want.every((w) => (c.want || []).includes(w))) return { data: c.data ?? null, err: c.err ?? null };
  const res = await read();
  try { await kv.put(key, JSON.stringify({ at: now, want, ...(res.data ? { data: res.data } : {}), ...(res.err ? { err: res.err } : {}) }), { expirationTtl: 86400 }); } catch { /* best-effort */ }
  return { data: res.data ?? null, err: res.err ?? null };
}

/** BEA, only the tables asked for: { data: { corePce, gdp }, err }. One table failing leaves the other readable. */
async function readBeaPrints(fetchImpl, key, now, want) {
  const one = async (kind, table, freq, parse) => {
    if (!want.includes(kind)) return {};
    const { reply, err } = await getJson(fetchImpl, beaUrl(table, freq, key, now), key);
    const p = err ? { err } : beaData(reply);
    return p.data ? { data: parse(p.data) } : { err: p.err };
  };
  const [pce, gdp] = await Promise.all([one("corePce", "T20804", "M", beaCorePce), one("gdpAdvance", "T10101", "Q", beaGdp)]);
  const err = pce.err ?? gdp.err ?? null;
  return { data: pce.data || gdp.data ? { corePce: pce.data ?? null, gdp: gdp.data ?? null } : null, err };
}

/** FRED's vintages (GDPC1, GDPCTPI: only the kinds asked) for the release's quarter and the one before, from the day before the release on. FRED clips a
 *  value's start to the range asked, so the prior estimate reads as "since yesterday" and only a value new on the release
 *  day starts on it. */
async function readGdpVintages(fetchImpl, key, at, kinds) {
  const reads = await Promise.all(kinds.map((k) => readVintages(fetchImpl, key, at, VINTAGE_SERIES[k])));
  const data = Object.fromEntries(kinds.flatMap((k, i) => (reads[i].data ? [[k, reads[i].data]] : [])));
  return { ...(Object.keys(data).length ? { data } : {}), err: reads.find((r) => r.err)?.err ?? null };
}
async function readVintages(fetchImpl, key, at, series) {
  const { quarter, before } = gdpQuarters(at);
  const q = new URLSearchParams({ series_id: series, api_key: key, file_type: "json", realtime_start: new Date(at - 86400_000).toISOString().slice(0, 10),
    realtime_end: "9999-12-31", observation_start: before.start, observation_end: quarter.start });
  const { reply, err } = await getJson(fetchImpl, `${FRED_OBS}?${q}`, key);
  const data = err ? null : fredVintages(reply);
  return data ? { data } : { err: err ?? "not a FRED reply" };
}

/** FRED's weekly initial claims, newest first. */
async function readClaims(fetchImpl, key) {
  const q = new URLSearchParams({ series_id: "ICSA", api_key: key, file_type: "json", sort_order: "desc", limit: "6" });
  const { reply, err } = await getJson(fetchImpl, `${FRED_OBS}?${q}`, key);
  const data = err ? null : fredObservations(reply);
  return data ? { data } : { err: err ?? "not a FRED reply" };
}

/**
 * deps: dispatch (the worker's own handler, for /intel/calendar), fetchImpl (BLS), bars (Orderly 1-minute bars), now.
 * Returns a summary for the log.
 */
export async function runMacroResolve(env, { dispatch, fetchImpl = globalThis.fetch, bars = readBars, now = Date.now(), lockOpts } = {}) {
  try {
    return await withLock(env, LOCK_KEYS.macroResolve(), () => resolveOnce(env, { dispatch, fetchImpl, bars, now }), lockOpts ?? { ttlMs: 120_000, waitMs: 0 });
  } catch (e) {
    if (e instanceof LockBusy) return { skipped: "busy" };
    throw e;
  }
}

async function resolveOnce(env, { dispatch, fetchImpl, bars, now }) {
  const kv = env.LAB_STORE;
  const out = { created: 0, actuals: 0, btc: 0, bls: null };

  // 1. Releases the calendar shows as out (it keeps the last 6h), one record per minute, created once.
  let cal = null;
  try { const r = await dispatch("/intel/calendar"); cal = r && r.ok ? await r.json() : null; } catch { cal = null; }
  const out_ = clusterReleases((cal?.events || []).filter((e) => e?.kind === "MACRO" && e.at <= now && now - e.at <= RESOLVE_PICKUP_MS));
  const index = new Set((await readJson(kv, MACRO_INDEX_KEY, [])).filter((at) => Number.isFinite(at) && now - at <= INDEX_KEEP_MS));
  // Withdrawn: a recorded release the calendar (read, with its macro rows) no longer lists while it is still inside the
  // calendar's own 6h window is off the Wire (a source dropped it: e.g. the daily "FOMC" rows of 2026-12-04).
  const macroRead = !!cal && Array.isArray(cal.events) && !(Array.isArray(cal.unread) && cal.unread.includes("macro"));
  if (macroRead) {
    const listed = new Set(out_.map((c) => c.at));
    for (const at of [...index]) {
      if (at <= now && now - at < RESOLVE_PICKUP_MS - WITHDRAWN_MARGIN_MS && !listed.has(at)) { index.delete(at); out.withdrawn = (out.withdrawn ?? 0) + 1; }
    }
  }
  const records = new Map();
  const dirty = new Set();
  for (const c of out_) {
    const stored = await readJson(kv, MACRO_RECORD_KEY(c.at), null);
    const rec = stored ? mergeItems(stored, c) : newRecord(c, now);
    if (!stored) out.created++;
    if (rec !== stored) dirty.add(c.at);
    records.set(c.at, rec);
    index.add(c.at);
  }
  // Records still being filled (actuals inside 48h, BTC inside 6h) that the calendar no longer shows.
  for (const at of index) {
    if (records.has(at) || now - at > RESOLVE_MAX_MS) continue;
    const rec = await readJson(kv, MACRO_RECORD_KEY(at), null);
    if (rec) records.set(at, rec);
  }

  // 2. Actuals: one BLS request for every series still unread, under the day's cap.
  const ids = [...new Set([...records.values()].flatMap((r) => pendingSeries(r, now)))];
  if (ids.length) {
    const key = typeof env.BLS_API_KEY === "string" && env.BLS_API_KEY.trim() ? env.BLS_API_KEY.trim() : null;
    const day = new Date(now).toISOString().slice(0, 10);
    const used = Number(await kv.get(MACRO_BLS_DAY_KEY(day))) || 0;
    if (used >= (key ? BLS_DAY_CAP_KEYED : BLS_DAY_CAP_KEYLESS)) out.bls = "day cap";
    else {
      try { await kv.put(MACRO_BLS_DAY_KEY(day), String(used + 1), { expirationTtl: 2 * 86400 }); } catch { /* best-effort */ }
      const res = await readBls(ids, { key, fetchImpl, year: new Date(now).getUTCFullYear() });
      out.bls = res.err ?? (key ? "read" : "read (no key)");
      if (res.values) {
        for (const [at, rec] of records) {
          const next = fillActuals(rec, res.values, now);
          if (next !== rec) {
            out.actuals += next.items.filter((i, k) => i.actual != null && rec.items[k].actual == null).length;
            records.set(at, next); dirty.add(at);
          }
        }
      }
    }
  }

  // 2b. FOMC actuals: FRED DFEDTARU, one read an hour at most (KV cache). Only an observation dated strictly after
  //     the meeting day counts (the morning of the meeting FRED already holds the old rate); a same-date observation
  //     is stale, not the actual. The resolver keeps polling until FRED publishes the next day's observation.
  const fedRecs = [...records.entries()].filter(([, r]) => pendingFed(r, now));
  if (fedRecs.length) {
    const fredKey = typeof env.FRED_API_KEY === "string" && env.FRED_API_KEY.trim() ? env.FRED_API_KEY.trim() : null;
    if (!fredKey) out.fed = "no key";
    else {
      const res = await readFedFunds(env, fetchImpl, fredKey, now);
      out.fed = res.err ?? "read";
      if (res.obs) {
        for (const [at, rec] of fedRecs) {
          const next = fillFedActual(rec, res.obs, now);
          if (next !== rec) {
            out.actuals += next.items.filter((i, k) => i.actual != null && rec.items[k].actual == null).length;
            records.set(at, next); dirty.add(at);
          }
        }
      }
    }
  }

  // 2c. Core PCE + advance GDP from BEA; the later GDP estimates + the GDP price index (vintages) and jobless claims from FRED (rules: macroPrints.mjs). Retried
  //     every run until they land or 48h pass; a table read before the release, or a prior estimate, never fills one.
  const beaRecs = [...records.entries()].map(([at, r]) => [at, pendingBea(r, now)]).filter(([, k]) => k.length);
  if (beaRecs.length) {
    const secretOf = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const beaKey = secretOf(env.BEA_API_KEY), fredKey = secretOf(env.FRED_API_KEY);
    const isVintage = (x) => Object.hasOwn(VINTAGE_SERIES, x), isBea = (x) => x === "corePce" || x === "gdpAdvance";
    const fast = beaRecs.filter(([, k]) => k.some(isBea)), gated = beaRecs.filter(([, k]) => k.some(isVintage)), weekly = beaRecs.filter(([, k]) => k.includes("claims"));
    let bea = null;
    if (fast.length) {
      if (!beaKey) out.bea = "no key";
      else {
        const want = [...new Set(fast.flatMap(([, k]) => k).filter(isBea))].sort();
        const res = await printCache(kv, MACRO_BEA_KEY, { want, since: Math.max(...fast.map(([at]) => at)), now, read: () => readBeaPrints(fetchImpl, beaKey, now, want) });
        bea = res.data; out.bea = res.err ?? "read";
      }
    }
    let vintages = null;
    if (gated.length) {
      if (!fredKey) out.gdp = "no key";
      else {
        const kinds = [...new Set(gated.flatMap(([, k]) => k).filter(isVintage))].sort();
        const at = Math.max(...gated.map(([t]) => t)); // one GDP release at a time (they are a month apart)
        const res = await printCache(kv, MACRO_GDP_KEY, { want: [String(at), ...kinds], since: at, now, read: () => readGdpVintages(fetchImpl, fredKey, at, kinds) });
        vintages = res.data; out.gdp = res.err ?? "read";
      }
    }
    let claims = null;
    if (weekly.length) {
      if (!fredKey) out.claims = "no key";
      else {
        const res = await printCache(kv, MACRO_CLAIMS_KEY, { want: ["claims"], since: Math.max(...weekly.map(([at]) => at)), now, read: () => readClaims(fetchImpl, fredKey) });
        claims = res.data; out.claims = res.err ?? "read";
      }
    }
    for (const [at] of beaRecs) {
      const rec = records.get(at), next = fillBeaActuals(rec, { ...(bea ?? {}), vintages, claims }, now);
      if (next === rec) continue;
      out.actuals += next.items.filter((i, k) => i.actual != null && rec.items[k].actual == null).length;
      records.set(at, next); dirty.add(at);
    }
  }

  // 3. BTC's 15-minute move, once the bars exist.
  for (const [at, rec] of records) {
    if (!btcDue(rec, now)) continue;
    const m = btcMove(await bars("BTC", at - 2 * 60_000, at + 16 * 60_000, 1), at);
    if (m) { records.set(at, { ...rec, btc: { ...m, readAt: now } }); dirty.add(at); out.btc++; }
  }

  // 4. The brief (macroPrints.mjs briefText): written once the actuals and the BTC move are in (or their wait is over),
  //    and again only if one of those blanks fills later. A deterministic template; no model, no key involved.
  for (const [at, rec] of records) {
    const brief = nextBrief(rec, now);
    if (brief) { records.set(at, { ...rec, brief }); dirty.add(at); out.briefs = (out.briefs ?? 0) + 1; }
  }

  for (const at of dirty) {
    try { await kv.put(MACRO_RECORD_KEY(at), JSON.stringify(records.get(at)), { expirationTtl: RECORD_TTL_S }); } catch { /* next run */ }
  }
  try { await kv.put(MACRO_INDEX_KEY, JSON.stringify([...index].sort((a, b) => a - b)), { expirationTtl: RECORD_TTL_S }); } catch { /* next run */ }
  if (!cal) out.calendar = "unread";
  return out;
}
