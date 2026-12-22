// Is the 12-hourly wallet sweep (sweepTrackedXray, routes-smart.mjs) actually reading wallets? (2026-12-22)
// The sweep caught every error so one wallet never stops the rest, and said so nowhere: a wallet that threw counted as
// nothing, and with the indexer fully down each wallet read as "no markets", so a dead sweep logged "0 partial". Now
// every wallet ends in ONE outcome, the job's heartbeat (jobBeats.mjs `xraysweep`) is stamped only by a sweep that
// read most of them, and a wallet that keeps failing while the rest read fine is named to the owner.
// Pure: no fetch, no KV. Tested in xraySweepHealth.test.mjs.

export const SWEEP_LAST_KEY = "xray:sweep:last"; // LAB_STORE: the last sweep's counts + the wallets failing in a row
/** A venue's half of the sweep holds while at most this share of its wallets failed to read. */
export const SWEEP_BAD_SHARE = 0.5;
/** This many wallets in a row with EVERY venue unread = the indexer is down: stop asking (each costs ~25 s of retries,
 *  and a sweep that outlives its cron run is killed before it can record anything). */
export const DOWN_STREAK = 5;
/** Named to the owner after this many failed sweeps in a row (two a day, so about two days). */
export const WALLET_ALERT_RUNS = 4;
const NAMED_MAX = 5;

const half = (n, bad) => n === 0 || bad / n <= SWEEP_BAD_SHARE;

/** Did this sweep read most of what it set out to, on each venue? No wallets at all = the board was unread: no. */
export function sweepOk(r) {
  if (!r || !(r.watched > 0) || r.aborted) return false;
  return half(r.watched, (r.partial || 0) + (r.failed || 0)) && half(r.hl?.watched || 0, r.hl?.partial || 0);
}

/**
 * The wallets failing in a row: `bad` = this sweep's failures [{ wallet, venue, why }]; a wallet that read (or left the
 * list) drops out. `reached` = the "venue:wallet" keys this sweep got to: after an abort the rest keep their count.
 */
export function nextFailing(prev, bad, { reached, listed, now }) {
  const id = (f) => `${f.venue}:${f.wallet}`;
  const was = new Map((Array.isArray(prev) ? prev : []).filter((f) => f?.wallet && f.venue).map((f) => [id(f), f]));
  const out = bad.map((f) => { const p = was.get(id(f)); return { ...f, runs: (p?.runs || 0) + 1, since: p?.since || now }; });
  for (const [k, f] of was) if (!reached.has(k) && listed.has(k)) out.push(f);
  return out;
}

const shortAddr = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const VENUE = { orderly: "Orderly", hl: "Hyperliquid" };

/**
 * "Needs you" items for the owner digest (alerted once per wallet by its pending rule). Nothing while the sweep itself is
 * broken: that is the late heartbeat's alert, and naming every wallet on top would bury it.
 */
export function sweepItems(last) {
  if (!last || !sweepOk(last)) return [];
  const stuck = (last.failing || []).filter((f) => f.runs >= WALLET_ALERT_RUNS).sort((a, b) => b.runs - a.runs);
  const out = stuck.slice(0, NAMED_MAX).map((f) => ({
    key: `xraysweep:${f.venue}:${f.wallet}`,
    text: `The wallet sweep hasn't read ${shortAddr(f.wallet)} on ${VENUE[f.venue] || f.venue} for ${f.runs} sweeps in a row (${f.why}), so its Tracked Record has a hole since ${new Date(f.since).toISOString().slice(0, 10)}. The other wallets read fine.`,
  }));
  if (stuck.length > NAMED_MAX) out.push({ key: "xraysweep:more", text: `${stuck.length - NAMED_MAX} more wallets are unread by the wallet sweep the same way.` });
  return out;
}
