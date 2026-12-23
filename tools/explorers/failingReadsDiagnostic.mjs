// READ-ONLY diagnostic: for every registered read losing on its new data over 100+ events, slice its
// out-of-sample events by the BTC 4h trend state x the 4h ATR-14 vol bucket AT THE EVENT'S OWN TIME, and print
// events / mean R / win rate per slice. It exists so Batch 8 hypotheses come from our own paper ledger.
//
// Diagnostic only: no signal change, no retuning, no preregistration, no UI, no live lift, nothing served,
// nothing written, no order. A flagged slice is a HYPOTHESIS TO SPLIT, never an edge.
//
// Nothing is recomputed here:
//   - which reads are failing  -> `losing` below, on the served pipeline rows' numbers (axisbt.json)
//   - the events and their R   -> exitBridge.oosEvents + axisbt.gradeEventR (the scoreboard's own grade)
//   - trend state at time t    -> regime.mjs regimeInputs + regimeAt(t).trend.state
//   - vol bucket at time t     -> closeWrapVol.mjs volAtFrom (LOW / NORMAL / EXTREME, rule v2)
// Both helpers read only the BTC bar that closed before t, so nothing after an event's own time is looked at,
// and a t past the recorded tape (or before enough bars exist) comes back null = "unread".
//
// Rules for a slice:
//   unread     the trend or the vol is unread at the event's time, OR it has fewer than `minEvents` graded
//              events (default 20). Shown as
//              "unread": never 0, never a candidate.
//   candidate  the read is losing AND the slice is read AND its mean R > 0.
//
// Usage: node tools/explorers/failingReadsDiagnostic.mjs <dir>
//   <dir> is the same folder exitBridge.mjs uses: oi_<COIN>.json, c_<COIN>.json (incl. c_BTC.json) and
//   axisbt.json (GET /intel/axis-backtest). Fill it first with `node tools/explorers/exitBridge.mjs <dir> --fetch`.
// Tests: node --test tools/explorers/failingReadsDiagnostic.test.mjs
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { regimeInputs, regimeAt } from "../../workers/nexus-lab-api/regime.mjs";
import { volAtFrom } from "../../workers/nexus-lab-api/closeWrapVol.mjs";
import { AXES, gradeEventR } from "../../workers/nexus-lab-api/axisbt.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { registrationFor, registeredMs } from "../../app/lib/readPipeline.mjs";
import { HOLDOUT_COINS } from "../../app/lib/recordedUniverse.mjs";
import { oosEvents, MAIN_COINS } from "./exitBridge.mjs";

export const MIN_SLICE_EVENTS = 20;
/** Losing on new data: 100+ events and an average at or under zero (the old label's first arm; labels ended 2026-12-23). */
export const losing = (r) => (r?.numbers?.events ?? 0) >= 100 && Number.isFinite(r?.numbers?.meanR) && r.numbers.meanR <= 0;
const VOL_ORDER = ["LOW", "NORMAL", "EXTREME"];
const UNREAD = "unread";

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);

/** (ms) -> the BTC trend state at that time from regime.mjs, or null (unread). null tape in = null out. */
export function makeTrendAt(btcCandles) {
  if (!Array.isArray(btcCandles) || !btcCandles.length) return () => null;
  let inputs = null;
  return (t) => {
    inputs ||= regimeInputs(btcCandles);
    return regimeAt(t, inputs, null).trend.state ?? null;
  };
}

/** The two labels for one event time. A null from a helper is "unread", never a guess. */
export function labelFor(t, trendAt, volAt) {
  return { trend: trendAt(t) ?? UNREAD, vol: volAt(t) ?? UNREAD };
}

/** One group's numbers: events, mean R, win rate (share with R > 0). */
function stats(rs) {
  const n = rs.length;
  return { n, meanR: r3(mean(rs)), winRate: n ? Math.round((1000 * rs.filter((r) => r > 0).length) / n) / 10 : null };
}

/**
 * @param events   [{ t, r }] a read's out-of-sample events with the scoreboard's R grade (r null = ungraded, dropped)
 * @param opts     { trendAt, volAt, failing, minEvents }  trendAt/volAt: (ms) -> label|null
 * @returns { overall, ungraded, slices: [{ trend, vol, n, meanR, winRate, status, why, candidate }] }
 *   meanR / winRate are null on an unread slice: it prints "unread", not 0.
 */
export function sliceEvents(events, { trendAt, volAt, failing, minEvents = MIN_SLICE_EVENTS }) {
  const graded = (events || []).filter((e) => e && Number.isFinite(e.t) && Number.isFinite(e.r));
  const groups = new Map();
  for (const e of graded) {
    const { trend, vol } = labelFor(e.t, trendAt, volAt);
    const key = `${trend}|${vol}`;
    if (!groups.has(key)) groups.set(key, { trend, vol, rs: [] });
    groups.get(key).rs.push(e.r);
  }
  const slices = [...groups.values()].map(({ trend, vol, rs }) => {
    const s = stats(rs);
    const labelUnread = trend === UNREAD || vol === UNREAD;
    const thin = s.n < minEvents;
    const read = !labelUnread && !thin;
    return {
      trend, vol, n: s.n,
      meanR: read ? s.meanR : null,
      winRate: read ? s.winRate : null,
      status: read ? "read" : UNREAD,
      why: read ? null : labelUnread ? "regime/vol unread" : `fewer than ${minEvents} events`,
      candidate: !!failing && read && s.meanR > 0,
    };
  });
  const volRank = (v) => (v === UNREAD ? 99 : VOL_ORDER.indexOf(v));
  slices.sort((a, b) => (a.trend === UNREAD) - (b.trend === UNREAD) || a.trend.localeCompare(b.trend) || volRank(a.vol) - volRank(b.vol));
  return { overall: stats(graded.map((e) => e.r)), ungraded: (events || []).length - graded.length, slices };
}

