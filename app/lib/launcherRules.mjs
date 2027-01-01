// Where the ◆ copilot launcher lives (pure; tests: launcherRules.test.mjs).
//
// Desktop and tablets: the floating orb (on a tablet it sits above the dock).
// Desktop Pro Trade (borst 2027-01-01): "foot" = docked in Orderly's footer bar. Its order column runs to the bottom of the screen,
// so the corner orb sat on the form's Fees row.
// Phone (borst 2026-12-06 phone sweep, revised 2026-12-07): never a floating circle.
//   - Trade (/perp, /perp/:symbol; tablets too, they get the same stacked page) and an open Spot token (/token/:query) hold an order book, so the
//     launcher is hidden outright and can never touch a quantity column.
//   - The Lab (/lab): hidden on every screen size; its header has an "Ask ◆" button instead.
//   - The Feed list (/feed), /markets, /vaults, /proof, and /portfolio (tablets too): hidden, so the button never sits on cards, prices, vault returns, Net P&L, or the monthly P&L calendar.
//   - Everywhere else (a call page, Spot landing, ...) it is a compact floating button inset from
//     the edge. (Was a slim static pull-tab on the right edge; at 540px it read as a sliver, mostly
//     off-screen and untappable, so the phone home is a real button, not a tab.)

/**
 * `phonePage` = Orderly draws its phone Trade page (useScreen, up to 1023.98px): a tablet has the same stacked order form.
 * `pro` = this device's Trade page is Pro (tradeMode.mjs).
 * @param {{ pathname?: string, isMobile: boolean, phonePage?: boolean, pro?: boolean }} args
 * @returns {"orb" | "tab" | "hidden" | "foot"}
 */
export function launcherPlacement({ pathname, isMobile, phonePage = isMobile, pro = false }) {
  const p = String(pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  // The Lab (2026-12-15): no floating launcher; the Lab header carries "Ask ◆" beside ⌘K. The copilot stays mounted
  // there (its panel and the `nexus:assistant-ask` listener are what every "Ask Nexus about this" button reaches).
  if (p === "/lab" || p.startsWith("/lab/")) return "hidden";
  // /proof/studies (phone QA 2026-12-15): a dense reading page; the phone button sat on its body text while scrolling. Phone only
  // (desktop's orb is out in the corner). Scroll-fade (2026-12-21): phones only, not a placement. NexusAssistant fades the
  // "tab" out while the page scrolls down and back on any upward scroll (app/lib/scrollHide.mjs); desktop never fades.
  // Spot (2026-12-15): no floating launcher on /token or an open token, any size; the landing carries a plain "Ask ◆" by its search box,
  // the token page its own "Ask Nexus about X". The copilot stays mounted for both.
  if (p === "/token" || p.startsWith("/token/")) return "hidden";
  if (isMobile && (p === "/proof/studies" || p.startsWith("/proof/studies/"))) return "hidden";
  // Trade: at 820px the orb covered "Reduce only" (2026-12-22). The coin panel's "Ask Nexus about X" is the way in there.
  if ((isMobile || phonePage) && (p === "/perp" || p.startsWith("/perp/"))) return "hidden";
  // The Feed's own list (2026-12-25): the button sat on the right edge of the call cards. Its controls carry a ◆ there instead; the
  // pages under /feed (a call, a trader, a handle) keep the button.
  // /markets the same day: it sat on the price column.
  // /vaults the same day: it sat on the "All-time return" metric.
  // /proof (2026-12-26): it sat on the bottom-right Net P&L figure on strategy cards.
  // /portfolio (2026-12-26): it covered the monthly P&L calendar on phones/tablets.
  if ((isMobile || phonePage) && (p === "/feed" || p === "/markets" || p === "/vaults" || p === "/proof" || p === "/portfolio")) return "hidden";
  if (!isMobile) return pro && (p === "/perp" || p.startsWith("/perp/")) ? "foot" : "orb";
  if (p.startsWith("/token/")) return "hidden";
  return "tab";
}
