// Connect Wallet drawer: our own pictures, wallets first, one plain line. Run: node --test app/lib/connectDrawer.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const builds = ["index.mjs", "index.js"].map((f) => readFileSync(new URL(`node_modules/@orderly.network/wallet-connector-privy/dist/${f}`, root), "utf8"));
// Orderly's own server has no picture for these (404 on 2026-12-26). No connector we offer asks for one.
const NEVER_EXISTED = ["coinbase", "magic", "exodus", "frame", "rabby"].map((n) => `evm_wallets/${n}.png`);
// Written out, not scraped: some paths are built from a theme suffix, which a regex would miss.
const FILES = [
  ...["metamask", "walletConnect", "binance", "ledger", "trezor"].map((n) => `evm_wallets/${n}.png`),
  ...["email", "email-black", "google", "twitter", "twitter-black"].map((n) => `privy/${n}.svg`),
  "privy/abstract.png", "privy/no-wallet.png", "wallet-card-bg.png", "solana-logo.png", "chains.png",
];

test("the drawer's pictures come from our own site, never Orderly's", () => {
  for (const sdk of builds) assert.doesNotMatch(sdk, /oss\.orderly\.network/);
});

test("every picture the drawer can ask for is in public/connect", () => {
  for (const file of FILES) assert.ok(existsSync(new URL(`public/connect/${file}`, root)), file);
  for (const sdk of builds) {
    for (const [, file] of sdk.matchAll(/["'(]\/connect\/([\w./-]+\.(?:png|svg))/g)) assert.ok(FILES.includes(file) || NEVER_EXISTED.includes(file), `new picture: ${file}`);
  }
});

test("wallets come first, then a hairline, then email / Google / X", () => {
  for (const sdk of builds) {
    assert.match(sdk, /orderedWalletKeys\.map\([^\n]*key\)\),\n\s*renderPrivyConnectArea\(\)/);
    assert.equal(sdk.match(/oui-mb-4 oui-h-px oui-w-full oui-bg-line[^\n]*\n[^\n]*RenderLoginMethodsDom/g)?.length, 2);
  }
});

test("the line under the title shows only before a wallet is connected", () => {
  for (const sdk of builds) {
    assert.match(sdk, /isConnected \? t\("connector\.privy\.myWallet"\) : \[t\("connector\.connectWallet"\)[^\n]*Connecting moves no funds\./);
  }
});