/** The read's out-of-sample events (main card coins + holdout coins) with the scoreboard's R. Same maps as exitBridge. */
export function gradedEvents(coinSetGroups, axis) {
  const reg = registrationFor(axis);
  const gen = AXES.find((a) => a.name === axis)?.gen;
  if (!reg || !gen) throw new Error(`${axis} is not a registered read with a scoreboard axis`);
  const fromMs = registeredMs(reg);
  const out = [];
  for (const sets of coinSetGroups) {
    for (const e of oosEvents(sets, gen, fromMs)) {
      const h = hourBucket(e.t);
      out.push({ t: e.t, side: e.side, coin: e.coin, r: gradeEventR(e.cbh, h, e.side, e.pmap.get(h)) });
    }
  }
  return out;
}

/** The report lines for one read. */
export function formatRead(axis, res, { failing = true, minEvents = MIN_SLICE_EVENTS } = {}) {
  const f = (x) => (x == null ? UNREAD : String(x));
  const lines = [`\n── ${axis}${failing ? " · failing" : ""} · overall ${res.overall.n} events · mean R ${f(res.overall.meanR)} · win ${f(res.overall.winRate)}%${res.ungraded ? ` · ${res.ungraded} ungraded dropped` : ""}`];
  lines.push("  trend x vol".padEnd(26) + "events".padStart(8) + "mean R".padStart(10) + "win %".padStart(9) + "  flag");
  for (const s of res.slices) {
    const label = `${s.trend} x ${s.vol}`;
    const flag = s.candidate ? "CANDIDATE" : s.status === UNREAD ? `(${s.why})` : "";
    lines.push(`  ${label.padEnd(24)}${String(s.n).padStart(8)}${f(s.meanR).padStart(10)}${f(s.winRate).padStart(9)}  ${flag}`);
  }
  lines.push(`  a slice needs >= ${minEvents} graded events and a read trend + vol; otherwise it prints "unread".`);
  return lines;
}

/** The closing list: reads with at least one candidate slice, best slice first. */
export function candidateList(results) {
  const rows = [];
  for (const { axis, res } of results) {
    const c = res.slices.filter((s) => s.candidate).sort((a, b) => b.meanR - a.meanR);
    if (c.length) rows.push({ axis, overallMeanR: res.overall.meanR, slices: c });
  }
  const lines = ["\n── candidates to split for Batch 8"];
  if (!rows.length) { lines.push("  none: no failing read has a read slice with positive mean R."); return lines; }
  for (const r of rows) {
    lines.push(`  ${r.axis} (overall mean R ${r.overallMeanR}): ${r.slices.map((s) => `${s.trend} x ${s.vol} n${s.n} meanR ${s.meanR} win ${s.winRate}%`).join(" · ")}`);
  }
  lines.push("  hypotheses only: several slices are looked at per read, so a positive slice can be noise. Test each as a new preregistered read.");
  return lines;
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!dir) { console.error("usage: node tools/explorers/failingReadsDiagnostic.mjs <dir>"); process.exit(2); }
  const load = (f, k) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), "utf8"))[k] || [] : []);
  const scPath = join(dir, "axisbt.json");
  if (!existsSync(scPath)) { console.error(`${scPath} is missing: it carries the served pipeline rows (and their numbers). Run exitBridge.mjs <dir> --fetch first.`); process.exit(2); }
  const rows = JSON.parse(readFileSync(scPath, "utf8")).pipeline?.reads;
  if (!Array.isArray(rows)) { console.error("axisbt.json has no pipeline.reads: cannot tell which reads are losing."); process.exit(2); }
  const failingAxes = rows.filter((r) => losing(r)).map((r) => r.axis);
  const btc = load("c_BTC.json", "candles");
  if (!btc.length) console.error("c_BTC.json is empty or missing: every slice will read unread.");
  const trendAt = makeTrendAt(btc), volAt = volAtFrom(btc) || (() => null);
  const set = (coin) => ({ coin, oiHist: load(`oi_${coin}.json`, "points"), candleHist: load(`c_${coin}.json`, "candles") });
  const groups = [MAIN_COINS.map(set), HOLDOUT_COINS.map(set)];
  console.log(`failing reads (${failingAxes.length}): ${failingAxes.join(", ") || "none"}`);
  console.log("events: main-card coins + holdout coins pooled; R is the scoreboard's grade; regime/vol at each event's own time.");
  const results = [];
  for (const axis of failingAxes) {
    try {
      const res = sliceEvents(gradedEvents(groups, axis), { trendAt, volAt, failing: true });
      results.push({ axis, res });
      for (const l of formatRead(axis, res)) console.log(l);
    } catch (e) {
      console.log(`\n── ${axis} · skipped: ${e.message}`);
    }
  }
  for (const l of candidateList(results)) console.log(l);
}
