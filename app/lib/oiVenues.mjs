// ── Open interest by venue, in the coin panel (borst 2026-12-24) ─────────────────────────────────────────────────────
// GET /intel/oi-venues/:coin (workers/nexus-lab-api/routes-oivenues.mjs) serves each venue's last reading and its 24h
// change; the panel finishes the words here, against the clock on screen, so an old reading always shows its real age.
//
//   • The dollars are the venue's open interest at its own price. The 24h change is counted in COINS: dollars rise with the
//     price, so a price move alone would read as new positions.
//   • 24h needs a reading a day back (the hour before or after counts when that hour was missed). Without one it is "—":
//     never 0%, never NaN. Hyperliquid serves no past open interest, so its first day has none.
//   • A last reading over OI_STALE_MS old says its age, and its change is "—": it isn't the last 24 hours any more.
// Venues sit side by side and are never added up or averaged: they are different books. Display only: no strategy reads it.
// Pure; tested: oiVenues.test.mjs.
import { usdShort } from "./marketTable.mjs";

const H = 3_600_000;
export const OI_STALE_MS = 2 * H;
export const OI_DAY_TICKS = 24;
/** The coins every venue is recorded for (pinned to the recorder’s own list). Any other coin has no row. */
export const OI_VENUE_COINS = Object.freeze(["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "WLD", "ZEC", "NEAR", "SUI", "PUMP", "ENA", "ONDO", "INJ", "ZRO"]);
export const OI_VENUES = Object.freeze([["orderly", "Orderly"], ["hyperliquid", "Hyperliquid"], ["okx", "OKX"]].map((v) => Object.freeze(v)));

const pos = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/**
 * One venue's hourly rows → its last reading. The first row in an hour is that hour's; a zero or blank is no reading.
 * @param {Array<{ at: number, coins: number, usd: number }>|null} rows any order; null = the series couldn't be read
 * @returns {{ unread: true } | { at: number|null, usd: number|null, changePct: number|null, ticks: number }}
 */
export function venueReading(rows, now) {
  if (!Array.isArray(rows)) return { unread: true };
  const byHour = new Map();
  for (const r of [...rows].sort((a, b) => a?.at - b?.at)) {
    if (!pos(r?.at) || r.at > now || !pos(r.coins) || !pos(r.usd)) continue;
    const h = Math.floor(r.at / H);
    if (!byHour.has(h)) byHour.set(h, r);
  }
  if (!byHour.size) return { at: null, usd: null, changePct: null, ticks: 0 };
  const top = Math.max(...byHour.keys()), last = byHour.get(top);
  const base = byHour.get(top - 24) || byHour.get(top - 25) || byHour.get(top - 23);
  return { at: last.at, usd: last.usd, changePct: base ? (last.coins / base.coins - 1) * 100 : null, ticks: [...byHour.keys()].filter((h) => h > top - 24).length };
}

/** "+1.2%" / "−0.4%" / "0.0%": a real minus, and no sign on a change that rounds to nothing. */
const pctText = (p) => { const t = Math.abs(p).toFixed(1); return `${t === "0.0" ? "" : p > 0 ? "+" : "−"}${t}%`; };
const ageText = (ms) => { const h = Math.floor(ms / H); return h < 48 ? `${h}h old` : `${Math.floor(h / 24)}d old`; };

/**
 * The reply → three finished cells and one line under them. `data`: undefined = reading, null = the request failed.
 * @returns {{ cells: Array<{ id: string, name: string, usd: string, change: string, age: string|null }>, note: string }}
 */
export function oiVenueView(data, now) {
  const cells = [], building = [], unread = [];
  for (const [id, name] of OI_VENUES) {
    const v = data?.venues?.[id];
    const at = pos(v?.at), usd = pos(v?.usd), stale = at != null && now - at > OI_STALE_MS;
    const change = !stale && at != null && typeof v.changePct === "number" && Number.isFinite(v.changePct) ? pctText(v.changePct) : "—";
    if (data !== undefined && (!v || v.unread)) unread.push(name);
    else if (at != null && !stale && change === "—" && v.ticks < OI_DAY_TICKS) building.push(`${name} ${v.ticks} of ${OI_DAY_TICKS}`);
    cells.push({ id, name, usd: usd == null ? "—" : usdShort(usd), change, age: stale ? ageText(now - at) : null });
  }
  const note = data === undefined ? "Reading…"
    : unread.length === OI_VENUES.length ? "Unread right now. It retries while this panel is open."
      : unread.length ? `Unread right now: ${unread.join(", ")}.`
        : building.length ? `24h needs a day of hourly readings: ${building.join(", ")}.`
          : "24h change is in coins, so price moves don’t count.";
  return { cells, note };
}
