// ── Wallet X-Ray grading: time windows, the copy gate, liq distance ──────────
// Pure + dependency-free (tested in xrayGrade.test.mjs) so the /analyze page and
// anything else that grades a pasted wallet read the SAME rules.
//
// The grade is its COMPONENTS (closed positions, win rate, net, profit factor) — never a
// single opaque score. Below a window's minimum number of closed positions there is no grade at
// all: the window reads ACCRUING. A "grade" on 3 fills is luck, not an edge.

// Counted in CLOSED POSITIONS since 2026-12-26 (borst), never in closing fills: one position closed in 400 pieces is 1 (hlPositions.mjs).
import { closedPositions } from "./hlPositions.mjs";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

// Minimum CLOSED positions before a window is graded. ALL shares 30D's bar: a lifetime
// of 12 is no more of a record than a month of 12.
export const XRAY_WINDOWS = [
  { key: "24H", ms: DAY, min: 5 },
  { key: "7D", ms: 7 * DAY, min: 10 },
  { key: "30D", ms: 30 * DAY, min: 20 },
  { key: "ALL", ms: null, min: 20 },
];
export const GATE_WINDOW = "30D";
// The watched (Orderly) record is graded per daily window, not per position — the same
// 20-sample bar, counted in graded days.
export const WATCHED_MIN_DAYS = 20;

export const windowSpec = (key) => XRAY_WINDOWS.find((w) => w.key === key) || XRAY_WINDOWS[2];

// Positions (or booked rows) whose close (timestamp) falls inside the window ending at `now`.
export function closedInWindow(closed, key, now) {
  const w = windowSpec(key);
  const list = Array.isArray(closed) ? closed : [];
  if (w.ms == null) return list;
  const from = now - w.ms;
  return list.filter((t) => Number.isFinite(t?.timestamp) && t.timestamp >= from && t.timestamp <= now);
}

// Does the tape reach back to the window start? When Hyperliquid history is
// truncated we hold only the most recent slice — a window older than that slice is
// graded on what we have, and must say so.
/** @param {string} key @param {number} now @param {{ truncated?: boolean, oldestTs?: number | null }} [opts] */
export function windowComplete(key, now, { truncated = false, oldestTs = null } = {}) {
  const w = windowSpec(key);
  if (!truncated) return true;
  if (w.ms == null) return false;
  return Number.isFinite(oldestTs) && oldestTs <= now - w.ms;
}

// The window grade. Same rows AnalyticsView reads (each closed position's pnl), shown as its
// parts. pf = gross win / gross loss (Infinity when there are no losses).
//   booked — every fill's money in the window (closedPositions), or null. It adds what the closed positions can't say:
//     fills = closing fills, bookedNet = all the money booked, openNet = the part booked on positions that are still open.
/** @param {any[]} closed @param {string} key @param {any[] | null} [booked] */
export function gradeWindow(closed, key, booked = null) {
  const w = windowSpec(key);
  const list = (Array.isArray(closed) ? closed : []).filter((t) => Number.isFinite(t?.pnl));
  let wins = 0, grossWin = 0, grossLoss = 0;
  for (const t of list) {
    if (t.pnl > 0) { wins++; grossWin += t.pnl; } else { grossLoss += Math.abs(t.pnl); }
  }
  const n = list.length;
  const losses = n - wins;
  const net = grossWin - grossLoss;
  const sum = (rows) => rows.reduce((s, r) => s + r.pnl, 0);
  const base = {
    key: w.key, min: w.min, closed: n, need: Math.max(0, w.min - n), net,
    ...(booked ? { fills: booked.filter((r) => r.closing).length, bookedNet: sum(booked), openNet: sum(booked.filter((r) => r.open)) } : {}),
  };
  if (n < w.min) return { ...base, status: "ACCRUING" };
  return {
    ...base,
    status: "GRADED",
    wins, losses,
    winRate: (wins / n) * 100,
    pf: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
    avgWin: wins ? grossWin / wins : 0,
    avgLoss: losses ? grossLoss / losses : 0,
    expectancy: net / n,
  };
}

