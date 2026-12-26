// ── The shadow counter (borst 2026-12-10; rules docs/research/autopsy-rules.md §4, signed) ───────────────────────────
// Each shadow candidate an autopsy named (`shadow:candidates:v1`, written by autopsyJob.mjs) is counted FORWARD inside the
// scoreboard build:
//   §4.1 from its `startsAt` (the next 00:00 UTC after its autopsy was recorded). Nothing before that counts, ever.
//   §4.2 its events = the parent read's own scoreboard events on the main coins (holdout coins out, as `oos`), each put in
//        the kept or removed group by the SAME check the autopsy ran (AUTOPSY_SPLITS, context from autopsyJob.contextAt),
//        graded by the scoreboard's own R on the frozen contract (eventsWithR: 1.2× H4 ATR stop, 1.5R target, 168h).
//   §4.3 per group: events, average R, and the share of 300 random-entry runs (same coin, same side, same window, the
//        scoreboard's own random check) its average beat. Side by side, no verdict words. That share is still counted and
//        frozen (`beatPct`); what screens print since 2026-12-26 is `bets`, the same record in separate bets (separateBets.mjs).
//   §4.4 it closes at the 60th kept event or 120 days after its start, whichever comes first. Once every event inside the
//        window has finished its 168h, its numbers are frozen ONCE in LAB_STORE `shadow:final:{id}` and served from there.
//   §4.5 it licenses nothing: it never trades, never moves a stage, never changes the parent read.
// An event whose context is unread sits in neither group and is counted as unread (§2.4). An unreadable candidate list or
// frozen record is named unread, never shown as empty or recounted. Brain and exec never import this.

import { AUTOPSY_RULES, AUTOPSY_SPLITS, SHADOW_LINE } from "../../app/lib/autopsy.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { R_CONTRACT } from "../../app/lib/rContract.mjs";
import { contractOfRead, exitKeyOfRead } from "../../app/lib/readExit.mjs";
import { separateBets, vsRandom } from "../../app/lib/separateBets.mjs";
import { AXES, eventsWithR, hourBucket, randomEntryBaselineR } from "./axisbt.mjs";
import { contextInputs, contextAt, CANDIDATES_KEY } from "./autopsyJob.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { LOCK_KEYS } from "./lock.mjs";

export const SHADOW_COUNT_V = 1;
export const SHADOW_FINAL_KEY = (id) => `shadow:final:${id}`;
const contractLine = (c) => `Measured on the frozen contract: stop ${c.atrMult}× the 4h ATR, target ${c.rMultiple}R, closed at ${c.maxHoldH} hours.`;
export const CONTRACT_LINE = contractLine(R_CONTRACT);
const UNREAD = Symbol("unread");

