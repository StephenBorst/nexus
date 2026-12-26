// ── Vs random, with signals that fired together kept together (borst 2026-12-26; tested separateBets.test.mjs) ───────
// The scoreboard's older check (axisbt.mjs randomEntryBaselineR) gives every signal its own random hour. A strategy that
// fires on eleven coins in one hour is then scored as eleven bets, though the coins mostly ride one market move, and luck
// reads as skill. Here the strategy's whole set of signals moves in time as ONE piece: the same coins, sides and spacing,
// every shift of whole hours inside the days it traded (what runs off the end comes back in at the start). The number is
// the share of those shifts its real average result beat. No randomness: the same record always gives the same number.
//
// A SEPARATE BET = one UTC day it signalled on, however many coins. Plain and on the low side, never padded.
// Under MIN_SEPARATE_BETS no percentage is worked out at all, so no screen can print one. 30 = what the signed studies
// (stress hours, trend, calendar) ask of each group. Display only: it switches nothing on or off.

export const MIN_SEPARATE_BETS = 30;
/** Shifts under a day either way still overlap the real trades, so they are left out. */
export const MIN_SHIFT_H = 24;
/** A shift counts only if at least this share of the signals still has a price to be scored on. */
export const MIN_FOUND = 0.8;

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * @param {{ h: number, mkt: string, side: string, r: number }[]} events scored signals: `h` = the hour (ms ÷ 3,600,000)
 * @param {Map<string, Record<string, { hs: number[], rs: number[] }>>} pools axisbt buildRandomPools: the result of an entry at every hour
 * @returns {{ days: number, pct: number | null }} pct null = too few separate bets, or not enough prices to say
 */
export function separateBets(events, pools) {
  const ev = (events || []).filter((e) => Number.isFinite(e?.h) && num(e?.r) != null && pools?.get(e.mkt)?.[e.side]?.hs?.length);
  const days = new Set(ev.map((e) => Math.floor(e.h / 24))).size;
  if (days < MIN_SEPARATE_BETS) return { days, pct: null };
  let lo = Infinity, hi = -Infinity, sum = 0;
  for (const e of ev) { if (e.h < lo) lo = e.h; if (e.h > hi) hi = e.h; sum += e.r; }
  const span = hi - lo + 1, real = sum / ev.length;
  // One dense row of results per coin and side over the window; an hour with no price stays NaN, never a 0.
  const rows = new Map();
  const rowOf = (e) => {
    const k = `${e.mkt}|${e.side}`;
    if (!rows.has(k)) {
      const row = new Float64Array(span).fill(NaN), { hs, rs } = pools.get(e.mkt)[e.side];
      for (let i = 0; i < hs.length; i++) if (hs[i] >= lo && hs[i] <= hi) row[hs[i] - lo] = rs[i];
      rows.set(k, row);
    }
    return rows.get(k);
  };
  const at = ev.map((e) => ({ i: e.h - lo, row: rowOf(e) }));
  let beaten = 0, shifts = 0;
  for (let s = MIN_SHIFT_H; s <= span - MIN_SHIFT_H; s++) {
    let t = 0, n = 0;
    for (const { i, row } of at) { const r = row[(i + s) % span]; if (r === r) { t += r; n++; } }
    if (n < ev.length * MIN_FOUND) continue;
    shifts++;
    const d = real - t / n;
    if (Math.abs(d) < 1e-9) beaten += 0.5; else if (d > 0) beaten++;
  }
  return { days, pct: shifts ? Math.round((beaten / shifts) * 1000) / 10 : null };
}

/** The same count for the whole record and for its longs and shorts on their own (each side against tries on that side). */
export function separateBetsBySide(events, pools) {
  const ev = events || [], side = (s) => separateBets(ev.filter((e) => e?.side === s), pools);
  return { ...separateBets(ev, pools), bySide: { LONG: side("LONG"), SHORT: side("SHORT") } };
}

const bets = (n) => `${n} separate ${n === 1 ? "bet" : "bets"}`;

/**
 * What a screen says, from a strategy's served `numbers` (readPipeline.mjs readStats). Unread, or a board from before this
 * number = dashes and no sentence, never the old score.
 * @param {{ bets?: { days?: number, pct?: number | null } | null } | null | undefined} numbers
 * @returns {{ pct: number | null, value: string, under: string | null, short: string, line: string | null, record: string | null }}
 */
export function vsRandom(numbers) {
  const days = num(numbers?.bets?.days), raw = num(numbers?.bets?.pct);
  if (days == null) return { pct: null, value: "—", under: null, short: "Vs random —", line: null, record: null };
  if (days < MIN_SEPARATE_BETS) {
    return days === 0
      ? { pct: null, value: "—", under: "no signals yet", short: "Vs random: no signals yet", line: null, record: null }
      : { pct: null, value: "Too few", under: bets(days), short: `Vs random: too few to say, ${bets(days)} so far`,
        line: `Too early to compare with random: its signals came on ${days} separate ${days === 1 ? "day" : "days"}, and we ask for ${MIN_SEPARATE_BETS}. A day counts as one bet, however many coins it signalled.`,
        record: `${bets(days)}, too few to compare with random` };
  }
  if (raw == null) return { pct: null, value: "—", under: bets(days), short: `Vs random — · ${bets(days)}`, line: null, record: null };
  const p = `${Math.round(raw)}%`;
  return { pct: raw, value: p, under: bets(days), short: `Vs random ${p} · ${bets(days)}`,
    line: `It beat ${p} of random tries, counted as ${bets(days)}. Each try moves all its signals to another time together. A day counts as one bet, however many coins it signalled.`,
    record: `beat ${p} of random tries over ${bets(days)}` };
}