/** @param {any[]} closed @param {number} now @param {any[] | null} [booked] */
export function gradeAllWindows(closed, now, booked = null) {
  const out = {};
  for (const w of XRAY_WINDOWS) out[w.key] = gradeWindow(closedInWindow(closed, w.key, now), w.key, booked && closedInWindow(booked, w.key, now));
  return out;
}

// 30D is the default — it answers "is this edge still alive". If 30D can't be graded
// yet, fall back to ALL when ALL can; otherwise stay on 30D and show it accruing.
export function defaultWindow(grades) {
  if (grades?.["30D"]?.status === "GRADED") return { key: "30D", fellBack: false };
  if (grades?.ALL?.status === "GRADED") return { key: "ALL", fellBack: true };
  return { key: "30D", fellBack: false };
}

// The decay row: how the edge holds up as the window narrows (ALL → 30D → 7D).
export function decayRow(grades) {
  return ["ALL", "30D", "7D"].map((key) => {
    const g = grades?.[key];
    return g && g.status === "GRADED"
      ? { key, status: "GRADED", pf: g.pf, closed: g.closed }
      : { key, status: "ACCRUING", pf: null, closed: g?.closed ?? 0, need: g?.need ?? windowSpec(key).min };
  });
}

// ── The copy gate ─────────────────────────────────────────────────────────────
// Nothing one-taps a copy unless the wallet's recent record clears the bar:
//   evidence  = a GRADED 30D Hyperliquid window that is net positive with PF > 1,
//               OR a watched Orderly record with ≥ 20 graded days, net positive;
//   veto      = ANY graded evidence that is negative (30D net ≤ 0 or PF ≤ 1, a 30D net that turns
//               negative once the losses booked on still-open positions are counted, or the
//               watched record underwater) — a weak read on one venue isn't
//               outvoted by a good one on the other.
// Returns the reasons in plain words so a locked gate can say WHY, not just hide.
// A PARTIAL 30D window (2026-11-21) is not a 30-day record: when Hyperliquid's tape reaches back only N < 30 days
// (`hl30CoveredDays`), a positive read there is not evidence (a 17k-trade bot cleared the gate on 5 days); a negative
// one still vetoes. null = the tape covers the whole window (or the caller can't tell, the old behaviour).
/** @param {{ hl30?: any, watched?: any, hl30CoveredDays?: number | null }} [input] */
export function edgeGate({ hl30 = null, watched = null, hl30CoveredDays = null } = {}) {
  const reasons = [];
  const evidence = [];
  let veto = false;
  const partial30 = Number.isFinite(hl30CoveredDays) && hl30CoveredDays < 30;

  if (hl30) {
    if (hl30.status !== "GRADED") {
      // Too few closed positions is no evidence for copying, but a loss booked in many pieces still counts against it, as it always did.
      const losing = hl30.fills >= hl30.min && hl30.bookedNet <= 0;
      if (losing) veto = true;
      reasons.push(`Hyperliquid 30D: ${closedText(hl30)}, ${hl30.min} needed${losing ? ", and net negative" : ""}`);
    } else if (hl30.net <= 0 || !(hl30.pf > 1)) {
      veto = true;
      reasons.push(`Hyperliquid 30D: ${hl30.net <= 0 ? "net negative" : "no edge"} (PF ${fmtPf(hl30.pf)} over ${closedText(hl30)})`);
    } else if (Number.isFinite(hl30.bookedNet) && hl30.bookedNet <= 0) {
      veto = true;
      reasons.push(`Hyperliquid 30D: net negative once positions still open are counted (${closedText(hl30)})`);
    } else if (partial30) {
      const d = Math.max(0, Math.floor(hl30CoveredDays));
      reasons.push(`Hyperliquid 30D: the tape covers only the last ${d} day${d === 1 ? "" : "s"} of 30, not a 30-day record`);
    } else {
      evidence.push({ source: "HL30", label: `30D record · ${closedText(hl30)} · PF ${fmtPf(hl30.pf)} · ${hl30.winRate.toFixed(0)}% win` });
    }
  }

  if (watched && !watched.building && Number.isFinite(watched.netRealized)) {
    const days = watched.gradedWindows ?? 0;
    if (watched.netRealized < 0) {
      veto = true;
      reasons.push(`Watched record underwater over ${watched.daysTracked ?? days}d`);
    } else if (days < WATCHED_MIN_DAYS) {
      reasons.push(`Watched record: ${days} watched day${days === 1 ? "" : "s"}, needs ${WATCHED_MIN_DAYS}`);
    } else if (watched.netRealized > 0 && watched.netWatched > 0) {
      evidence.push({ source: "WATCHED", label: `watched ${days}d · net positive` });
    } else if (watched.netRealized > 0) {
      // Not a veto: a 30-day fill record can still clear it. An unread watched sum fails closed here.
      reasons.push("Watched record: gains came between reads, none net on watched days");
    } else {
      reasons.push("Watched record flat — no edge shown");
    }
  }

  if (!evidence.length && !reasons.length) reasons.push("No Hyperliquid fills or watched record to read yet");
  const pass = !veto && evidence.length > 0;
  // The real count, or null when there is no watched record to count (never a stand-in number).
  const watchedDays = watched && !watched.building && Number.isFinite(watched.gradedWindows) ? watched.gradedWindows : null;
  return { pass, evidence, reasons: pass ? [] : reasons, watchedDays };
}

