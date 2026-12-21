import test from "node:test";
import assert from "node:assert/strict";
import { traderMeta, shortWallet } from "./traderMeta.mjs";
import { DEFAULT_IMAGE } from "./routeMeta.mjs";

const EVM = "0x" + "aB".repeat(20);
const SOL = "A1UwBY" + "x".repeat(32) + "FmXu";

test("EVM trader: short name, identity card, no stats claimed", () => {
  const m = traderMeta(EVM);
  assert.equal(m.headline, `${shortWallet(EVM)} on Nexus`);
  assert.equal(m.image, `https://og.nexustradinglabs.com/og/identity/${EVM.toLowerCase()}.png`);
  assert.equal(m.url, `https://trade.nexustradinglabs.com/feed/trader/${EVM}`);
  assert.doesNotMatch(m.description, /\d+%|\d+(\.\d+)?R/, "no fabricated stats");
});

test("Solana trader: site card, still a profile head", () => {
  const m = traderMeta(SOL);
  assert.equal(m.image, DEFAULT_IMAGE);
  assert.match(m.headline, /on Nexus$/);
});

test("not a wallet: null, page served as it came", () => {
  for (const bad of ["", "hello", "0x123", "../etc", null, undefined]) assert.equal(traderMeta(bad), null);
});
