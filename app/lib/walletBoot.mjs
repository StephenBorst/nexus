// Phone first load, Phase 2 (borst 2026-12-16): does this visit load the wallet stack (Privy, wagmi,
// WalletConnect / AppKit, web3-onboard, the Solana adapters, ~0.9 MB gzip) at boot, or only when the
// visitor taps Connect?
//
// At boot, exactly as before, when ANY of these holds:
//   - the kill switch: VITE_LAZY_WALLET in public/config.js is anything but "true";
//   - storage can't be read (private modes): we can't tell, so we don't guess;
//   - a returning session: one of RETURNING_KEYS holds a value, `orderly:connectorKey` names a connector,
//     `wagmi.store` holds a connection, or a Privy cookie is set. This matters for more than auto-reconnect:
//     Orderly's app provider calls account.disconnect() (which REMOVES the stored address) when the wallet
//     reads null while an address is stored, so a returning trader must never boot on the stand-in;
//   - a Privy OAuth redirect coming back (privy_oauth_* in the URL, or Orderly's oauth intent key): the
//     login completes only inside Privy's provider;
//   - a phone in-app wallet browser (an injected provider below + a phone): they come to connect.
// Otherwise (cold phone browsers, first visits in the Android TWA / dApp Store app, desktop) the stand-in
// renders and the first wallet action loads the stack.
//
// Pure: callers pass storage / cookie / search / window, so tests run it on fixtures.

// Keys whose presence (with a non-empty value) marks a returning session. Each one is set by the installed
// SDKs (pinned against node_modules by walletBoot.test.mjs).
export const RETURNING_KEYS = [
  "orderly_mainnet_address",            // Orderly keystore: the account's address (keys under orderly_<net>_<addr>)
  "orderly_testnet_address",
  "orderly:wallet-info",                // Orderly app provider: last wallet label, drives its auto-reconnect
  "orderly_link_device",                // trading via the QR link-device flow
  "orderly:privy-oauth-connect-intent", // a Privy OAuth login in flight
  "privy:token",                        // Privy session
  "privy:refresh_token",
  "privy:connections",
  "wagmi.recentConnectorId",            // wagmi (EVM) reconnect
  "walletName",                         // Solana wallet-adapter autoConnect
  "SolanaMobileWalletAdapterDefaultAuthorizationCache", // Mobile Wallet Adapter (Seeker / dApp Store)
];

// Orderly's last connector ("EVM" | "SOL" | "privy" | "Abstract"), JSON-encoded; "" after a disconnect.
export const CONNECTOR_KEY = "orderly:connectorKey";
// wagmi's persisted state: a returning EVM session has a current connection.
export const WAGMI_STORE = "wagmi.store";
export const PRIVY_COOKIES = ["privy-token", "privy-session", "privy-refresh-token"];
export const OAUTH_PARAM_PREFIX = "privy_oauth_";
export const INJECTED_GLOBALS = ["ethereum", "solana", "phantom", "solflare", "backpack"];
export const LAZY_WALLET_FLAG = "VITE_LAZY_WALLET";

// The stand-in fills Orderly's WalletConnectorContext with exactly these fields (pinned to the installed
// @orderly.network/hooks type and to the Privy connector's own value by the test).
export const STUB_CONTEXT_KEYS = ["connect", "disconnect", "connecting", "wallet", "setChain", "connectedChain", "namespace", "chains", "settingChain"];

const EMPTY = new Set(["", "null", "undefined", '""', "{}", "[]"]);
const filled = (v) => typeof v === "string" && !EMPTY.has(v.trim());

function connectorNamed(raw) {
  if (!filled(raw)) return false;
  try { const v = JSON.parse(raw); return typeof v === "string" ? v.length > 0 : !!v; } catch { return true; }
}

function wagmiConnected(raw) {
  if (!filled(raw)) return false;
  try {
    const s = JSON.parse(raw)?.state;
    if (!s) return false;
    const list = s.connections?.value;
    return !!s.current || (Array.isArray(list) && list.length > 0);
  } catch { return true; } // unreadable: assume a session, load at boot
}

export function hasPrivyCookie(cookie) {
  if (typeof cookie !== "string" || !cookie) return false;
  return cookie.split(";").some((part) => {
    const name = part.split("=")[0].trim();
    return PRIVY_COOKIES.includes(name);
  });
}

export function hasOAuthReturn(search) {
  if (typeof search !== "string" || !search) return false;
  try {
    for (const k of new URLSearchParams(search).keys()) if (k.startsWith(OAUTH_PARAM_PREFIX)) return true;
  } catch { /* malformed: no */ }
  return false;
}

// The first returning-session signal found in storage, or null. Throws if storage can't be read.
export function returningSignal(storage) {
  for (const k of RETURNING_KEYS) if (filled(storage.getItem(k))) return k;
  if (connectorNamed(storage.getItem(CONNECTOR_KEY))) return CONNECTOR_KEY;
  if (wagmiConnected(storage.getItem(WAGMI_STORE))) return WAGMI_STORE;
  return null;
}

export function isPhone(nav) {
  if (!nav) return false;
  if (nav.userAgentData && typeof nav.userAgentData.mobile === "boolean" && nav.userAgentData.mobile) return true;
  const ua = String(nav.userAgent || "");
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  return /Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1; // iPadOS reports a desktop UA
}

export function injectedWallet(win) {
  if (!win) return null;
  for (const g of INJECTED_GLOBALS) {
    try { if (win[g]) return g; } catch { /* a getter that throws counts as nothing */ }
  }
  return null;
}

// { atBoot, reason }. `flag` = the runtime config value of VITE_LAZY_WALLET.
export function walletAtBoot({ flag, storage, cookie, search, win, nav }) {
  if (flag !== "true") return { atBoot: true, reason: "lazy wallet off" };
  if (hasOAuthReturn(search)) return { atBoot: true, reason: "oauth return" };
  let sig;
  try {
    if (!storage) return { atBoot: true, reason: "storage unreadable" };
    sig = returningSignal(storage);
  } catch {
    return { atBoot: true, reason: "storage unreadable" };
  }
  if (sig) return { atBoot: true, reason: `returning: ${sig}` };
  if (hasPrivyCookie(cookie)) return { atBoot: true, reason: "returning: privy cookie" };
  const inj = injectedWallet(win);
  if (inj && isPhone(nav)) return { atBoot: true, reason: `in-app wallet browser: ${inj}` };
  return { atBoot: false, reason: "deferred" };
}

// The browser's own answer (window, localStorage, document.cookie, location, navigator).
export function walletAtBootHere(flag) {
  if (typeof window === "undefined") return { atBoot: true, reason: "no window" };
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }
  let cookie = "";
  try { cookie = document.cookie; } catch { cookie = ""; }
  return walletAtBoot({ flag, storage, cookie, search: window.location.search, win: window, nav: window.navigator });
}

// Words for the pill while the wallet code downloads, and when it failed.
export const WALLET_PILL_LOADING = "Loading wallet…";
export const WALLET_PILL_FAILED = "Couldn’t load the wallet · tap to retry";
