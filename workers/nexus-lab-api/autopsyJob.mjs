// ── The autopsy job (borst 2026-12-10; rules docs/research/autopsy-rules.md, engine app/lib/autopsy.mjs) ─────────────
// Hourly at AUTOPSY_RUN_MINUTE, after the judge (:47) and the digest (:49). For each recorded PASS / FAIL (pjudge:{read})
// with no autopsy yet, it rebuilds each judged trade's market context from recorded public series and writes the
// autopsy ONCE to LAB_STORE `autopsy:{read}`; its shadow candidates go into `shadow:candidates:v1`, a list that only
// grows. Nothing at all is written while the rules page is unsigned (AUTOPSY_SIGNATURE).
//
// Reads (all strict, silent-error sweep 2026-12-06): BTC's hourly tape (regime rules), each coin's oi:hist (funding at
// entry) and candle:hist (how far each trade went for / against it). A series that is absent is genuinely empty: the
// context it would give is unread, named. A read that FAILS is retried each run for AUTOPSY_RETRY_MS (6h) from the first
// failure (`autopsy:wait:{read}`), then the autopsy records with that source named unread (autopsy-rules.md §1.5).
// Moves nothing, grades nothing, touches no stage, run, exit or exec / brain state.

import { autopsy, AUTOPSY_RULES, AUTOPSY_SIGNATURE } from "../../app/lib/autopsy.mjs";
import { readLabels, readTitle } from "../../app/lib/agentShowcase.mjs";
import { fundingByHour, FUNDING_CARRY_H } from "../../app/lib/funding.mjs";
import { paperExcursion } from "../../app/lib/excursion.mjs";
import { regimeInputs, regimeAt } from "./regime.mjs";
import { readJsonStrict, SeriesUnread } from "./strictRead.mjs";
import { historyReader } from "./histArchive.mjs";
import { listAllKeys } from "./kvList.mjs";
import { lastGoodKey } from "./scoreboardCache.mjs";
import { withLock, LOCK_KEYS } from "./lock.mjs";

export const AUTOPSY_RUN_MINUTE = 51; // after :47 judge, :49 digest; clear of :53 scoreboard
export const AUTOPSY_RETRY_MS = 6 * 3600000;
export const AUTOPSY_KEY = (axis) => `autopsy:${axis}`;
export const AUTOPSY_WAIT_KEY = (axis) => `autopsy:wait:${axis}`;
export const CANDIDATES_KEY = "shadow:candidates:v1";

const H = 3600000;
const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const coinOf = (sym) => String(sym || "").replace(/^PERP_/i, "").replace(/_USDC$/i, "").toUpperCase();

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The funding rate the entry hour carried: that hour's row, else the latest in the FUNDING_CARRY_H before it. */
export function fundingAtEntry(fmap, openedMs) {
  if (!fmap || !fmap.size || openedMs == null) return null;
  const h0 = Math.round(openedMs / H);
  for (let k = 0; k <= FUNDING_CARRY_H; k++) if (fmap.has(h0 - k)) return fmap.get(h0 - k);
  return null;
}

/**
 * A judged trade back in the shape paperExcursion reads. Its risk (stop %) = the paper move ÷ its R, the same numbers
 * tradeR used (paperRun.mjs). No R, or an R too small to divide by = no risk = no excursion (unread).
 */
export function rowForExcursion(t) {
  const entry = Number(t?.paper?.entry), exit = Number(t?.paper?.exit), r = Number(t?.r);
  if (!(entry > 0) || !(exit > 0) || !Number.isFinite(r) || Math.abs(r) < 0.05) return null;
  const movePct = (exit / entry - 1) * 100 * (t.side === "SHORT" ? -1 : 1);
  const sl = Math.abs(movePct / r);
  if (!(sl > 0)) return null;
  return { entry_price: entry, exit_price: exit, direction: t.side, opened_at: t.openedAt, closed_at: t.closedAt,
    reason: t.reason, sl_percent: sl, tp_percent: t.reason === "TP" ? sl * 1.5 : undefined };
}

/** BTC's regime inputs from its hourly tape, or null when the tape is empty / unread. One copy for the autopsy and the
 *  shadow counter (shadowCount.mjs), so a check labels a judged trade and a forward event by the same rule. */
