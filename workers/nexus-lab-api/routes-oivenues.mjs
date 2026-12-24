// GET /intel/oi-venues/:coin — one coin's open interest on Orderly, Hyperliquid and OKX, side by side (rules
// app/lib/oiVenues.mjs). Read when a coin panel opens. DISPLAY ONLY: it reads three recorded series and writes none of
// them; no strategy, grader or bot reads this. A venue that can't be read is named unread and the build isn't stored.
import { swrServe } from "./swrCache.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { okxOiKey } from "./okxOi.mjs";
import { readHlPositioning } from "./globalPositioning.mjs";
import { json } from "./shared.mjs";
import { venueReading, OI_VENUE_COINS } from "../../app/lib/oiVenues.mjs";
import { okxOiKnownAt } from "../../app/lib/okxOiTime.mjs";

export const OI_VENUES_FRESH_MS = 3 * 60_000;
export const oiVenuesKey = (coin) => `intel:oivenues:v1:${coin}`;

/** Each venue's rows as { at, coins, usd }. `at` = when the number was known: OKX's bar `t` is its open, known an hour on. */
const SERIES = {
  orderly: async (kv, coin) => (await readSeriesStrict(kv, `oi:hist:PERP_${coin}_USDC`)).map((r) => ({ at: r.t, coins: r.oi, usd: r.oi * r.price })),
  // Without a `from`, a venue silent for days would read as "no reading" instead of an old one.
  hyperliquid: async (kv, coin) => (await readHlPositioning(kv, coin)).map((r) => ({ at: r.t, coins: r.oi, usd: r.oi * r.mark })),
  okx: async (kv, coin) => (await readSeriesStrict(kv, okxOiKey(coin))).map((r) => ({ at: okxOiKnownAt(r), coins: r.coin, usd: r.usd })),
};

export async function composeOiVenues(env, coin, now) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  const venues = Object.fromEntries(await Promise.all(Object.entries(SERIES).map(async ([id, read]) => {
    try { return [id, venueReading(await read(kv, coin), now)]; }
    catch (e) { console.error(`[oi-venues] ${id} ${coin} unread:`, String(e?.message || e)); return [id, venueReading(null, now)]; }
  })));
  return { ok: true, builtAt: now, coin, venues };
}

export async function handleOiVenues(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "oi-venues" && parts[2] && parts.length === 3 && request.method === "GET")) return null;
  const now = deps.now ?? Date.now(), coin = String(parts[2]).toUpperCase();
  if (!OI_VENUE_COINS.includes(coin)) return json({ ok: false, error: "coin not recorded", coins: OI_VENUE_COINS }, request, 404);
  const { body } = await swrServe({ kv: env.LAB_STORE, key: oiVenuesKey(coin), now, freshMs: OI_VENUES_FRESH_MS, waitUntil: deps.waitUntil || null,
    keep: (o) => !Object.values(o.venues).some((v) => v.unread), compose: () => composeOiVenues(env, coin, now) });
  return json(body, request);
}
