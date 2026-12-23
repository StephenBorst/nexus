// Words and counts for /proof's comparison with random entries. Pure; display only: no new score, no ranking of its own.
//   • The stage counts come from the board's own groups (signalCard.mjs boardGroups), so they can't drift from it.
//   • A read vs random is said in words (`randomWord`), by the backtest's own baselineVerdict cutoffs.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The strip: Cleared · Leads · Still testing, counted from the board's groups (a missing group = 0).
 * With the recorded verdicts (borst 2026-12-12), a read whose recorded 30-trade verdict is FAIL is counted as `failed`
 * and LEFT OUT of its group's count, so the four numbers sum to every registered read on the board's first three
 * groups. Counting only: the row stays where the board puts it, no stage, sort or group moves.
 */
export function statusCounts(groups, judgments) {
  const rowsOf = (k) => (Array.isArray(groups) ? groups.find((g) => g.key === k)?.rows ?? [] : []);
  const failedRow = (r) => { const j = judgments?.[r?.a?.name ?? r?.reg?.axis]; return j?.recorded === true && j.verdict === "FAIL"; };
  const n = (k) => rowsOf(k).filter((r) => !failedRow(r)).length;
  const failed = ["cleared", "lead", "testing"].reduce((t, k) => t + rowsOf(k).filter(failedRow).length, 0);
  // `failed` rides only when there is one: with no recorded FAIL the shape is exactly the old three counts.
  return { cleared: n("cleared"), lead: n("lead"), testing: n("testing"), ...(failed > 0 ? { failed } : {}) };
}

/**
 * A read (or one side) against 300 random trades on the same coins, side and hours, in words. The cutoffs are the
 * backtest's own `baselineVerdict` (95 / 80 / 5, pinned by test); under 5 trades is "too few".
 */
export const RANDOM_CUTOFFS = Object.freeze({ beats: 95, leans: 80, worse: 5, minTrades: 5 });
export const RANDOM_WORDS = Object.freeze({
  BEATS: "Beats random", LEANS: "Leaning better", SAME: "No better than random", WORSE: "Worse than random", FEW: "Too few trades yet",
});
export function randomWord(pct, n) {
  const p = num(pct);
  const c = RANDOM_CUTOFFS;
  if (p == null || !(num(n) >= c.minTrades)) return { key: "FEW", text: RANDOM_WORDS.FEW };
  const key = p >= c.beats ? "BEATS" : p >= c.leans ? "LEANS" : p <= c.worse ? "WORSE" : "SAME";
  return { key, text: RANDOM_WORDS[key] };
}

/**
 * "Every read vs random trades" as cards: each read's two sides as word chips, from engineOverview's `overviewReads`
 * rows (new data only, main coins or the fresh ones). Best first: by the best side's share beaten (sides with 5+
 * trades), then trades; a read with no side at 5+ trades sits last. No ruler, no combined score.
 */
export function vsRandomCards(rows) {
  const SIDES = ["LONG", "SHORT"];
  const cards = (Array.isArray(rows) ? rows : []).map((r) => {
    const sides = Object.fromEntries(SIDES.map((s) => {
      const v = r?.sides?.[s] || null;
      const n = num(v?.n) ?? 0;
      return [s, { n, pct: num(v?.pct), meanR: num(v?.meanR), randomR: num(v?.randomR), word: randomWord(v?.pct, n) }];
    }));
    const counted = SIDES.map((s) => sides[s]).filter((x) => x.word.key !== "FEW");
    const best = counted.length ? Math.max(...counted.map((x) => x.pct)) : null;
    const trades = SIDES.reduce((t, s) => t + sides[s].n, 0);
    return { axis: r.axis, label: r.label || r.axis, sides, best, trades };
  });
  return cards.sort((a, b) => (b.best ?? -1) - (a.best ?? -1) || b.trades - a.trades);
}
