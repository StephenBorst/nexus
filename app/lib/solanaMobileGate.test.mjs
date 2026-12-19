import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isSolanaMobileGated, SOLANA_MOBILE_NOTICE, SOLANA_MOBILE_GATED_ADAPTERS } from "./solanaMobileGate.mjs";

const win = (matches) => ({ matchMedia: (q) => ({ matches: matches(q) }) });

test("phone viewport with coarse pointer is gated", () => {
  assert.equal(isSolanaMobileGated(win(() => true)), true);
});

test("desktop and missing window are not gated", () => {
  assert.equal(isSolanaMobileGated(win(() => false)), false);
  assert.equal(isSolanaMobileGated(undefined), false);
  assert.equal(isSolanaMobileGated({}), false);
});

test("notice text and gated adapters are the agreed ones", () => {
  assert.equal(SOLANA_MOBILE_NOTICE, "Solana connect is temporarily unavailable on mobile");
  assert.deepEqual(SOLANA_MOBILE_GATED_ADAPTERS, ["Phantom", "Mobile Wallet Adapter"]);
});

test("walletConfig withholds Phantom and MWA only behind the gate", () => {
  const src = readFileSync(new URL("../utils/walletConfig.ts", import.meta.url), "utf8");
  assert.match(src, /isSolanaMobileGated\(window\)/);
  assert.match(src, /gated \? \[\] : \[new PhantomWalletAdapter\(\)\]/);
  assert.match(src, /gated \? \[\] : \[new SolanaMobileWalletAdapter\(/);
});

test("privyConnector renders the notice only behind the gate", () => {
  const src = readFileSync(new URL("../components/orderlyProvider/privyConnector.tsx", import.meta.url), "utf8");
  assert.match(src, /SOLANA_MOBILE_NOTICE/);
  assert.match(src, /isSolanaMobileGated\(window\)/);
});

test("hidden list follows the gate, and the patch reads it from the same global", async () => {
  const { hiddenSolanaWallets, HIDDEN_SOLANA_WALLETS_GLOBAL } = await import("./solanaMobileGate.mjs");
  assert.deepEqual(hiddenSolanaWallets(win(() => true)), ["Phantom", "Mobile Wallet Adapter"]);
  assert.deepEqual(hiddenSolanaWallets(win(() => false)), []);
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const spec = pkg.dependencies["@orderly.network/wallet-connector-privy"];
  assert.match(spec, /^patch:@orderly\.network\/wallet-connector-privy@npm%3A3\.5\.0#~\/\.yarn\/patches\//);
  const patch = readFileSync(new URL(`../../${spec.split("#~/")[1]}`, import.meta.url), "utf8");
  assert.equal(patch.split(`globalThis.${HIDDEN_SOLANA_WALLETS_GLOBAL}`).length - 1, 2, "both dist builds patched");
  const conn = readFileSync(new URL("../components/orderlyProvider/privyConnector.tsx", import.meta.url), "utf8");
  assert.match(conn, /\[HIDDEN_SOLANA_WALLETS_GLOBAL\] = hiddenSolanaWallets\(window\)/);
});
