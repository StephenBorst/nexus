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

// ── The Bracket Ticket's one tap (borst 2026-12-11, proposal #4 PR 2) ──────────────────────────────────────────────────
// A Hero Table row's "Bracket" (or the coin panel's own button) opens the coin panel with the ticket already open. The
// coin is parked first, then the drawer opens on it: a panel already on that coin hears BRACKET_EVENT, a panel that
// mounts or switches coin takes the parked one. Only the coin is parked: the ticket reads everything else itself.
export const BRACKET_EVENT = "nexus:bracket";
const PENDING_TICKET = "__nxPendingTicket";
const PENDING_SIDE = "__nxPendingTicketSide";

/**
 * Open the coin panel with the Bracket Ticket open. `read` = the read whose row was tapped (pinned, as openMarket).
 * `side` = a side the TRADER already tapped (a bracket link's pick=1, callLink.mjs); never a board's lean.
 * @param {unknown} coin
 * @param {string | null} [read]
 * @param {any} [w]
 * @param {"LONG" | "SHORT" | null} [side]
 * @returns {string} the coin, or "" when refused
 */
export function openBracket(coin, read = null, w = typeof window !== "undefined" ? window : null, side = null) {
  const c = marketCoin(coin);
  if (!c || !w) return "";
  w[PENDING_TICKET] = c;
  w[PENDING_SIDE] = side === "LONG" || side === "SHORT" ? side : undefined;
  const out = openMarket(c, read, w);
  w.dispatchEvent(new w.CustomEvent(BRACKET_EVENT, { detail: { coin: c } }));
  return out;
}

/**
 * True (once) when a ticket was asked for on this coin; the parked request is cleared.
 * @param {unknown} coin
 * @param {any} [w]
 * @returns {boolean}
 */
export function takePendingTicket(coin, w = typeof window !== "undefined" ? window : null) {
  if (!w) return false;
  const c = marketCoin(coin);
  const hit = !!c && w[PENDING_TICKET] === c;
  if (hit) w[PENDING_TICKET] = undefined;
  return hit;
}

/**
 * The side the trader tapped before the ticket opened (taken once), or null. Read right after takePendingTicket.
 * @param {any} [w]
 * @returns {"LONG" | "SHORT" | null}
 */
export function takePendingTicketSide(w = typeof window !== "undefined" ? window : null) {
  if (!w) return null;
  const s = w[PENDING_SIDE];
  w[PENDING_SIDE] = undefined;
  return s === "LONG" || s === "SHORT" ? s : null;
}
