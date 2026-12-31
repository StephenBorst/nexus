// Run: node --test app/lib/bottomNavRules.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { NAV_ITEMS, tradeHref, activeTabFor, keyboardOpen, keyboardUp, nextBaseline, hideBottomNav, DEFAULT_PERP_SYMBOL, KEYBOARD_PX } from "./bottomNavRules.mjs";

test("five tabs, in the spec's order, every one labelled", () => {
  assert.deepEqual(NAV_ITEMS.map((i) => i.id), ["markets", "proof", "trade", "lab", "menu"]);
  assert.deepEqual(NAV_ITEMS.map((i) => i.label), ["Markets", "Proof", "Trade", "Lab", "Menu"]);
  assert.ok(NAV_ITEMS.every((i) => i.label.length > 0), "never icon-only");
  assert.equal(NAV_ITEMS.find((i) => i.id === "menu").href, null, "Menu opens the drawer, it is not a route");
});

test("Trade goes to the last-used perp symbol, else the default; garbage never builds a route", () => {
  assert.equal(tradeHref("PERP_BTC_USDC"), "/perp/PERP_BTC_USDC");
  assert.equal(tradeHref("PERP_1000PEPE_USDC"), "/perp/PERP_1000PEPE_USDC");
  for (const bad of [null, undefined, "", "BTC", "perp_btc_usdc", "PERP_BTC_USDC/../x", "PERP__USDC", 5]) {
    assert.equal(tradeHref(bad), `/perp/${DEFAULT_PERP_SYMBOL}`, String(bad));
  }
});

test("Spot first: the tab opens Spot directly, whatever perp was last used", () => {
  for (const s of ["PERP_BTC_USDC", null, "garbage"]) assert.equal(tradeHref(s, "spot"), "/token");
  assert.equal(tradeHref("PERP_BTC_USDC", "perps"), "/perp/PERP_BTC_USDC");
  assert.equal(tradeHref("PERP_BTC_USDC", undefined), "/perp/PERP_BTC_USDC");
});

test("active tab is the honest one; everything else lights nothing", () => {
  assert.equal(activeTabFor("/perp"), "trade");
  assert.equal(activeTabFor("/perp/PERP_ETH_USDC"), "trade");
  assert.equal(activeTabFor("/token"), "trade", "Spot is a desk of the Trade tab");
  assert.equal(activeTabFor("/token/abc"), "trade");
  assert.equal(activeTabFor("/markets"), "markets");
  assert.equal(activeTabFor("/proof"), "proof");
  assert.equal(activeTabFor("/proof/paper/x/"), "proof");
  assert.equal(activeTabFor("/lab"), "lab");
  assert.equal(activeTabFor("/LAB/"), "lab");
  for (const p of ["/tokens", "/portfolio", "/feed", "/arena", "/", "/labs", "/perpetual", "/proofs", "", undefined]) assert.equal(activeTabFor(p), null, String(p));
});

test("keyboard: only a big visual-viewport shrink counts", () => {
  assert.equal(keyboardOpen({ layoutHeight: 800, viewportHeight: 800 }), false);
  assert.equal(keyboardOpen({ layoutHeight: 800, viewportHeight: 800 - KEYBOARD_PX }), false, "exactly the threshold is not open");
  assert.equal(keyboardOpen({ layoutHeight: 800, viewportHeight: 480 }), true);
  assert.equal(keyboardOpen({ layoutHeight: 800, viewportHeight: 790 }), false, "a URL-bar wiggle is not a keyboard");
  assert.equal(keyboardOpen({}), false);
  assert.equal(keyboardOpen(), false);
});

test("hide matrix: any one state hides; none shows; no pathname input exists", () => {
  assert.equal(hideBottomNav(), false);
  assert.equal(hideBottomNav({}), false);
  for (const k of ["keyboard", "dialog", "scrollLock", "overlay", "fullscreen"]) assert.equal(hideBottomNav({ [k]: true }), true, k);
  assert.equal(hideBottomNav({ pathname: "/perp/PERP_ETH_USDC" }), false, "Trade's own page keeps the bar");
});

test("keyboard: viewport size decides, and focus alone never does", () => {
  assert.equal(keyboardUp({ layoutHeight: 800, viewportHeight: 800, baselineHeight: 800, typing: true }), false);
  assert.equal(keyboardUp({ layoutHeight: 800, viewportHeight: 480, baselineHeight: 800 }), true);
  assert.equal(keyboardUp({ layoutHeight: 480, viewportHeight: 480, baselineHeight: 800, typing: true }), true);
  assert.equal(keyboardUp({ layoutHeight: 480, viewportHeight: 480, baselineHeight: 800 }), false);
  assert.deepEqual(nextBaseline({ width: 360, height: 800 }, { width: 360, height: 480 }), { width: 360, height: 800 });
  assert.deepEqual(nextBaseline({ width: 360, height: 800 }, { width: 800, height: 360 }), { width: 800, height: 360 });
});