export function contextInputs(btcCandles) {
  return Array.isArray(btcCandles) && btcCandles.length ? regimeInputs(btcCandles) : null;
}

/** The context at one entry time: BTC's 4h trend and volatility rank (regime rules), the funding rate the hour carried. */
export function contextAt(openedMs, inputs, fmap) {
  let trend = null, volPct = null;
  if (inputs && openedMs != null) {
    const rg = regimeAt(openedMs, inputs, null);
    trend = rg.trend.state ?? null;
    volPct = Number.isFinite(rg.vol.pct) ? rg.vol.pct : null;
  }
  return { trend, volPct, fundingRate: fundingAtEntry(fmap, openedMs) };
}

/**
 * Each judged trade's context, from the series as read. `series` = { btc, oi: {COIN: rows}, candles: {COIN: rows} }; a
 * value of null = that read failed (unread, named); [] = recorded nothing (unread, named).
 */
export function contextFor(trades, series) {
  const unread = new Set();
  const btcOk = Array.isArray(series.btc) && series.btc.length > 0;
  if (!btcOk) unread.add("BTC's hourly tape");
  const inputs = btcOk ? contextInputs(series.btc) : null;
  const fmaps = {};
  const ctx = {};
  for (const t of trades) {
    const coin = coinOf(t.symbol);
    const opened = ms(t.openedAt);
    const oi = series.oi?.[coin];
    if (!Array.isArray(oi) || !oi.length) unread.add(`${coin} funding series`);
    if (!(coin in fmaps)) fmaps[coin] = Array.isArray(oi) && oi.length ? fundingByHour(oi) : null;
    const { trend, volPct, fundingRate: fr } = contextAt(opened, inputs, fmaps[coin]);
    const candles = series.candles?.[coin];
    if (!Array.isArray(candles) || !candles.length) unread.add(`${coin} hourly tape`);
    const row = rowForExcursion(t);
    const x = row && Array.isArray(candles) && candles.length ? paperExcursion(row, candles) : null;
    ctx[t.n] = { trend, volPct, fundingRate: fr, maeR: x?.maeR ?? null, mfeR: x?.mfeR ?? null };
  }
  return { ctx, unread: [...unread].sort() };
}

/** Read every series an autopsy needs. A failed read = null for that series + its key in `failed`. */
async function readSeries(env, trades) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  const failed = [], readHistory = historyReader(kv);
  const one = async (key) => { try { return await readHistory(key); } catch (e) { if (e instanceof SeriesUnread) { failed.push(key); return null; } throw e; } };
  const coins = [...new Set(trades.map((t) => coinOf(t.symbol)).filter(Boolean))].sort();
  const series = { btc: await one("candle:hist:PERP_BTC_USDC"), oi: {}, candles: {} };
  for (const c of coins) {
    series.oi[c] = await one(`oi:hist:PERP_${c}_USDC`);
    series.candles[c] = await one(`candle:hist:PERP_${c}_USDC`);
  }
  return { series, failed };
}

/** The read's public name from the stored scoreboard (its last good copy if needed), else its title. Never an id. */
async function publicName(env, scorecardKey, axis) {
  for (const key of [scorecardKey, lastGoodKey(scorecardKey)]) {
    if (!key) continue;
    try { const raw = await env.LAB_STORE.get(key); const label = raw ? readLabels(JSON.parse(raw))[axis] : null; if (label) return label; } catch { /* next */ }
  }
  return readTitle(axis);
}

const isList = (v) => Array.isArray(v);

/** Put every candidate an autopsy names into the shared list, once each (first writer wins, never rewritten). */
async function syncCandidates(env, a, lock) {
  if (!a?.candidates?.length) return 0;
  return lock(LOCK_KEYS.shadowCandidates(), async () => {
    const list = await readJsonStrict(env.LAB_STORE, CANDIDATES_KEY, { empty: [], isShape: isList });
    const have = new Set(list.map((c) => c.id));
    const add = a.candidates.filter((c) => !have.has(c.id)).map((c) => ({ ...c, autopsyAt: a.recordedAt, parentName: a.name }));
    if (!add.length) return 0;
    await env.LAB_STORE.put(CANDIDATES_KEY, JSON.stringify([...list, ...add]));
    return add.length;
  });
}