const DAY = 86400000;
const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
const r2 = (x) => Math.round(x * 100) / 100;
const day = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fmtR = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}R`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function groupOf(list, pools) {
  const settled = list.filter((e) => e.r != null);
  const n = settled.length;
  const avgR = n ? r2(settled.reduce((a, e) => a + e.r, 0) / n) : null;
  const base = n ? randomEntryBaselineR(settled.map((e) => ({ t: e.t, side: e.side, mkt: e.coin, _r: e.r })), pools) : null;
  const p = base?.pooled;
  const beatPct = p && p.verdict !== "TOO_FEW" && Number.isFinite(p.pctBeaten) ? p.pctBeaten : null;
  return { events: list.length, settled: n, pending: list.length - n, avgR, beatPct, randomRuns: p?.runs || 0,
    bets: separateBets(settled.map((e) => ({ h: hourBucket(e.t), mkt: e.coin, side: e.side, r: e.r })), pools) };
}

function groupLine(label, g) {
  const head = `${label}: ${plural(g.events, "event")}`;
  if (!g.events) return head;
  const open = g.pending ? ` (${g.pending} still open)` : "";
  const avg = g.settled ? `, average ${fmtR(g.avgR)}` : ", no event finished yet";
  const rnd = g.settled ? `, ${vsRandom(g).record ?? "not compared with random yet"}` : "";
  return `${head}${open}${avg}${rnd}`;
}

/**
 * One candidate's forward count. Pure.
 * @param {object} cand a shadow candidate (autopsy.mjs: id, parent, split, keep, name, startsAt, closesBy …)
 * @param {{t:number, coin:string, side:string, r:number|null}[]} events the parent read's main-coin events (eventsWithR)
 * @param {(e:object)=>object|null} ctxOf an event's context ({ trend, volPct, fundingRate }), as autopsyJob.contextAt
 * @param {Map} pools the scoreboard's random pools (axisbt buildRandomPools)
 */
export function countCandidate(cand, events, ctxOf, pools, { now = Date.now(), rules = AUTOPSY_RULES } = {}) {
  const split = AUTOPSY_SPLITS.find((s) => s.id === cand?.split);
  const start = ms(cand?.startsAt);
  const other = split ? Object.keys(split.groups).find((k) => k !== cand.keep) : null;
  const head = { id: cand?.id ?? null, parent: cand?.parent ?? null, parentName: cand?.parentName ?? null, name: cand?.name ?? null, split: cand?.split ?? null, keep: cand?.keep ?? null };
  if (!split || !split.groups[cand.keep] || !other || start == null) return { ...head, error: "bad_candidate" };
  const contract = contractOfRead(cand.parent); // the parent read's own exit
  const { keptEventsMax, maxDays } = rules.shadow;
  const limit = start + maxDays * DAY;
  const base = { ...head, v: SHADOW_COUNT_V, startsAt: iso(start), closesBy: iso(limit), keptEventsMax, maxDays,
    keptLabel: `${split.title} · ${split.groups[cand.keep].label}`, removedLabel: `${split.title} · ${split.groups[other].label}`,
    line: SHADOW_LINE, contract: contractLine(contract) };

  if (now < start) {
    const empty = { events: 0, settled: 0, pending: 0, avgR: null, beatPct: null, randomRuns: 0, bets: { days: 0, pct: null } };
    return { ...base, status: "waiting", closedAt: null, kept: empty, removed: empty, unread: 0,
      statusLine: `Counts from ${day(start)}.` };
  }
  // §4.1 + §4.4: only events at or after the start and before the 120-day limit (and never after now); time order, then
  // coin, so the 60th kept event is the same on every build.
  const inWin = (events || []).filter((e) => e && e.t >= start && e.t < limit && e.t <= now)
    .sort((a, b) => a.t - b.t || String(a.coin).localeCompare(String(b.coin)) || String(a.side).localeCompare(String(b.side)));
  const kept = [], removed = [];
  let unread = 0, closeT = null;
  for (const e of inWin) {
    if (closeT != null && e.t > closeT) break;
    const g = split.label({ side: e.side, openedAt: e.t }, ctxOf(e));
    if (g == null) { unread++; continue; }
    if (g === cand.keep) {
      if (kept.length >= keptEventsMax) continue; // same-hour events past the 60th are not counted
      kept.push(e);
      if (kept.length === keptEventsMax) closeT = e.t;
    } else if (g === other) removed.push(e);
  }
  const closedAt = closeT ?? (now >= limit ? limit : null);
  const K = groupOf(kept, pools), R = groupOf(removed, pools);
  const pending = K.pending + R.pending;
  const status = closedAt == null ? "counting" : pending ? "closing" : "closed";
  const statusLine = status === "counting"
    ? `Counting since ${day(start)} · ${K.events} of ${keptEventsMax} kept events · closes by ${day(limit)}.`
    : status === "closing"
      ? `Closed ${day(closedAt)} · ${plural(pending, "event")} still open; final once ${pending === 1 ? "it finishes" : "they finish"}.`
      : `Closed ${day(closedAt)} · final.`;
  return { ...base, status, closedAt: iso(closedAt), kept: K, removed: R, unread,
    keptLine: groupLine(base.keptLabel, K), removedLine: groupLine(base.removedLabel, R),
    unreadLine: unread ? `${plural(unread, "event")} left out: the market data to sort ${unread === 1 ? "it" : "them"} couldn’t be read.` : null,
    statusLine };
}

/** Every sentence a candidate's count shows (for the words test and the page). */
export function shadowText(c) {
  return [c?.name, c?.statusLine, c?.keptLine, c?.removedLine, c?.unreadLine, c?.line, c?.contract].filter(Boolean);
}

/**
 * The scoreboard's `shadow` block. Pure.
 * @param {{ candidates: object[]|null, finals: Map, error?: string }} input from readShadowInputs
 * @param {{ mainSets: object[], pools: Map, poolsOf?: (exitKey: string) => Map, now?: number }} o mainSets = the main card without
 *   holdout coins; poolsOf = the random pools of a parent on its own exit (readExit.mjs), else `pools`
 */
export function shadowBlock(input, { mainSets, pools, poolsOf = null, now = Date.now() }) {
  const head = { v: SHADOW_COUNT_V, doc: AUTOPSY_RULES.doc, line: SHADOW_LINE, contract: CONTRACT_LINE,
    rules: { ...AUTOPSY_RULES.shadow } };
  if (!input || input.error || !Array.isArray(input.candidates)) return { ...head, error: input?.error || "candidates_unread", candidates: null };
  const sets = mainSets || [];
  const btc = sets.find((c) => String(c?.coin || "").toUpperCase() === "BTC");
  const inputs = contextInputs(btc?.candleHist);
  const fmaps = new Map();
  const fmapOf = (coin) => {
    if (!fmaps.has(coin)) { const oi = sets.find((c) => c.coin === coin)?.oiHist; fmaps.set(coin, Array.isArray(oi) && oi.length ? fundingByHour(oi, `PERP_${coin}_USDC`) : null); }
    return fmaps.get(coin);
  };
  const ctxOf = (e) => contextAt(e.t, inputs, fmapOf(e.coin));
  const evOf = new Map();
  const candidates = input.candidates.map((cand) => {
    const f = input.finals?.get(cand?.id);
    if (f === UNREAD) return { id: cand?.id ?? null, parent: cand?.parent ?? null, name: cand?.name ?? null, error: "final_unread" };
    if (f) return { ...f, stored: true };
    const gen = AXES.find((a) => a.name === cand?.parent)?.gen;
    if (!gen) return { id: cand?.id ?? null, parent: cand?.parent ?? null, name: cand?.name ?? null, error: "parent_not_on_scoreboard" };
    if (!evOf.has(gen)) evOf.set(gen, eventsWithR(sets, gen, null, contractOfRead(cand.parent)));
    return { ...countCandidate(cand, evOf.get(gen), ctxOf, poolsOf ? poolsOf(exitKeyOfRead(cand.parent)) : pools, { now }), stored: false };
  });
  return { ...head, btcContext: inputs ? "read" : "unread", candidates };
}

/** Read the candidate list and each candidate's frozen record. A failed list read = an error block; a failed frozen read
 *  marks only that candidate unread (it is never recounted over a record that may exist). */
export async function readShadowInputs(env) {
  let candidates;
  try {
    candidates = await readJsonStrict(env.LAB_STORE, CANDIDATES_KEY, { empty: [], isShape: Array.isArray });
  } catch { return { error: "candidates_unread", candidates: null, finals: new Map() }; }
  const finals = new Map();
  for (const c of candidates) {
    if (!c?.id) continue;
    try {
      const f = await readJsonStrict(env.LAB_STORE, SHADOW_FINAL_KEY(c.id), { empty: null, isShape: (v) => v && typeof v === "object" && v.id === c.id });
      if (f) finals.set(c.id, f);
    } catch { finals.set(c.id, UNREAD); }
  }
  return { candidates, finals };
}

/** Freeze each candidate that closed with every event finished: written once (first writer wins), never rewritten. A
 *  failure leaves it to the next build. Returns the ids written. */
export async function freezeClosed(env, block, { lock, now = Date.now() }) {
  const out = [];
  for (const c of block?.candidates || []) {
    if (c.status !== "closed" || c.stored || c.error || !c.id) continue;
    try {
      const wrote = await lock(LOCK_KEYS.shadowFinal(c.id), async () => {
        if (await readJsonStrict(env.LAB_STORE, SHADOW_FINAL_KEY(c.id), { empty: null })) return false;
        const { stored: _s, ...rec } = c;
        await env.LAB_STORE.put(SHADOW_FINAL_KEY(c.id), JSON.stringify({ ...rec, frozenAt: iso(now) }));
        return true;
      });
      if (wrote) { out.push(c.id); c.stored = true; c.frozenAt = iso(now); }
    } catch { /* lock or store down: retried at the next build */ }
  }
  return out;
}
