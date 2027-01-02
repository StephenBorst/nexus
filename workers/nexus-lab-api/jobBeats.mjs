// lab-api's scheduled jobs leave a heartbeat (2026-11-16, borst: "a call missed the Lab and nobody was told"). The
// brain and exec already stamp ops:brain:heartbeat / ops:exec:heartbeat for the ops monitor; lab-api's own jobs (the
// minute grader, the on-chain watchdog, the paper tape check, the scoreboard rebuild) stamped nothing,
// so a job that kept throwing left only a log line. Each now stamps its own key after a run that finished; the daily
// digest names any that are late, and the ops monitor (nexus-ledger-anchor) alerts when the minute grader's stamp goes
// stale, which also means lab-api's scheduler itself stopped (the digest can't say that: it runs on the same cron).
// One key per job (KV has no compare-and-set: jobs finishing in the same minute must not overwrite each other).

export const BEAT_PREFIX = "ops:labapi:beat:";
export const JOBS = Object.freeze([
  { id: "m1", label: "minute call check", maxMin: 15 },          // stamped on every 5th minute's successful run
  // Settling published calls (settlement.mjs, hourly at :17): stamped only when both passes ran to the end and most wallets were read,
  // so one bad hour is forgiven and a second in a row alerts.
  { id: "settle", label: "call settlement", maxMin: 150, alert: true,
    why: "Published calls may not be settling: no results, no removed-market checks and no alerts until it runs again. Nothing is lost: the next good run settles everything it missed from the same public prices." },
  { id: "regwatch", label: "on-chain watchdog", maxMin: 20 },
  { id: "tape", label: "paper tape check", maxMin: 150 },
  { id: "scoreboard", label: "scoreboard rebuild", maxMin: 150 },
  // The calendar-windows study's release log (macroLog.mjs, */5): stamped only after a run that READ the macro calendar.
  // /intel/calendar forgets a release 6h after it is out, so a stall past ~5h50m loses releases for good (their hours
  // stay UNLABELLED). 90 min warns well before that; `alert` = the hourly owner alert, not only the daily line.
  { id: "macrolog", label: "macro release log", maxMin: 90, alert: true,
    why: "Past ~6h, releases it missed are lost to the calendar-windows study for good (those hours stay unlabelled)." },
  // The paper bots' permanent trade ledger (runLedger.mjs): stamped when every bot was read and stored.
  { id: "ledger", label: "paper trade ledger", maxMin: 24 * 60 },
  // The history archive (histArchive.mjs): stamped only when every series is archived. The rolling window keeps ~90 days,
  // so a late archive loses nothing for weeks; a day's limit leaves plenty of room to fix it.
  { id: "histarc", label: "history archive", maxMin: 24 * 60, alert: true,
    why: "Nothing is lost yet: rows roll off ~90 days after they are recorded, and the next good run catches up." },
  // The OKX basis recorder (basisRecorder.mjs, 3 runs an hour): stamped only while coverage holds, never just for running.
  { id: "basis", label: "OKX basis coverage check", maxMin: 180, alert: true,
    why: "It counts a run only while every coin has at least 22 of its last 24 hours of basis:hist, so either hours are being lost or the recorder stopped. Lost hours can't be put back without moving recorded events: open /intel/basis-coverage." },
  // The OKX open-interest recorder (okxOi.mjs): stamped when every coin is up to date. It refills missed hours from OKX's
  // own 60 days, so a late day costs nothing: the daily line is enough.
  { id: "okxoi", label: "OKX open interest", maxMin: 24 * 60 },
  // The OKX taker-flow recorder (okxTaker.mjs): the same rule. OKX keeps 30 days of spot and 60 of perp to refill from.
  { id: "okxtaker", label: "OKX taker flow", maxMin: 24 * 60 },
  // The OKX liquidation recorder (okxLiq.mjs). OKX keeps 24 hours and dropped the endpoint from its docs, so this one alerts while there is still time.
  { id: "okxliq", label: "OKX liquidation recorder", maxMin: 6 * 60, alert: true,
    why: "OKX keeps only its last 24 hours, so hours start to be lost for good about 22 hours after the last good run. Nothing trades on it. What failed: /intel/okx-liq." },
  // Global positioning (globalPositioning.mjs): stamped when the hour is recorded. Hyperliquid serves no past open interest,
  // so a missed hour is gone, but nothing trades on it: a line in the daily digest, no alert.
  { id: "gpos", label: "Hyperliquid positioning", maxMin: 180 },
  // Hyperliquid's settled funding (hlFundingHistory.mjs): stamped by a run with no failure. It refills what it missed.
  { id: "hlfund", label: "Hyperliquid funding history", maxMin: 24 * 60 },
  // Who holds Orderly's open interest (orderlyCrowd.mjs): stamped when the hour is recorded in both its series.
  { id: "orpos", label: "Orderly wallet-concentration recorder", maxMin: 180, alert: true,
    why: "Orderly keeps no past for it, so every missed hour is gone. Nothing trades on it. What failed: /intel/orderly-positioning." },
  // Orderly's order books, once a minute (paperBooks.mjs): stamped on a 5th minute that read most of them.
  { id: "pbooks", label: "order-book recorder", maxMin: 60, alert: true,
    why: "Paper trades that open or close now get no slippage cost on /proof, for good. The paper records themselves are untouched." },
  // Price alerts people set (priceWatch.mjs, */5): stamped by a run that finished, never by one that threw.
  { id: "palerts", label: "price-alert check", maxMin: 30, alert: true,
    why: "Alerts people set aren't being checked. The next good run looks back up to 6 hours, so an outage shorter than that only makes them late." },
  // The wallet sweep (routes-smart.mjs sweepTrackedXray, every 12h): stamped only when it read most of its wallets
  // (xraySweepHealth.mjs sweepOk). 26h = one bad run is forgiven (the next still stores that day's row); two in a row alert.
  { id: "xraysweep", label: "wallet sweep", maxMin: 26 * 60, alert: true,
    why: "It counts a run only when it read most of the tracked wallets. Each day it misses is a hole in every Tracked Record: P&L made across a hole is never counted." },
  // Three hourly feeds strategies trade on, unwatched until 2027-01. Each stamps itself, and only when most of its coins got their
  // hour (mostFresh): one coin missing one hour is normal and stays quiet. None can be refilled later.
  { id: "smart", label: "smart-wallet feed", maxMin: 180, alert: true,
    why: "It counts an hour only when the tracked wallets were all read and most coins they hold were recorded. Missed hours can't be recorded later, and strategies that follow smart wallets get no signals from them." },
  { id: "liq", label: "liquidation feed", maxMin: 180, alert: true,
    why: "It counts an hour only when most of its coins were recorded with real orders from OKX. Missed hours can't be recorded later, and strategies that trade liquidations get no signals from them." },
  { id: "cvd", label: "buy/sell flow feed", maxMin: 180, alert: true,
    why: "It counts an hour only when most coins were recorded on both the perp and the spot side. Missed hours can't be recorded later, and strategies that use buy/sell flow get no signals from them." },
  // The owner alerts themselves (opsDigest.mjs). No `alert`: a dead job can't report its own death. The ops monitor
  // (nexus-ledger-anchor monitor.mjs) watches this stamp; here it is only a line in the daily digest.
  { id: "digest", label: "owner alerts", maxMin: 150 },
]);