/** The copy lock's progress line. No count = "unread" and no bar (pct null).
 * @param {{ watchedDays?: number | null }} gate */
export function copyGateProgress(gate) {
  const days = gate?.watchedDays;
  if (days == null || !Number.isFinite(days) || days < 0) return { text: "WATCHED DAYS: UNREAD", pct: null };
  const shown = Math.min(WATCHED_MIN_DAYS, days);
  const pct = Math.round((shown / WATCHED_MIN_DAYS) * 100);
  return { text: `${shown} / ${WATCHED_MIN_DAYS} WATCHED DAYS (${pct}%)`, pct };
}

/** "1 closed position" · "7 closed positions" */
export const closedWord = (n) => `${Number(n).toLocaleString("en-US")} closed position${n === 1 ? "" : "s"}`;
/** The count with where it came from: "7 closed positions from 4,762 closing fills". So a wallet with hundreds of partial fills reads why.
 * @param {{ closed: number, fills?: number }} g a window grade */
export const closedText = (g) => closedWord(g.closed) + (g.fills > g.closed ? ` from ${g.fills.toLocaleString("en-US")} closing fills` : "");

export function fmtPf(pf) {
  if (pf === Infinity) return "∞";
  return Number.isFinite(pf) ? pf.toFixed(2) : "—";
}

// The verdict on the total since the first read, shared by the X-Ray headline and its share card.
// Under 50¢ either way is flat: it reads as $0, so it is neither positive nor underwater.
export function sinceFirstRead(net) {
  if (Math.abs(net || 0) < 0.5) return { tone: "flat", label: "Flat since first read" };
  return net > 0 ? { tone: "pos", label: "Net positive since first read" } : { tone: "neg", label: "Underwater since first read" };
}

// ── Watched-record windows (Orderly) ──────────────────────────────────────────
// Net realized over the window from the daily snapshot series. Needs a snapshot at or
// before the window start — if watching began later the window isn't covered and we
// say how much IS covered instead of passing a short span off as the full window.
export function watchedWindow(series, key, now) {
  const w = windowSpec(key);
  const s = (Array.isArray(series) ? series : [])
    .filter((p) => Number.isFinite(p?.t) && Number.isFinite(p?.realized))
    .sort((a, b) => a.t - b.t);
  if (s.length < 2) return { key: w.key, covered: false, coveredDays: 0 };
  const last = s[s.length - 1];
  const coveredDays = (last.t - s[0].t) / DAY;
  // A series that stopped updating can't speak for "the last 24h".
  if (now - last.t > 2.5 * DAY) return { key: w.key, covered: false, coveredDays, stale: true };
  if (w.ms == null) return { key: w.key, covered: true, coveredDays, net: last.realized - s[0].realized };
  // Allow a few hours of cron slack on the baseline snapshot.
  const from = now - w.ms + 6 * HOUR;
  let base = null;
  for (const p of s) { if (p.t <= from) base = p; else break; }
  if (!base || base === last) return { key: w.key, covered: false, coveredDays };
  return { key: w.key, covered: true, coveredDays, net: last.realized - base.realized };
}