/**
 * One hourly run.
 * @param {object} env
 * @param {{ now?: number, scorecardKey?: string, signature?: string, lock?: Function }} [o]
 */
export async function runAutopsies(env, { now = Date.now(), scorecardKey = null, signature = AUTOPSY_SIGNATURE,
  lock = (key, fn) => withLock(env, key, fn) } = {}) {
  if (signature !== "signed") return { skipped: "unsigned" };
  let keys;
  try { keys = await listAllKeys(env.LAB_STORE, "pjudge:"); } catch { return { skipped: "verdicts_unread" }; }
  const out = { recorded: [], waiting: [], synced: 0, skipped: [] };
  for (const { name } of keys) {
    const axis = name.slice("pjudge:".length);
    try {
      const j = await readJsonStrict(env.LAB_STORE, name, { empty: null });
      if (!j || (j.verdict !== "PASS" && j.verdict !== "FAIL") || !Array.isArray(j.trades) || !j.trades.length) continue;
      const existing = await readJsonStrict(env.LAB_STORE, AUTOPSY_KEY(axis), { empty: null });
      if (existing) { out.synced += await syncCandidates(env, existing, lock); continue; }

      const { series, failed } = await readSeries(env, j.trades);
      if (failed.length) {
        const waitRaw = await readJsonStrict(env.LAB_STORE, AUTOPSY_WAIT_KEY(axis), { empty: null });
        const since = Number.isFinite(waitRaw?.since) ? waitRaw.since : now;
        if (!waitRaw) await env.LAB_STORE.put(AUTOPSY_WAIT_KEY(axis), JSON.stringify({ since, failed }));
        if (now - since < AUTOPSY_RETRY_MS) { out.waiting.push(axis); continue; }
      }
      const { ctx, unread } = contextFor(j.trades, series);
      const name2 = await publicName(env, scorecardKey, axis);
      const a = autopsy({ ...j, axis }, (t) => ctx[t.n] || null, { name: name2, recordedAt: now });
      if (!a) { out.skipped.push(axis); continue; }
      const written = await lock(LOCK_KEYS.autopsy(axis), async () => {
        // re-read under the lease: another run may have written it first (written once, never rewritten)
        if (await readJsonStrict(env.LAB_STORE, AUTOPSY_KEY(axis), { empty: null })) return null;
        const record = { ...a, context: { trades: ctx, unread, failedReads: failed, rulesVersion: AUTOPSY_RULES.version } };
        const body = JSON.stringify(record);
        await env.LAB_STORE.put(AUTOPSY_KEY(axis), JSON.stringify({ ...record, sha256: await sha256hex(body) }));
        return record;
      });
      if (written) { out.recorded.push(axis); out.synced += await syncCandidates(env, written, lock); }
    } catch (e) {
      // a failed read of the verdict, the existing record or the list: nothing written for this read this run
      out.skipped.push(`${axis}: ${String(e?.message || e).slice(0, 80)}`);
    }
  }
  return out;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=60" },
});

/**
 * GET /autopsy/:read → the recorded autopsy (404 none yet) · GET /shadow/candidates → every shadow candidate.
 * Public, read-only. A store that can't be read = 503, never an empty answer.
 */
export async function handleAutopsy(parts, request, env) {
  const isAutopsy = parts[0] === "autopsy" && parts.length === 2;
  const isShadow = parts[0] === "shadow" && parts[1] === "candidates" && parts.length === 2;
  if (!isAutopsy && !isShadow) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method not allowed" }, 405);
  const status = { signature: AUTOPSY_SIGNATURE, doc: AUTOPSY_RULES.doc };
  try {
    if (isShadow) {
      const list = await readJsonStrict(env.LAB_STORE, CANDIDATES_KEY, { empty: [], isShape: isList });
      return json({ ...status, line: "Counted forward only. Not live, not traded, not graded.", candidates: list });
    }
    const axis = String(parts[1] || "").toLowerCase();
    if (!/^[a-z0-9_]{1,64}$/.test(axis)) return json({ ...status, error: "bad_read" }, 400);
    const a = await readJsonStrict(env.LAB_STORE, AUTOPSY_KEY(axis), { empty: null });
    if (!a) return json({ ...status, error: "no_autopsy" }, 404);
    return json({ ...status, autopsy: a });
  } catch {
    return json({ ...status, error: "store_unread" }, 503);
  }
}
