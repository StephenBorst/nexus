import test from "node:test";
import assert from "node:assert/strict";
import { scoredWalletConsensus } from "./smartMoneyConsensus.mjs";

test("returns empty array on empty or null board", () => {
  assert.deepEqual(scoredWalletConsensus(null, {}), []);
  assert.deepEqual(scoredWalletConsensus([], {}), []);
  assert.deepEqual(scoredWalletConsensus(undefined, {}), []);
});

test("excludes unscored / unranked wallets entirely", () => {
  const board = [
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 1000 }] },
    { address: "0x2", positions: [{ coin: "BTC", side: "LONG", szUsd: 2000 }] },
  ];
  // Neither wallet is scored
  assert.deepEqual(scoredWalletConsensus(board, {}), []);
  // Only 0x1 is scored, 0x2 is scored: false
  assert.deepEqual(scoredWalletConsensus(board, { "0x1": { scored: true }, "0x2": { scored: false } }), []);
});

test("excludes single-wallet positions (< 2 wallets)", () => {
  const board = [
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 5000 }] },
    { address: "0x2", positions: [{ coin: "ETH", side: "SHORT", szUsd: 3000 }] },
  ];
  const trackMap = {
    "0x1": { scored: true },
    "0x2": { scored: true },
  };
  assert.deepEqual(scoredWalletConsensus(board, trackMap), []);
});

test("aggregates 2+ scored wallets on the same side and coin", () => {
  const board = [
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 5000 }] },
    { address: "0x2", positions: [{ coin: "BTC", side: "LONG", szUsd: 10000 }] },
    { address: "0x3", positions: [{ coin: "BTC", side: "SHORT", szUsd: 2000 }] }, // opposite side
  ];
  const trackMap = {
    "0x1": { scored: true },
    "0x2": { scored: true },
    "0x3": { scored: true },
  };
  const res = scoredWalletConsensus(board, trackMap);
  assert.equal(res.length, 1);
  assert.deepEqual(res[0], {
    coin: "BTC",
    side: "LONG",
    count: 2,
    notional: 15000,
  });
});

test("sorts by count descending with notional tie-break and caps at top 4", () => {
  const board = [
    // BTC LONG: 3 wallets
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 100 }] },
    { address: "0x2", positions: [{ coin: "BTC", side: "LONG", szUsd: 100 }] },
    { address: "0x3", positions: [{ coin: "BTC", side: "LONG", szUsd: 100 }] },
    // SOL SHORT: 2 wallets, notional 5000
    { address: "0x1", positions: [{ coin: "SOL", side: "SHORT", szUsd: 2500 }] },
    { address: "0x2", positions: [{ coin: "SOL", side: "SHORT", szUsd: 2500 }] },
    // ETH LONG: 2 wallets, notional 10000 (beats SOL on tie-break)
    { address: "0x2", positions: [{ coin: "ETH", side: "LONG", szUsd: 5000 }] },
    { address: "0x3", positions: [{ coin: "ETH", side: "LONG", szUsd: 5000 }] },
    // HYPE LONG: 2 wallets, notional 1000
    { address: "0x1", positions: [{ coin: "HYPE", side: "LONG", szUsd: 500 }] },
    { address: "0x3", positions: [{ coin: "HYPE", side: "LONG", szUsd: 500 }] },
    // NEAR SHORT: 2 wallets, notional 500 (5th item -> dropped by top 4 cap)
    { address: "0x1", positions: [{ coin: "NEAR", side: "SHORT", szUsd: 250 }] },
    { address: "0x2", positions: [{ coin: "NEAR", side: "SHORT", szUsd: 250 }] },
  ];
  const trackMap = {
    "0x1": { scored: true },
    "0x2": { scored: true },
    "0x3": { scored: true },
  };

  const res = scoredWalletConsensus(board, trackMap);
  assert.equal(res.length, 4);
  assert.equal(res[0].coin, "BTC");
  assert.equal(res[0].count, 3);
  assert.equal(res[1].coin, "ETH"); // 2 wallets, notional 10000
  assert.equal(res[1].count, 2);
  assert.equal(res[2].coin, "SOL"); // 2 wallets, notional 5000
  assert.equal(res[2].count, 2);
  assert.equal(res[3].coin, "HYPE"); // 2 wallets, notional 1000
  assert.equal(res[3].count, 2);
});
