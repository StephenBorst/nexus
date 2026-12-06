// Open the market drawer from anywhere: openMarket("ETH"). Plug and play (2026-11-14): a tool doesn't import the
// drawer, it fires one window event; app/components/MarketDrawer.tsx (mounted once in App) listens. The drawer loads
// after first paint, so a tap that lands before it mounts is parked on window and picked up on mount.
import { marketCoin } from "./marketRead.mjs";

export const MARKET_EVENT = "nexus:market";
const PENDING = "__nxPendingMarket";
const PENDING_READ = "__nxPendingRead";
// A read id as the scoreboard names it (btc_lead_lag, oi_div_reversal_4h): lowercase words, digits, underscores.
const readId = (a) => (typeof a === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(a) ? a : null);

const DOCK = "__nxMarketDock";

/**
 * The desktop dock (2026-11-20, MarketDock.tsx beside the market table on a wide Lab home) takes coin taps while it is
 * on screen, so one coin stays in view instead of an overlay covering the terminal. null = no dock (the drawer opens).
 */
export function setMarketDock(fn, w = typeof window !== "undefined" ? window : null) {
  if (w) w[DOCK] = typeof fn === "function" ? fn : undefined;
}

/**
 * Ask the drawer to open on a coin ("PERP_ETH_USDC" / "eth" / "ETH"). Returns the coin, or "" when refused.
 * `read` (borst 2026-12-06): the read whose Hero Table row was tapped; the Inspector pins that read first on the coin.
 * The second argument may still be the window (the older two-argument form tests use).
 */
/**
 * @param {unknown} coin
 * @param {string | null | object} [read] a read id, or (older form) the window
 * @param {any} [w]
 * @returns {string}
 */
export function openMarket(coin, read = null, w = typeof window !== "undefined" ? window : null) {
  if (read && typeof read === "object") { w = read; read = null; }
  const c = marketCoin(coin);
  if (!c || !w) return "";
  const r = readId(read);
  if (typeof w[DOCK] === "function") { w[DOCK](c, r); return c; }
  w[PENDING] = c;
  w[PENDING_READ] = r;
  w.dispatchEvent(new w.CustomEvent(MARKET_EVENT, { detail: { coin: c, read: r } }));
  return c;
}

/** The read a pending tap pinned (taken once, with the coin). null = none. */
export function takePendingRead(w = typeof window !== "undefined" ? window : null) {
  if (!w) return null;
  const r = readId(w[PENDING_READ]);
  w[PENDING_READ] = undefined;
  return r;
}

/** A read id from an event detail or a link (?read=), or null. */
export const pinnedRead = (a) => readId(a);

/** The drawer takes (and clears) a tap that landed before it mounted. */
export function takePendingMarket(w = typeof window !== "undefined" ? window : null) {
  if (!w) return "";
  const c = marketCoin(w[PENDING]);
  w[PENDING] = undefined;
  return c;
}

/** The drawer's handler marks the pending tap consumed so a later mount doesn't reopen it. */
export function clearPendingMarket(w = typeof window !== "undefined" ? window : null) {
  if (w) { w[PENDING] = undefined; w[PENDING_READ] = undefined; }
}
