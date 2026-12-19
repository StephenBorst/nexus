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
