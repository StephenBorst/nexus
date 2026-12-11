// The price-connection pill (borst 2026-12-11). It is about Orderly's LIVE PRICE socket, not the wallet: the Connect
// button is its own thing and is never replaced or covered. It used to sit fixed in the top-right corner over the bell
// and Connect, said "Reconnecting…" forever when no price message came back (Brave Shields, a sleeping phone), and could
// not be tapped. Now: centred just under the header, plain words, a tap retries at once, and it hides itself after
// PRICE_PILL_MAX_MS (a later resume shows it again if prices are still paused). Pure constants, pinned by
// pricePill.test.mjs; App.tsx + hooks/useAppResumeReconnect.ts read them.

export const PRICE_PILL_TEXT = "Live prices paused · tap to retry";
export const PRICE_PILL_LABEL = "Live prices paused. Tap to reconnect the price feed now.";
export const PRICE_PILL_MAX_MS = 10_000;
/** Below the site header (≤ 64 px tall on a phone and on desktop), centred: never over the bell or Connect. */
export const PRICE_PILL_TOP = "calc(var(--nx-safe-top, 0px) + 72px)";
