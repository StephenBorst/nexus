// GET /intel/open-interest/:coin — the same coin's open interest on Orderly, Hyperliquid and OKX, each with its own 24h
// change (borst 2026-12-24; rules app/lib/venueOi.mjs). Read-only: it reads the three hourly recordings and writes
// nothing. No strategy, bot or grader uses it. A series that can't be read is null and named in `unread`, never zero.
import { readSeriesStrict } from "./strictRead.mjs";
import { readHlPositioning } from "./globalPositioning.mjs";
import { okxOiKey } from "./okxOi.mjs";
import { venueReading, VENUES, VENUE_OI_COINS } from "../../app/lib/venueOi.mjs";
import { json } from "./shared.mjs";

const H = 3600_000;
const LOOKBACK_MS = 7 * 24 * H; // a venue quiet for longer than this has no reading

export async function handleVenueOi(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "intel" && parts[1] === "open-interest" && parts.length === 3 && request.method === "GET")) return null;
  const coin = String(parts[2]).toUpperCase();
  if (!VENUE_OI_COINS.includes(coin)) return json({ error: "coin not recorded", coins: VENUE_OI_COINS }, request, 404);
  const kv = env.NEXUS_AGENT || env.LAB_STORE, from = now - LOOKBACK_MS;
  const reads = {
    // Orderly: { t, price, oi } — oi in coins, 0 = the recorder couldn't read it.
    orderly: () => readSeriesStrict(kv, `oi:hist:PERP_${coin}_USDC`).then((rows) => rows.map((r) => ({ at: r.t, coins: r.oi, usd: r.oi * r.price }))),
    hyperliquid: () => readHlPositioning(kv, coin, { from }).then((rows) => rows.map((r) => ({ at: r.t, coins: r.oi, usd: r.oi * r.mark }))),
    // OKX: t = the bar's open; its number is the bar's end, an hour later.
    okx: () => readSeriesStrict(kv, okxOiKey(coin)).then((rows) => rows.map((r) => ({ at: r.t + H, coins: r.coin, usd: r.usd }))),
  };
  const unread = [], venues = {};
  await Promise.all(VENUES.map(async ([id]) => {
    try { venues[id] = venueReading((await reads[id]()).filter((r) => r.at >= from && r.at <= now)); }
    catch (e) { venues[id] = null; unread.push(id); console.error(`[venue-oi] ${id} ${coin}:`, String(e?.message || e)); }
  }));
  const res = json({ coin, venues, unread, builtAt: now }, request, unread.length === VENUES.length ? 503 : 200);
  if (!unread.length) res.headers.set("Cache-Control", "public, max-age=60");
  return res;
}
