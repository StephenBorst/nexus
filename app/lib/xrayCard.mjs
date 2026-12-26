// ── Wallet X-Ray share card: what a shared link says ─────────────────────────
// Pure + dependency-free (tested in xrayCard.test.mjs). The worker builds the unfurl
// title/description AND the PNG card from this, using the SAME grading code the page
// uses (xrayGrade.mjs) on the SAME stored tape — so a shared card can't disagree with
// the page it links to.
//
// Rules (Ember + borst, 2026-09-25):
//  • The card is always the 30D grade, shown as its PARTS (net, closed positions, win rate, PF),
//    lifetime as a context line. Never a 0–100 score. The net is the HEADLINE, so the
//    stat row carries the other parts (closed positions, win rate, PF, avg per position) — the net
//    figure appears once, never twice on the same card.
//    (Grok's revision puts "30D ROI" first. The stored tape has no capital base —
//    fills only — so a true ROI is not computable here; avg per position is the return
//    figure the tape can honestly print. Wiring a capital source is a Stephen call.)
//  • Below 30D's minimum the card says ACCRUING — no grade is invented for a preview.
//  • Orderly-only wallets (no Hyperliquid tape) show their WATCHED record instead.
//  • Every card is dated (it's a snapshot) and discloses a partial tape.
//  • No copy/trade prompt on the card — it's evidence; the copy gate lives on the page.
import { closedWord, fmtPf, WATCHED_MIN_DAYS, sinceFirstRead } from "./xrayGrade.mjs";
import { fmtUsdCompact } from "./fmtUsd.mjs";

const DAY = 86400000;

