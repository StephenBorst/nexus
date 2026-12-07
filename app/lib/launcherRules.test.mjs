import test from "node:test";
import assert from "node:assert/strict";
import { launcherPlacement } from "./launcherRules.mjs";

test("desktop keeps the floating orb on every page", () => {
  for (const pathname of ["/", "/lab", "/feed", "/proof", "/token", "/token/eth", "/perp", "/perp/PERP_BTC_USDC"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: false }), "orb", pathname);
  }
});

test("phone hides the launcher on Trade", () => {
  assert.equal(launcherPlacement({ pathname: "/perp", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/perp/", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/perp/PERP_BTC_USDC", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/PERP/PERP_ETH_USDC", isMobile: true }), "hidden");
});

test("phone hides the launcher on an open Spot token", () => {
  assert.equal(launcherPlacement({ pathname: "/token/eth", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/token/0xabc123", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/token/So11111111111111111111111111111111111111112", isMobile: true }), "hidden");
});

test("phone gets the launcher button on the Spot landing and every other page", () => {
  for (const pathname of ["/token", "/token/", "/lab", "/feed", "/feed/trader/0x1", "/proof", "/proof/graveyard", "/intel", "/arena", "/portfolio", "/markets", "/"]) {
    assert.equal(launcherPlacement({ pathname, isMobile: true }), "tab", pathname);
  }
});

test("a missing pathname is treated as the root", () => {
  assert.equal(launcherPlacement({ isMobile: true }), "tab");
  assert.equal(launcherPlacement({ isMobile: false }), "orb");
});

test("a path that only starts with the same letters is not a Trade or Spot token page", () => {
  assert.equal(launcherPlacement({ pathname: "/perpetual", isMobile: true }), "tab");
  assert.equal(launcherPlacement({ pathname: "/tokens", isMobile: true }), "tab");
});
