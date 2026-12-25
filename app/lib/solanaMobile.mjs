// Solana wallets on a phone (borst 2026-12-25; replaced the 2026-12-18 gate that hid Phantom + Mobile Wallet Adapter and floated a notice).
//   - inside Phantom's own browser the wallet is on the page: the normal tile, the normal connect;
//   - in any other phone browser Phantom can't be on the page: its tile reads "Open in Phantom" and opens THIS page in Phantom's
//     browser, straight from the tap (a phone only hands a link to an app on a tap);
//   - Mobile Wallet Adapter (Android) is offered on PR previews only, until it has connected and enabled trading on a real phone.
// Orderly's connect list reads the two globals below through our yarn patch of @orderly.network/wallet-connector-privy.
import { isPhone } from "./walletBoot.mjs";

export const PHANTOM = "Phantom";
export const MWA = "Mobile Wallet Adapter";
export const PHANTOM_LABEL = "Open in Phantom";
export const HIDDEN_SOLANA_WALLETS_GLOBAL = "__NX_HIDDEN_SOLANA_WALLETS";
export const SOLANA_TILE_GLOBAL = "__NX_SOLANA_TILE";

/** A PR preview (pr-12.…) or one deployment's own address (681f328d.…). Never the live app, on either of its domains. */
export const isPreviewHost = (host) => /^(pr-\d+|[0-9a-f]{8})\.nexus-trading-lab\.pages\.dev$/.test(String(host ?? ""));

/** Hidden by name too, not only left out of our list: the Solana library adds its own Mobile Wallet Adapter on Android when ours is missing. */
export const hiddenSolanaWallets = (host) => (isPreviewHost(host) ? [] : [MWA]);

/** Phantom's link that opens a page in Phantom's browser: the page on screen, market and all. A login code in the address stays here. */
export function phantomBrowseUrl(href) {
  const page = new URL(href);
  for (const k of [...page.searchParams.keys()]) if (k.startsWith("privy_oauth_")) page.searchParams.delete(k);
  return `https://phantom.app/ul/browse/${encodeURIComponent(page.href)}?ref=${encodeURIComponent(page.origin)}`;
}

const phantomHere = (win) => { try { return !!(win.phantom?.solana?.isPhantom || win.solana?.isPhantom); } catch { return false; } };

/** What a tile in the connect list says and does instead of connecting; null = Orderly's own. Read at the tap, so the address is the current one. */
export function solanaTile(name, win) {
  if (name !== PHANTOM || !win || !isPhone(win.navigator) || phantomHere(win)) return null;
  return { label: PHANTOM_LABEL, open: () => { win.location.href = phantomBrowseUrl(win.location.href); } };
}

/**
 * Orderly's connect dialog, while open, turns taps off for the rest of the page (pointer-events: none on the body) and closes on a press
 * outside it. A box drawn beside the dialog has to say it takes taps, and that a press on it is not one outside.
 */
export function takesTaps(el) {
  el.style.pointerEvents = "auto";
  for (const k of ["pointerdown", "focusin"]) el.addEventListener(k, (e) => e.stopPropagation());
}

/** The Mobile Wallet Adapter library adds its own boxes ("Allow connections", "Ready to connect!") straight to the body: a bare div
 *  holding its font links, its buttons sealed inside. Without this they are drawn and dead. */
const isMwaBox = (el) => el?.tagName === "DIV" && !el.id && !el.className && !!el.querySelector?.(':scope > link[href*="fonts.g"]');
export function watchMwaBoxes(win) {
  new win.MutationObserver((list) => { for (const m of list) for (const el of m.addedNodes) if (isMwaBox(el)) takesTaps(el); }).observe(win.document.body, { childList: true });
}
