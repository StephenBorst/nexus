import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scoredWalletConsensus, consensusText, CONSENSUS_TIERS } from "./smartMoneyConsensus.mjs";
import { signedNet } from "./smartLayout.mjs";
import { xrayTrack } from "../../workers/nexus-lab-api/logic.mjs";

const T = { scored: true, tier: { tier: "TRACKED" } };
const at = (address, side, coin = "ETH") => ({ address, positions: [{ coin, side, szUsd: 100 }] });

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
  assert.deepEqual(scoredWalletConsensus(board, { "0x1": T, "0x2": { scored: false } }), []);
});

test("excludes single-wallet positions (< 2 wallets)", () => {
  const board = [
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 5000 }] },
    { address: "0x2", positions: [{ coin: "ETH", side: "SHORT", szUsd: 3000 }] },
  ];
  const trackMap = {
    "0x1": T,
    "0x2": T,
  };
  assert.deepEqual(scoredWalletConsensus(board, trackMap), []);
});

test("nets the tier wallets on one coin", () => {
  const board = [
    { address: "0x1", positions: [{ coin: "BTC", side: "LONG", szUsd: 5000 }] },
    { address: "0x2", positions: [{ coin: "BTC", side: "LONG", szUsd: 10000 }] },
    { address: "0x3", positions: [{ coin: "BTC", side: "SHORT", szUsd: 2000 }] }, // opposite side
  ];
  const trackMap = {
    "0x1": T,
    "0x2": T,
    "0x3": T,
  };
  const res = scoredWalletConsensus(board, trackMap);
  assert.equal(res.length, 1);
  assert.deepEqual(res[0], { coin: "BTC", long: 2, short: 1, net: 1, count: 3, notional: 17000 });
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
    "0x1": T,
    "0x2": T,
    "0x3": T,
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

test("a scored wallet with no tier (net <= 0) is left out, whatever its score", () => {
  const board = [at("0xAA", "LONG"), at("0xbb", "LONG"), at("0xcc", "LONG")];
  const losing = { scored: true, tier: null, netRealized: -213000, operatorScore: 48 };
  assert.deepEqual(scoredWalletConsensus(board, { "0xaa": T, "0xbb": losing, "0xcc": { ...losing, netRealized: 0 } }), []);
  assert.deepEqual(scoredWalletConsensus(board, { "0xaa": T, "0xbb": { scored: true, tier: { tier: "NEW_THING" } } }), []);
});

test("every tier xrayTrack can give is counted, and a net-negative record gets none", () => {
  const src = readFileSync(new URL("../../workers/nexus-lab-api/logic.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function xrayTrack"), src.indexOf("function clamp01"));
  assert.deepEqual([...body.matchAll(/tier: "([A-Z]+)"/g)].map((m) => m[1]).sort(), [...CONSENSUS_TIERS].sort());
  const day = 86_400_000;
  const losing = xrayTrack(Array.from({ length: 8 }, (_, i) => ({ t: i * day, realized: -1000 * i })));
  assert.equal(losing.scored, true);
  assert.equal(losing.tier, null);
});

test("balanced 1L / 1S is shown with both counts, not as nobody", () => {
  const res = scoredWalletConsensus([at("0x1", "LONG"), at("0x2", "SHORT")], { "0x1": T, "0x2": T });
  assert.deepEqual(res, [{ coin: "ETH", long: 1, short: 1, net: 0, count: 2, notional: 200 }]);
  assert.equal(consensusText(res[0]), "1L / 1S · net 0");
});

test("a wallet on both sides of a coin has no direction there", () => {
  const both = { address: "0x1", positions: [{ coin: "ETH", side: "LONG" }, { coin: "ETH", side: "SHORT" }] };
  assert.deepEqual(scoredWalletConsensus([both, at("0x2", "LONG")], { "0x1": T, "0x2": T }), []);
});

test("consensus words", () => {
  assert.equal(consensusText({ long: 3, short: 0, net: 3 }), "3 long");
  assert.equal(consensusText({ long: 0, short: 2, net: -2 }), "2 short");
  assert.equal(consensusText({ long: 2, short: 1, net: 1 }), "2L / 1S · net +1L");
  assert.equal(consensusText({ long: 1, short: 3, net: -2 }), "1L / 3S · net +2S");
  assert.equal(consensusText({ long: 2, short: 2, net: 0 }), "2L / 2S · net 0");
});

test("signedNet keeps the minus, and zero carries no sign", () => {
  const cases = [
    [469019, "+469K"], [-120000, "-120K"], [-1000, "-1K"], [1_250_000, "+1.3M"], [-2_500_000, "-2.5M"],
    [850, "+850"], [-233, "-233"], [-999.6, "-1K"], [999_600, "+1.0M"], [-999_600, "-1.0M"],
    [0, "0"], [-0, "0"], [-0.4, "0"], [0.4, "0"], [null, null], [undefined, null], [NaN, null],
  ];
  for (const [n, want] of cases) assert.equal(signedNet(n), want, String(n));
});
