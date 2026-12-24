// Open interest by venue: the coin panel's Orderly / Hyperliquid / OKX rows (borst 2026-12-24). Served by lab-api
// routes-venueoi.mjs, which reads the three hourly recordings; drawn by app/components/VenueOpenInterest.tsx. Tested.
//   - Each venue's number is its own, side by side: never added up, never one standing in for another.
//   - The 24h change is in COINS, so a price move alone never reads as new bets.
//   - A change needs a reading from the hour exactly 24 hours before the latest one. Without it the cell is "—".
//   - A missed hour is said as the reading's age. Past CHANGE_MAX_AGE_MS the change is "—" too: it is no longer the last day's.
import { RECORDED_COINS, HOLDOUT_COINS } from "./recordedUniverse.mjs";
import { usdShort } from "./marketTable.mjs";

const H = 3600_000, MIN = 60_000;
/** The coins all three venues are recorded on (pinned equal to the recorders' list by routes-venueoi.test.mjs). */
export const VENUE_OI_COINS = Object.freeze([...RECORDED_COINS, "ARB", "WLD", ...HOLDOUT_COINS]);
export const VENUES = Object.freeze([["orderly", "Orderly"], ["hyperliquid", "Hyperliquid"], ["okx", "OKX"]]);
/** On time, a reading is at most ~72 minutes old when the next one lands (OKX: bar close + 11 min + the run). */
export const AGE_SHOWN_MS = 80 * MIN;
export const CHANGE_MAX_AGE_MS = 3 * H;
export const VENUE_OI_NOTE = "Hourly readings. 24h change counts coins, so a price move alone doesn’t show.";
export const NO_CHANGE_NOTE = "— means no full day to compare.";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pos = (v) => (num(v) > 0 ? v : null);
const hourOf = (t) => Math.floor(t / H);

/**
 * One venue's rows ({ at, coins, usd }, any order) → its latest reading, or null when it has none. A row without a
 * positive number is unread, not zero. changePct is null unless the hour exactly 24 before the latest was recorded.
 */
export function venueReading(rows) {
  const good = (Array.isArray(rows) ? rows : []).filter((r) => pos(r?.at) && pos(r?.coins) && pos(r?.usd)).sort((a, b) => a.at - b.at);
  const last = good.at(-1);
  if (!last) return null;
  const base = good.find((r) => hourOf(r.at) === hourOf(last.at) - 24);
  return { at: last.at, coins: last.coins, usd: Math.round(last.usd), changePct: base ? Math.round((last.coins / base.coins - 1) * 10_000) / 100 : null };
}

const ageText = (ms) => (ms < 2 * H ? `${Math.floor(ms / MIN)}m old` : ms < 48 * H ? `${Math.floor(ms / H)}h old` : `${Math.floor(ms / (24 * H))}d old`);
const changeText = (p) => { const r = Math.abs(p).toFixed(1); return r === "0.0" ? "0.0%" : `${p > 0 ? "+" : "−"}${r}%`; };

/** The served body → finished strings (null = the whole read failed: every venue is unread). The age is worked out here, so a saved or unrefreshed reply still says how old it is. */
export function venueOiView(body, now = Date.now()) {
  const rows = VENUES.map(([id, name]) => {
    const r = body?.venues?.[id] ?? null, unread = !r && (body == null || !!body.unread?.includes(id));
    if (!r || !pos(r.usd) || !pos(r.at)) return { id, name, value: unread ? "unread" : "—", change: "—", age: unread ? null : "no reading yet" };
    const old = Math.max(0, now - r.at), pct = num(r.changePct);
    return { id, name, value: usdShort(r.usd), change: pct == null || old > CHANGE_MAX_AGE_MS ? "—" : changeText(pct), age: old > AGE_SHOWN_MS ? ageText(old) : null };
  });
  return { rows, note: VENUE_OI_NOTE + (rows.some((r) => r.change === "—") ? ` ${NO_CHANGE_NOTE}` : "") };
}