// ── Liquidation distance ──────────────────────────────────────────────────────
// % the mark must move against the position to hit the venue-REPORTED liq price.
// Only ever computed from a reported liq price — never estimated. null = none reported
// (e.g. Hyperliquid cross margin with no liq in range, or a venue that doesn't publish it).
export function liqDistancePct(side, mark, liq) {
  const m = Number(mark), l = Number(liq);
  if (!Number.isFinite(m) || m <= 0 || !Number.isFinite(l) || l <= 0) return null;
  const d = side === "SHORT" ? (l - m) / m : (m - l) / m;
  return Math.max(0, d * 100);
}

// Hyperliquid coin → Orderly coin (mirrors the worker's hlCoinToOrderly): HL's k-prefixed
// thousand-unit coins are 1000-prefixed on Orderly; builder-deployed "dex:COIN" markets
// have no Orderly twin. Copy is offered only when the result is a LISTED Orderly perp.
export function hlCoinToOrderly(coin) {
  if (!coin || coin.includes(":")) return null;
  if (/^k[A-Z]/.test(coin)) return "1000" + coin.slice(1);
  return coin;
}

// ── The whole X-Ray read, composed once ───────────────────────────────────────
// Everything the /analyze page derives from a fill tape, in one call: the closed positions,
// the per-window grades, the default window, the decay row, which windows a partial tape
// can't fully cover, and the copy gate. The page, its compare table and the copilot's
// xray_wallet tool all use THIS, so none can quote a grade another wouldn't show (e.g. a win
// rate on a window the page calls ACCRUING, or "worth copying" on a wallet whose copy is locked).
//   fills        — HL fills, oldest → newest (the stored tape or a direct read)
//   completeFrom — tape complete from (null = from the wallet's first fill)
//   track        — the watched Orderly record (xrayTrack) or null
// lifetime = all the money the fills booked, still-open positions included; null = nothing was ever closed.
/** @param {{ fills?: any[], completeFrom?: number | null, track?: any, now?: number }} [input] */
export function xraySummary({ fills = [], completeFrom = null, track = null, now = Date.now() } = {}) {
  const { positions, booked, unmatched, gaps, openDays } = closedPositions(fills, { completeFrom });
  const hasTape = booked.some((r) => r.closing);
  const grades = hasTape ? gradeAllWindows(positions, now, booked) : null;
  const dflt = grades ? defaultWindow(grades) : { key: "30D", fellBack: false };
  const oldestTs = completeFrom ?? (fills.length ? Number(fills[0].time) : null);
  const partialWindows = completeFrom != null && hasTape
    ? XRAY_WINDOWS.map((w) => w.key).filter((k) => !windowComplete(k, now, { truncated: true, oldestTs }))
    : [];
  const hl30CoveredDays = partialWindows.includes("30D") && Number.isFinite(oldestTs) ? (now - oldestTs) / 86400000 : null;
  const gate = edgeGate({ hl30: grades ? grades["30D"] : null, watched: track && !track.building ? track : null, hl30CoveredDays });
  return {
    positions, unmatched, gaps, openDays, grades, lifetime: grades ? grades.ALL.bookedNet : null, defaultWindow: dflt, decay: grades ? decayRow(grades) : null,
    partialWindows, gate, completeFrom, oldestTs,
  };
}

/** What the counts leave out, in words, or null: fills Hyperliquid's list skipped, and closes no position could be worked out for.
 * @param {{ unmatched?: number, gaps?: number } | null} s */
export function countNote(s) {
  const n = (v, one) => `${v.toLocaleString("en-US")} ${one}${v === 1 ? "" : "s"}`;
  return [
    s?.gaps > 0 ? `Hyperliquid’s list skips some of this wallet’s fills (${n(s.gaps, "gap")}), so the count can be a little off.` : null,
    s?.unmatched > 0 ? `${n(s.unmatched, "older closing fill")} left out: we couldn’t tell which position they closed.` : null,
  ].filter(Boolean).join(" ") || null;
}