/** Did most of a feed's coins get their hour? None to record = no: that proves nothing. */
export const mostFresh = (fresh, total) => total > 0 && fresh / total > 0.5;

const kvOf = (env) => env.NEXUS_AGENT || env.LAB_STORE;

/** Stamp a job's heartbeat. Never throws: a failed stamp must not fail the job. */
export async function stampJob(env, id, now = Date.now()) {
  try { await kvOf(env).put(BEAT_PREFIX + id, String(now)); } catch (e) { console.error(`[beat] ${id}:`, String(e?.message || e)); }
}

/** Every job's last stamp ({ id: ms | null }), null when unread or never stamped. */
export async function readBeats(env) {
  const out = {};
  for (const j of JOBS) {
    try { const v = Number(await kvOf(env).get(BEAT_PREFIX + j.id)); out[j.id] = Number.isFinite(v) && v > 0 ? v : null; }
    catch { out[j.id] = null; }
  }
  return out;
}

/** Jobs whose last stamp is older than their limit. A job never stamped is left out (a first rollout isn't an outage). */
export function staleJobs(beats, now = Date.now()) {
  return JOBS.filter((j) => beats?.[j.id] && now - beats[j.id] > j.maxMin * 60_000)
    .map((j) => ({ id: j.id, label: j.label, ageMin: Math.round((now - beats[j.id]) / 60_000) }));
}

/** Late jobs that raise the hourly owner alert (`alert: true`), for opsDigest's jobAlerts. null beats = null (unread). */
export function alertJobs(beats, now = Date.now()) {
  if (!beats) return null;
  const late = new Map(staleJobs(beats, now).map((j) => [j.id, j]));
  return JOBS.filter((j) => j.alert).map((j) => ({ id: j.id, label: j.label, why: j.why, late: late.has(j.id), ageMin: late.get(j.id)?.ageMin ?? null, stamped: !!beats[j.id] }));
}

/** The digest's line. */
export function jobsLine(beats, now = Date.now()) {
  if (!beats) return "Job stamps unread right now.";
  const late = staleJobs(beats, now);
  const fmt = (m) => (m < 90 ? `${m} min` : `${Math.round(m / 60)}h`);
  const never = JOBS.filter((j) => !beats[j.id]).map((j) => j.label);
  const parts = [late.length ? `Late: ${late.map((j) => `${j.label} (last ran ${fmt(j.ageMin)} ago)`).join(", ")}. Check the lab-api logs.` : "All ran on time."];
  if (never.length) parts.push(`No stamp yet: ${never.join(", ")}.`);
  return parts.join(" ");
}
