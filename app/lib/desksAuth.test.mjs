// The Desks screen signs with the Lab signature through the connected wallet, never the trading signature
// (borst 2026-11-28). Source checks on what the browser sends; the worker side is routes-desks.test.mjs.
// Run: node --test app/lib/desksAuth.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const code = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

test("Desks never signs, caches or sends the trading signature", () => {
  const src = code("../pages/feed/Desks.tsx");
  assert.doesNotMatch(src, /nexus-trading-key-v1/);
  assert.doesNotMatch(src, /walletSig/);
  assert.doesNotMatch(src, /signWithInjected/, "an injected-only signer locked out WalletConnect and the Android app");
  assert.doesNotMatch(src, /sessionStorage|nexus_agent_sig_/, "it read and wrote the agent's cached trading signature");
  assert.match(src, /sendSigned\(/);
  assert.match(src, /useLabWallet\(\)/);
});

test("a cached Lab signature over an older message text is never reused", () => {
  const src = code("../hooks/useLabAuth.ts");
  assert.match(src, /a\.m !== LAB_AUTH_MESSAGE_VERSION/);
  assert.match(src, /m: LAB_AUTH_MESSAGE_VERSION/);
});
