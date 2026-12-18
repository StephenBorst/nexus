// Mobile Chrome Solana connect: what each wallet error does on screen (rules in solanaWalletErrors.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { walletErrorAction, phantomBrowseUrl, mwaCode, MWA_WORDS, MWA_NAME, MWA_APP_IDENTITY } from "./solanaWalletErrors.mjs";
import { WalletNotReadyError, WalletConnectionError, WalletError, WalletAccountError } from "@solana/wallet-adapter-base";
import { SolanaMobileWalletAdapterError, SolanaMobileWalletAdapterErrorCode } from "@solana-mobile/mobile-wallet-adapter-protocol";
import { SolanaMobileWalletAdapterWalletName } from "@solana-mobile/wallet-adapter-mobile";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const page = { href: "https://trade.nexustradinglabs.com/perp/PERP_SOL_USDC?x=1", origin: "https://trade.nexustradinglabs.com" };
const phantom = { name: "Phantom", url: "https://phantom.app" };
const mwa = { name: MWA_NAME };

// An MWA failure as it reaches onError: protocol error → wallet-standard-mobile's Error(cause) →
// the adapter's WalletConnectionError(message, e), emitted by #runWithGuard.
function mwaFailure(code, message) {
  const proto = new SolanaMobileWalletAdapterError(code, message);
  const standard = new Error(message, { cause: proto });
  return new WalletConnectionError(message, standard);
}

test("the MWA adapter's name is the one these rules match", () => {
  assert.equal(SolanaMobileWalletAdapterWalletName, MWA_NAME);
});

test("Phantom tile in mobile Chrome (not injected) opens the page in Phantom's browser", () => {
  const a = walletErrorAction(new WalletNotReadyError(), phantom, { userAgent: ANDROID_CHROME, ...page });
  assert.deepEqual(a, { kind: "navigate", url: phantomBrowseUrl(page.href, page.origin) });
  assert.equal(a.url, "https://phantom.app/ul/browse/https%3A%2F%2Ftrade.nexustradinglabs.com%2Fperp%2FPERP_SOL_USDC%3Fx%3D1?ref=https%3A%2F%2Ftrade.nexustradinglabs.com");
});

test("same link as the Phantom adapter builds for iOS", () => {
  const src = readFileSync(join(root, "node_modules/@solana/wallet-adapter-phantom/lib/esm/adapter.js"), "utf8");
  assert.match(src, /https:\/\/phantom\.app\/ul\/browse\/\$\{url\}\?ref=\$\{ref\}/);
});

test("desktop without the extension gets the library's own fallback (install page)", () => {
  assert.deepEqual(walletErrorAction(new WalletNotReadyError(), phantom, { userAgent: DESKTOP, ...page }), { kind: "open", url: "https://phantom.app" });
});

test("other mobile not-ready wallets and account errors are left to Orderly", () => {
  assert.deepEqual(walletErrorAction(new WalletNotReadyError(), { name: "Ledger", url: "https://ledger.com" }, { userAgent: ANDROID_CHROME, ...page }), { kind: "ignore" });
  assert.deepEqual(walletErrorAction(new WalletAccountError("x"), phantom, { userAgent: ANDROID_CHROME, ...page }), { kind: "ignore" });
  assert.deepEqual(walletErrorAction(new WalletError("boom"), phantom, { userAgent: ANDROID_CHROME, ...page }), { kind: "ignore" });
});

test("MWA codes are found through the adapter's wrapping", () => {
  const e = mwaFailure(SolanaMobileWalletAdapterErrorCode.ERROR_SESSION_TIMEOUT, "Failed to connect to the wallet websocket");
  assert.equal(mwaCode(e)?.code, "ERROR_SESSION_TIMEOUT");
  assert.equal(mwaCode(new Error("plain")), null);
});

