// What a Solana wallet error turns into on screen (borst 2026-12-18, mobile Chrome Solana connect).
//
// Our solanaConfig hands wallet-adapter-react an `onError`. Supplying one switches OFF the library's own
// fallback (`window.open(adapter.url)` on WalletNotReadyError), and ours only logged, so:
//   - Phantom tile in mobile Chrome (Phantom isn't injected there) = WalletNotReadyError, swallowed: a toast
//     from Orderly, nothing else.
//   - Mobile Wallet Adapter: the adapter's connect() doesn't wait for the wallet session, so Orderly's own
//     connect has already returned when MWA fails later (wallet never answered, Local Network Access
//     blocked, no MWA wallet). Those errors reach ONLY this handler, and they were silent.
// This module decides the action; walletConfig.ts performs it. Pure: no window, no network.

export const MWA_NAME = "Mobile Wallet Adapter";

// Who the wallet's approve screen says is asking. The MWA spec resolves `icon` against `uri`.
export const MWA_APP_IDENTITY = { name: "Nexus Trading Labs", icon: "icon-192.png" };

// Phantom's own "open this page in Phantom's browser" link (the adapter builds the same one on iOS).
export function phantomBrowseUrl(href, origin) {
  return `https://phantom.app/ul/browse/${encodeURIComponent(href)}?ref=${encodeURIComponent(origin)}`;
}

// A phone browser that isn't a wallet's in-app WebView (there the wallet is injected and never NotReady).
export function isMobileBrowser(userAgent) {
  const ua = String(userAgent || "");
  return /android|iphone|ipad|ipod/i.test(ua);
}

// Walk WalletError.error / Error.cause down to the first error carrying an MWA protocol code.
export function mwaCode(error) {
  let e = error;
  for (let i = 0; e && i < 6; i++) {
    if (typeof e.code === "string" && e.code.startsWith("ERROR_")) return { code: e.code, message: String(e.message || "") };
    e = e.error ?? e.cause;
  }
  return null;
}

export const MWA_WORDS = {
  timeout: "Your wallet app didn’t answer. Open it, unlock it, then tap Mobile Wallet Adapter again.",
  blocked: "Chrome is blocking this site from reaching your wallet app. Allow “Local network access” in this site’s settings, then try again.",
  notFound: "No wallet app on this phone answered Mobile Wallet Adapter. Install Phantom or Solflare, or open this site in your wallet’s own browser.",
  closed: "The wallet session closed before it finished. Try again.",
  browser: "This browser can’t use Mobile Wallet Adapter. Open the site in Chrome, or in your wallet’s own browser.",
};

function isNotReady(error) {
  return !!error && (error.name === "WalletNotReadyError" || error.constructor?.name === "WalletNotReadyError");
}

/**
 * @param {any} error   what wallet-adapter-react passes to onError
 * @param {{ name?: string, url?: string } | undefined} adapter
 * @param {{ userAgent?: string, href?: string, origin?: string }} env
 * @returns {{ kind: "navigate", url: string } | { kind: "open", url: string } | { kind: "message", text: string } | { kind: "ignore" }}
 */
export function walletErrorAction(error, adapter, env = {}) {
  const name = adapter?.name || "";
  if (!error || error.name === "WalletAccountError") return { kind: "ignore" }; // Orderly says this one itself

  if (name === MWA_NAME) {
    const mwa = mwaCode(error);
    if (mwa) {
      if (mwa.code === "ERROR_ASSOCIATION_CANCELLED") {
        // The same code covers "timed out" and a tap on the modal's close: only the timeout is news.
        return /timed out/i.test(mwa.message) ? { kind: "message", text: MWA_WORDS.timeout } : { kind: "ignore" };
      }
      if (mwa.code === "ERROR_SESSION_TIMEOUT") return { kind: "message", text: MWA_WORDS.timeout };
      if (mwa.code === "ERROR_LOOPBACK_ACCESS_BLOCKED") return { kind: "message", text: MWA_WORDS.blocked };
      if (mwa.code === "ERROR_WALLET_NOT_FOUND") return { kind: "message", text: MWA_WORDS.notFound };
      if (mwa.code === "ERROR_SESSION_CLOSED") return { kind: "message", text: MWA_WORDS.closed };
      if (mwa.code === "ERROR_BROWSER_NOT_SUPPORTED") return { kind: "message", text: MWA_WORDS.browser };
    }
    if (isNotReady(error)) return { kind: "message", text: MWA_WORDS.notFound };
    const msg = String(error.message || "").trim();
    return { kind: "message", text: msg ? `Mobile Wallet Adapter couldn’t connect: ${msg}` : MWA_WORDS.closed };
  }

  if (isNotReady(error)) {
    if (name === "Phantom" && isMobileBrowser(env.userAgent) && env.href && env.origin) {
      return { kind: "navigate", url: phantomBrowseUrl(env.href, env.origin) };
    }
    // Desktop without the extension: what the library itself does when no onError is given.
    if (adapter?.url && /^https:\/\//.test(adapter.url) && !isMobileBrowser(env.userAgent)) return { kind: "open", url: adapter.url };
  }
  return { kind: "ignore" };
}
