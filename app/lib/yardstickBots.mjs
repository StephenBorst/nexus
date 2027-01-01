// ── The two yardstick bots: a coin flip and the family-agreement bot (open observatory step 3, 2026-12-22) ────────────
// Both trade on paper like every house run: the same exit (stop 1.2× the 4h ATR, target 1.5R, 168h), the same 11 coins,
// the same size, fees and funding (app/lib/housePaper.mjs). Neither is a registered read. FROZEN: a changed rule is a new
// bot with a new name and a record that starts at zero (yardstickBots.test.mjs pins the picks).
//
//   coin_flip         Each UTC hour has one pick, a coin and a side, drawn from a public hash of the hour's number. While
//                     the bot holds nothing it takes the current hour's pick. It knows nothing about the market, so it
//                     shows what the exit, the costs and the tape alone would have paid. Anyone can recompute every pick.
//                     It is ONE random path: a single run is noisy, and beating it is not proof of anything.
//   family_agreement  Goes with a coin and side when at least 2 independent families of engine bots hold it, and more
//                     families hold that side than the other. "Independent" is the board's own count
//                     (marketStory.mjs independentFamilies): bots in one family count once, and two bots that are a
//                     recorded overlap pair count once. It enters only within an hour of the agreement forming (the
//                     opening time of the trade that made it 2), so it never joins an old one, and takes each once.
//                     Who is counted: every registered read's own paper run (its own wallet in the code, else its house
//                     run). A read registered later joins when its run starts. The two yardstick bots, the wide-stop runs
//                     and people's own agents are never counted.
//
// Paper only, by construction: only the two house ids get a signal, exec refuses a house id anything but PAPER, and there
// is no live path for this mode. Pure: no fetch, no KV, no clock of its own.

import { YARDSTICK_IDS, YARDSTICK_MODE, HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { FAMILIES, NEVER_AGREES, familyOf } from "./engineFamilies.mjs";
import { independentFamilies } from "./familyCount.mjs";

const H = 3_600_000;
/** Written out, not imported: the pick is an index into this list, so its order can never move. */
export const COIN_FLIP_COINS = Object.freeze(["BTC", "ETH", "SOL", "BNB", "XRP", "LINK", "DOGE", "AVAX", "HYPE", "ARB", "WLD"]);
export const COIN_FLIP_SEED = "nexus/coin-flip/v1/";
export const AGREE_MIN_FAMILIES = 2;
/** An agreement older than this is never joined. */
export const AGREE_MAX_AGE_MS = H;

/** FNV-1a over the text, then murmur3's finisher so neighbouring hours don't look alike. Unsigned 32 bits. */
function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

/** The pick of the UTC hour `t` falls in. */
export function coinFlipAt(t) {
  const hour = Math.floor(t / H);
  return {
    coin: COIN_FLIP_COINS[hash32(`${COIN_FLIP_SEED}coin/${hour}`) % COIN_FLIP_COINS.length],
    side: hash32(`${COIN_FLIP_SEED}side/${hour}`) % 2 ? "SHORT" : "LONG",
    t: hour * H,
  };
}

/** When the open trades on one coin and side first made `AGREE_MIN_FAMILIES` independent families, or null. */
function formedAt(bots, pairs) {
  const byOpen = [...bots].sort((a, b) => a.openedAt - b.openedAt);
  for (let i = AGREE_MIN_FAMILIES; i <= byOpen.length; i++) {
    if (independentFamilies(byOpen.slice(0, i), pairs).length >= AGREE_MIN_FAMILIES) return byOpen[i - 1].openedAt;
  }
  return null;
}

/**
 * The agreement to join now, or null.
 * @param {Array<{ axis: string, family: string, coin: string, side: "LONG"|"SHORT", openedAt: number }>} open every engine bot's open trade
 * @param {ReadonlyArray<readonly string[]>} pairs OVERLAP_PAIRS
 */
export function agreementAt(open, pairs, now) {
  const on = (coin, side) => open.filter((o) => o.coin === coin && o.side === side);
  const found = [];
  for (const coin of COIN_FLIP_COINS) for (const side of ["LONG", "SHORT"]) {
    const bots = on(coin, side);
    const families = independentFamilies(bots, pairs).length;
    if (families < AGREE_MIN_FAMILIES) continue;
    const against = independentFamilies(on(coin, side === "LONG" ? "SHORT" : "LONG"), pairs).length;
    if (against >= families) continue;
    const t = formedAt(bots, pairs);
    if (t == null || t > now || now - t >= AGREE_MAX_AGE_MS) continue;
    found.push({ coin, side, families, against, t });
  }
  // most families, then fewest against, then the newest, then the coin's name: never a coin toss
  return found.sort((a, b) => b.families - a.families || a.against - b.against || b.t - a.t || (a.coin < b.coin ? -1 : 1))[0] || null;
}

/** The engine bots' open trades, from their positions by lowercase wallet (`positions`: wallet → current_position|null). */
export function engineOpenTrades(positions, reads) {
  const wallets = new Map(reads.map((r) => [r.axis, String(r.paperWallet || HOUSE_PAPER_IDS[r.axis] || "").toLowerCase()]));
  return FAMILIES.flatMap((f) => f.reads).filter((axis) => !NEVER_AGREES.includes(axis)).flatMap((axis) => {
    const p = positions[wallets.get(axis)];
    const openedAt = typeof p?.opened_at === "number" ? p.opened_at : Date.parse(p?.opened_at ?? "");
    if (!p?.paper || !(openedAt > 0) || (p.direction !== "LONG" && p.direction !== "SHORT")) return [];
    return [{ axis, family: familyOf(axis), coin: String(p.symbol).replace(/^PERP_/, "").replace(/_USDC$/, ""), side: p.direction, openedAt }];
  });
}

export const usesYardstick = (config) => config?.signalMode === YARDSTICK_MODE;

/**
 * The brain's signal for a yardstick bot at `now`: { symbol, direction, confidence, reason, sourceT }. Anyone else's config
 * in this mode gets nothing. `open` = engineOpenTrades().
 */
export function yardstickSignal({ address, config, open, pairs, now }) {
  const none = (reason) => ({ symbol: null, direction: "NONE", confidence: 0, reason, sourceT: null });
  if (config?.mode !== "PAPER" || !YARDSTICK_IDS[config?.bot] || YARDSTICK_IDS[config.bot] !== String(address || "").toLowerCase()) return none("this mode belongs to the two yardstick strategies — sat out");
  const go = (p, reason) => ({ symbol: `PERP_${p.coin}_USDC`, direction: p.side, confidence: 70, reason, sourceT: p.t });
  if (config.bot === "coin_flip") { const p = coinFlipAt(now); return go(p, "coin flip · this hour’s pick"); }
  const a = agreementAt(open, pairs, now);
  return a ? go(a, `family agreement · ${a.families} families on this side, ${a.against} on the other`) : none("no fresh agreement between families — sat out");
}