test("every MWA failure after the hand-off is said, never silent", () => {
  const C = SolanaMobileWalletAdapterErrorCode;
  const say = (code, msg = "x") => walletErrorAction(mwaFailure(code, msg), mwa, { userAgent: ANDROID_CHROME, ...page });
  assert.deepEqual(say(C.ERROR_SESSION_TIMEOUT), { kind: "message", text: MWA_WORDS.timeout });
  assert.deepEqual(say(C.ERROR_ASSOCIATION_CANCELLED, "Wallet connection timed out"), { kind: "message", text: MWA_WORDS.timeout });
  assert.deepEqual(say(C.ERROR_LOOPBACK_ACCESS_BLOCKED, "Local Network Access permission denied"), { kind: "message", text: MWA_WORDS.blocked });
  assert.deepEqual(say(C.ERROR_WALLET_NOT_FOUND), { kind: "message", text: MWA_WORDS.notFound });
  assert.deepEqual(say(C.ERROR_SESSION_CLOSED), { kind: "message", text: MWA_WORDS.closed });
  assert.deepEqual(say(C.ERROR_BROWSER_NOT_SUPPORTED), { kind: "message", text: MWA_WORDS.browser });
  // our onWalletNotFound rejects with WalletNotReadyError
  assert.deepEqual(walletErrorAction(new WalletNotReadyError(), mwa, { userAgent: ANDROID_CHROME, ...page }), { kind: "message", text: MWA_WORDS.notFound });
  // an unmapped failure still says something, with its own words
  assert.deepEqual(walletErrorAction(new WalletConnectionError("authorization request declined"), mwa, {}), { kind: "message", text: "Mobile Wallet Adapter couldn’t connect: authorization request declined" });
});

test("closing MWA's own modal is the user's choice, not an error", () => {
  const e = mwaFailure(SolanaMobileWalletAdapterErrorCode.ERROR_ASSOCIATION_CANCELLED, "Wallet connection cancelled by user");
  assert.deepEqual(walletErrorAction(e, mwa, { userAgent: ANDROID_CHROME, ...page }), { kind: "ignore" });
});

test("the library's codes we map still exist in the installed protocol package", () => {
  for (const c of ["ERROR_SESSION_TIMEOUT", "ERROR_ASSOCIATION_CANCELLED", "ERROR_LOOPBACK_ACCESS_BLOCKED", "ERROR_WALLET_NOT_FOUND", "ERROR_SESSION_CLOSED", "ERROR_BROWSER_NOT_SUPPORTED"]) {
    assert.equal(SolanaMobileWalletAdapterErrorCode[c], c);
  }
  const src = readFileSync(join(root, "node_modules/@solana-mobile/wallet-standard-mobile/lib/esm/index.browser.js"), "utf8");
  assert.match(src, /ERROR_ASSOCIATION_CANCELLED, "Wallet connection timed out"/);
});

// Why the handler exists: an onError switches off the library fallback, and MWA's connect() resolves before
// the session, so its later errors reach only onError. If either changes on an upgrade, revisit.
test("pinned library behaviour the handler relies on", () => {
  const base = readFileSync(join(root, "node_modules/@solana/wallet-adapter-react/lib/esm/WalletProviderBase.js"), "utf8");
  assert.match(base, /if \(onErrorRef\.current\) \{\s*onErrorRef\.current\(error, adapter\);[\s\S]*?else \{[\s\S]*?window\.open\(adapter\.url, '_blank'\)/);
  const mob = readFileSync(join(root, "node_modules/@solana-mobile/wallet-adapter-mobile/lib/esm/index.browser.js"), "utf8");
  assert.match(mob, /async connect\(\) \{\s*this\.#connect\(\);\s*\}/);
  assert.match(mob, /this\.emit\("error", e instanceof WalletError/);
});

test("walletConfig.ts routes onError through the rules and sends a full app identity to MWA", () => {
  const src = readFileSync(join(root, "app/utils/walletConfig.ts"), "utf8");
  assert.match(src, /walletErrorAction\(error, adapter,/);
  assert.match(src, /window\.location\.href = action\.url/);
  assert.match(src, /toast\.error\(action\.text/);
  assert.match(src, /appIdentity: \{\s*\.\.\.MWA_APP_IDENTITY,\s*uri: /);
  assert.ok(MWA_APP_IDENTITY.name && !MWA_APP_IDENTITY.icon.startsWith("http"), "icon is relative to uri (MWA spec)");
  assert.ok(existsSync(join(root, "public", MWA_APP_IDENTITY.icon)), "the icon is served");
});
