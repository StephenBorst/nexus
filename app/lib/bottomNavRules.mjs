// Phone bottom nav rules (pure; tests: bottomNavRules.test.mjs, bottomNavContract.test.mjs).
// Where it draws = wherever Orderly draws its phone header, up to 1023.98px (its useScreen(); not our 768 useIsMobile() cut). So
// phones AND tablets get the dock, and it can never sit under the desktop header. 1024+ mounts nothing.
// Order is fixed by the spec: Markets · Proof · Trade (centre) · Lab · Menu. Menu opens the existing left drawer.

import { SPOT_HREF } from "./tradeDesk.mjs";

/** Orderly's own useScreen() query, word for word (pinned to the installed SDK by bottomNavContract.test.mjs). index.css repeats it. */
export const NAV_DOCK_QUERY = "(max-width: 1023.98px)";
export const DEFAULT_PERP_SYMBOL = "PERP_ETH_USDC"; // pinned to utils/storage.ts DEFAULT_SYMBOL by the contract test

export const NAV_ITEMS = Object.freeze([
  Object.freeze({ id: "markets", label: "Markets", href: "/markets" }),
  Object.freeze({ id: "proof", label: "Proof", href: "/proof" }),
  Object.freeze({ id: "trade", label: "Trade", href: null }), // Perps or Spot, see tradeHref
  Object.freeze({ id: "lab", label: "Lab", href: "/lab" }),
  Object.freeze({ id: "menu", label: "Menu", href: null }), // opens the drawer, never navigates
]);

const SYMBOL_RE = /^PERP_[A-Z0-9]{1,12}_USDC$/;

/** The Trade tab's target. Spot = its landing; Perps = the stored symbol when it looks like one, else the default (never an empty /perp/). */
export function tradeHref(stored, desk = "perps") {
  if (desk === "spot") return SPOT_HREF;
  return `/perp/${typeof stored === "string" && SYMBOL_RE.test(stored) ? stored : DEFAULT_PERP_SYMBOL}`;
}

const norm = (p) => String(p || "/").toLowerCase().replace(/\/+$/, "") || "/";
const under = (p, base) => p === base || p.startsWith(base + "/");

/** The honest active tab for a path, or null: /portfolio, /feed and the rest light nothing. Trade holds Perps and Spot. Menu is never lit by a route. */
export function activeTabFor(pathname) {
  const p = norm(pathname);
  if (under(p, "/perp") || under(p, SPOT_HREF)) return "trade";
  if (under(p, "/markets")) return "markets";
  if (under(p, "/proof")) return "proof";
  if (under(p, "/lab")) return "lab";
  return null;
}

/** On-screen keyboard: the visual viewport is much shorter than the layout viewport. */
export const KEYBOARD_PX = 120;
export function keyboardOpen({ layoutHeight, viewportHeight } = {}) {
  const l = Number(layoutHeight), v = Number(viewportHeight);
  if (!Number.isFinite(l) || !Number.isFinite(v) || l <= 0 || v <= 0) return false;
  return l - v > KEYBOARD_PX;
}

/** The tallest visual viewport seen at this width: what "no keyboard" looks like. A new width (rotation, fold) starts over. */
export function nextBaseline(base, { width, height }) {
  return base && base.width === width ? { width, height: Math.max(base.height, height) } : { width, height };
}

/**
 * Is the keyboard up? From the viewport's size, never from focus alone: Android closes its keyboard without a blur.
 * Either the visual viewport is well short of the layout one (keyboard drawn over the page), or a focused field's viewport is
 * well short of its own baseline (webviews that resize the whole page, so the two stay equal).
 */
export function keyboardUp({ layoutHeight, viewportHeight, baselineHeight, typing = false } = {}) {
  return keyboardOpen({ layoutHeight, viewportHeight }) || (typing && keyboardOpen({ layoutHeight: baselineHeight, viewportHeight }));
}

/**
 * Hide decision. No route hides the bar by pathname: Trade lives on /perp/:symbol, so hiding there would remove the Trade tab
 * from its own page. Only state does: keyboard, a Radix dialog / bottom sheet (role=dialog open, body scroll lock), one of our own
 * overlays (html.nx-overlay-open, overlayLock.mjs), or real fullscreen.
 */
export function hideBottomNav({ keyboard = false, dialog = false, scrollLock = false, overlay = false, fullscreen = false } = {}) {
  return !!(keyboard || dialog || scrollLock || overlay || fullscreen);
}
