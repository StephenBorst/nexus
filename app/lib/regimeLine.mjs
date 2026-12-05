// Market regime (borst 2026-12-05, Phase 1 "regime tagging"): the words, shared by lab-api (GET /intel/regime) and the
// Lab's one-line strip (RegimeLine.tsx). Three labels on the market, each a fixed rule over public data:
//   trend  BTC's last complete UTC 4h close vs the EMA-20 of complete 4h closes: UP / DOWN (the trend-gate study's rule,
//          explorerReads trend4hByHour, one copy). No CHOP: a third state is a new rule and would need its own page.
//   vol    BTC's 4h ATR-14 (as a fraction of the close) ranked against its own last 30 days of complete 4h bars:
//          ≤ 20th percentile LOW, ≥ 95th EXTREME, else NORMAL (95th since rule v2, borst 2026-12-05: v1's 90th fired
//          about a third of the hours in a multi-week move; a 90-day lookback fired more, so the cutoff moved instead).
//   macro  ACTIVE from 15 minutes before to 30 minutes after a high-impact US release on /intel/calendar, else CLEAR.
// A label, not a read: nothing graded, nothing trades on it. Ink only, no green / red, no risk-on words (test-pinned).

export const REGIME_RULES = Object.freeze({
  atrBars: 14,             // true ranges in the ATR (a simple mean, as app/lib/atr.mjs h4Atr14Frac)
  volWindowBars: 180,      // 30 days of complete 4h bars
  volMinBars: 120,         // 20 days before the percentile is read
  lowPct: 20,              // ≤ this percentile = LOW
  extremePct: 95,          // ≥ this percentile = EXTREME (rule v2; v1 = 90)
  macroBeforeMin: 15,      // a release window opens 15 min before
  macroAfterMin: 30,       // … and closes 30 min after
  macroImpact: "High",
  staleBarH: 3,            // BTC's newest recorded hourly bar older than this = the trend / vol are unread
});

export const REGIME_NOTE = "A label on the market, not a signal. Not graded.";

/** "Regime · BTC 4h DOWN · Vol NORMAL · Macro CLEAR"; an unread part says "unread". */
export function regimeLine(r) {
  if (!r || typeof r !== "object") return "Regime · unread";
  const word = (x) => (x ? String(x) : "unread");
  const macro = r.macro?.state === "ACTIVE" && r.macro?.event?.title ? `ACTIVE (${r.macro.event.title})` : word(r.macro?.state);
  return `Regime · BTC 4h ${word(r.trend?.state)} · Vol ${word(r.vol?.state)} · Macro ${macro}`;
}

/** What each part means, in plain words (the strip's hover text). */
export function regimeHover(r) {
  const parts = [
    "BTC 4h: the last complete 4-hour close above (UP) or below (DOWN) its 20-bar EMA.",
    `Vol: BTC's 4h ATR-14 against its own last 30 days (LOW ≤ ${REGIME_RULES.lowPct}th percentile, EXTREME ≥ ${REGIME_RULES.extremePct}th).`,
    `Macro: ACTIVE from ${REGIME_RULES.macroBeforeMin} min before to ${REGIME_RULES.macroAfterMin} min after a high-impact US release.`,
  ];
  if (Number.isFinite(r?.vol?.pct)) parts.push(`Vol now: ${r.vol.pct}th percentile.`);
  parts.push(REGIME_NOTE);
  return parts.join(" ");
}
