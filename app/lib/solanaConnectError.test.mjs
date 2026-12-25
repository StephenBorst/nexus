import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WalletAccountError, WalletConnectionError, WalletNotReadyError } from "@solana/wallet-adapter-base";
import { SOLANA_ERROR_GLOBAL, solanaConnectError as say } from "./solanaConnectError.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("no Solana address, not on the page and no reason given are three different lines, each naming the wallet", () => {
  const lines = [new WalletAccountError(), new WalletNotReadyError(), new WalletConnectionError()].map((e) => say(e, "Phantom"));
  assert.match(lines[0], /^Phantom shared no Solana address\. Switch/);
  assert.match(lines[1], /^Can’t see Phantom for Solana on this page\./);
  assert.match(lines[2], /^Phantom didn’t connect and gave no reason\./);
  assert.match(say(new WalletAccountError(), undefined), /^Your wallet shared/);
});

test("a reason the wallet gave is never replaced", () => {
  assert.equal(say(new WalletConnectionError("Something of Phantom's own"), "Phantom"), null);
  assert.equal(say(new WalletNotReadyError("No wallet app on this phone answered."), "Mobile Wallet Adapter"), null);
});

test("SDK contract: both places the installed connector words a Solana failure ask us first", () => {
  assert.match(read("app/components/orderlyProvider/privyConnector.tsx"), /\[SOLANA_ERROR_GLOBAL\]: solanaConnectError/);
  for (const f of ["index.js", "index.mjs"]) {
    const src = read(`node_modules/@orderly.network/wallet-connector-privy/dist/${f}`), n = (s) => src.split(s).length - 1;
    assert.equal(n(`globalThis.${SOLANA_ERROR_GLOBAL}?.(error, name)`), 1, f);
    assert.equal(n("Please switch to a wallet with Solana address."), 1, `${f}: only as the fallback`);
    assert.equal(n("nxSolanaError(err, params.walletAdapter.name)"), 1, f);
    assert.equal(n("message: nxSolanaError(error, adapter?.name)"), 1, f);
  }
});

test("Phantom is looked up at its own address first, the shared window.solana only when that is missing", () => {
  const src = read("node_modules/@solana/wallet-adapter-phantom/lib/esm/adapter.js");
  assert.match(src, /const wallet = window\.phantom\?\.solana \|\| window\.solana;/);
});