export const shortAddr = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`;

// "Sep 25 · 14:00 UTC" (+ year when not this year) — deterministic, no locale drift.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function utcStamp(ts, now = ts) {
  const d = new Date(ts);
  const y = d.getUTCFullYear() !== new Date(now).getUTCFullYear() ? ` ${d.getUTCFullYear()}` : "";
  const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${y} · ${hh}:${mm} UTC`;
}
export function utcDay(ts, now = ts) {
  const d = new Date(ts);
  const y = d.getUTCFullYear() !== new Date(now).getUTCFullYear() ? ` ${d.getUTCFullYear()}` : "";
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${y}`;
}

const tone = (n) => (n > 0 ? "pos" : n < 0 ? "neg" : "flat");

// Inputs:
//   address      — the wallet
//   summary      — xraySummary of the stored tape (the page's own read), or null
//   completeFrom — tape complete from (null = from the wallet's first fill)
//   track        — the watched Orderly record (xrayTrack) or null
//   now          — grading time (the card's date)
export function xrayCard({ address, summary = null, completeFrom = null, track = null, now = Date.now() }) {
  const who = shortAddr(address);
  const stamp = utcStamp(now, now);
  const base = { address: String(address).toLowerCase(), who, stamp, window: "30D" };

  if (summary?.grades) {
    const g = summary.grades["30D"], all = summary.grades.ALL;
    const partial30 = completeFrom != null && completeFrom > now - 30 * DAY;
    const lifetime = `lifetime ${fmtUsdCompact(summary.lifetime)} · ${closedWord(all.closed)}`
      + (completeFrom != null ? ` since ${utcDay(completeFrom, now)}` : "");
    const partialNote = partial30 ? `partial tape — complete from ${utcDay(completeFrom, now)}` : null;
    if (g.status === "GRADED") {
      return {
        ...base, kind: "HL", status: "GRADED",
        headline: `30D · ${fmtUsdCompact(g.net)} net`,
        headlineTone: tone(g.net),
        stats: [
          { label: "CLOSED POSITIONS", value: String(g.closed), tone: "flat" },
          { label: "WIN RATE", value: `${g.winRate.toFixed(0)}%`, tone: "flat" },
          { label: "PROFIT FACTOR", value: fmtPf(g.pf), tone: g.pf > 1 ? "pos" : "neg" },
          { label: "AVG PER POSITION", value: fmtUsdCompact(g.expectancy), tone: tone(g.expectancy) },
        ],
        context: lifetime, partialNote,
        title: `${who} · 30D PF ${fmtPf(g.pf)} · ${g.winRate.toFixed(0)}% win · ${closedWord(g.closed)} — Wallet X-Ray`,
        description: `${fmtUsdCompact(g.net)} net over 30 days · ${lifetime}. Read from public Hyperliquid fills, ${stamp}.`,
      };
    }
    return {
      ...base, kind: "HL", status: "ACCRUING",
      headline: "30D · ACCRUING",
      headlineTone: "flat",
      stats: [
        { label: "CLOSED POSITIONS", value: String(g.closed), tone: "flat" },
        { label: "NEEDED", value: String(g.min), tone: "flat" },
        { label: "NET SO FAR", value: fmtUsdCompact(g.net), tone: tone(g.net) },
        { label: "LIFETIME", value: fmtUsdCompact(summary.lifetime), tone: tone(summary.lifetime) },
      ],
      context: `${g.closed} of ${g.min} closed positions in 30 days · ${lifetime}`,
      partialNote,
      title: `${who} · 30D accruing (${g.closed}/${g.min} closed positions) — Wallet X-Ray`,
      description: `Not enough closed positions in 30 days to read yet (${g.closed} of ${g.min}) · ${lifetime}. Public Hyperliquid fills, ${stamp}.`,
    };
  }

  if (track && !track.building && Number.isFinite(track.netRealized)) {
    const days = track.gradedWindows ?? 0;
    const span = Math.round(track.daysTracked ?? days);
    const green = track.winWindowRate != null ? `${track.winWindowRate}%` : "—";
    const dd = Number.isFinite(track.maxDrawdown) ? fmtUsdCompact(-Math.abs(track.maxDrawdown)) : "—";
    const graded = days >= WATCHED_MIN_DAYS;
    const flat = sinceFirstRead(track.netRealized).tone === "flat";
    const netText = flat ? "$0" : fmtUsdCompact(track.netRealized);
    const netTone = flat ? "flat" : tone(track.netRealized);
    return {
      ...base, kind: "WATCHED", status: graded ? "GRADED" : "ACCRUING", window: "WATCHED",
      headline: !graded ? "SINCE FIRST READ · ACCRUING" : flat ? `${span}D · FLAT SINCE FIRST READ` : `${span}D SINCE FIRST READ · ${netText} net`,
      headlineTone: graded ? netTone : "flat",
      stats: [
        // Net realized is the headline when graded, so the row carries the per-day average
        // instead — the net figure appears once. Accruing cards have no headline number and
        // keep the realised net in the row.
        graded
          ? { label: "AVG PER DAY", value: flat ? "$0" : fmtUsdCompact(track.netRealized / (span || 1)), tone: netTone }
          : { label: "NET REALIZED", value: netText, tone: netTone },
        { label: "WATCHED DAYS", value: `${days}${graded ? "" : `/${WATCHED_MIN_DAYS}`}`, tone: "flat" },
        { label: "GREEN DAYS", value: green, tone: "flat" },
        { label: "MAX DRAWDOWN", value: dd, tone: "flat" },
      ],
      context: `Orderly network · realized PnL since first read (${span}d), from daily snapshots`,
      partialNote: null,
      title: graded
        ? `${who} · Orderly, ${flat ? `flat since first read (${span}d)` : `${span}d since first read · ${netText} net`} · ${green} green days — Wallet X-Ray`
        : `${who} · Orderly, ${days}/${WATCHED_MIN_DAYS} daily reads since first read — Wallet X-Ray`,
      description: `${flat ? "Flat" : `${netText} realized`} since first read (${span}d) on the Orderly network. Read from the public indexer, ${stamp}.`,
    };
  }

  return {
    ...base, kind: "NONE", status: "NONE", window: "—",
    headline: "NO PUBLIC RECORD YET",
    headlineTone: "flat",
    stats: [],
    context: "No perp fills on Hyperliquid and no watched Orderly record for this wallet yet",
    partialNote: null,
    title: `${who} — Wallet X-Ray`,
    description: `Paste any wallet, get its perp record from public data. ${stamp}.`,
  };
}

// Cache/version key for the card image: changes when the tape gains fills or the watched
// record gains a snapshot, so a re-share after new activity gets a fresh image URL
// (X caches an image URL for days; a new URL is the only way to refresh it). "p" = counted in closed positions (2026-12-26):
// a card drawn on the old trade count never serves again.
export function cardVersion({ newestFillTs = null, fillCount = 0, trackPoints = 0 }) {
  return `${Number(newestFillTs) || 0}-${fillCount}-${trackPoints}-p`;
}
