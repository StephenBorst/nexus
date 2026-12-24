import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathOf, ROUTES, STATE_ROUTES, VIEWPORT, benignConsole, overflowOf, routeVerdict, isLocal, barVerdict, headerVerdict, shellVerdict, BAR, deadGapFor, TIGHT_GAP_ROUTES, BAR_EXTRA_ROUTES, proDesktopVerdict, PRO_LAPTOPS } from "./viewportRules.mjs";

test("the gate checks the swept routes at 360×800, Trade in both views, Arena included", () => {
  assert.deepEqual(VIEWPORT, { width: 360, height: 800 });
  assert.deepEqual(ROUTES, ["/lab", "/proof", "/intel", "/perp", "/perp pro", "/token", "/portfolio", "/feed", "/arena"]);
  // Tab states a plain load never draws (Lab Calendar, Feed Ranks) plus every other public
  // surface, overflow + errors only, so no 360 blank/overflow ships unseen.
  assert.deepEqual(STATE_ROUTES, ["/lab?lens=calendar", "/feed?board=x",
    "/markets", "/leaderboard", "/vaults", "/points", "/rewards", "/rewards/affiliate",
    "/analyze", "/messages", "/portfolio/positions", "/portfolio/orders", "/proof/studies",
    "/this-route-does-not-exist"]);
  assert.equal(deadGapFor("/arena"), 96, "arena clears the launcher like proof");
});

test("every gated route is a real app route", () => {
  const redirects = fs.readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8");
  for (const r of ROUTES) assert.match(redirects, new RegExp(`^${pathOf(r)}\\s`, "m"), `${r} missing from public/_redirects`);
});

test("any sideways pixel fails; equal widths pass", () => {
  assert.equal(overflowOf({ scrollWidth: 360, clientWidth: 360 }).ok, true);
  assert.equal(overflowOf({ scrollWidth: 361, clientWidth: 360 }).ok, false);
  assert.equal(overflowOf({ scrollWidth: 361, clientWidth: 360 }).px, 1);
  assert.equal(overflowOf({}).ok, false, "an unread measure never passes");
});

test("offline-harness noise is ignored, app errors are not", () => {
  assert.ok(benignConsole("Failed to load resource: net::ERR_INTERNET_DISCONNECTED"));
  assert.ok(benignConsole("WebSocket connection to 'wss://ws-evm.orderly.org/ws/stream' failed: "));
  assert.ok(benignConsole("TypeError: Failed to fetch"));
  assert.ok(!benignConsole("TypeError: Cannot read properties of undefined (reading 'map')"));
  assert.ok(!benignConsole("Warning: Each child in a list should have a unique \"key\" prop."));
  assert.ok(benignConsole("Permissions policy violation: unload is not allowed in this document."));
  assert.ok(!benignConsole("Permissions policy violation: camera is not allowed in this document."));
  assert.ok(!benignConsole(""));
});

test("verdict: page errors always fail; benign console lines don't", () => {
  const ok = routeVerdict({ route: "/lab", samples: [{ scrollWidth: 360, clientWidth: 360 }], consoleErrors: ["Failed to load resource: x"] });
  assert.equal(ok.ok, true);
  const bad = routeVerdict({ route: "/lab", samples: [{ scrollWidth: 360, clientWidth: 360 }], pageErrors: ["ReferenceError: x is not defined"] });
  assert.equal(bad.ok, false);
  assert.match(bad.problems[0], /uncaught error: ReferenceError/);
});

test("verdict: overflow names the widest offenders", () => {
  const v = routeVerdict({ route: "/feed", samples: [{ at: "after load", scrollWidth: 412, clientWidth: 360 }],
    offenders: [{ path: "div.row > span.amt", right: 412 }] });
  assert.equal(v.ok, false);
  assert.match(v.problems[0], /scrolls sideways by 52px/);
  assert.match(v.problems[1], /div\.row > span\.amt \(right 412px\)/);
});

test("verdict: a route that never drew fails", () => {
  assert.equal(routeVerdict({ route: "/perp", loadError: "not drawn within 20s" }).ok, false);
});

test("only the local build is let through", () => {
  const o = "http://127.0.0.1:4173";
  assert.ok(isLocal("http://127.0.0.1:4173/assets/x.js", o));
  assert.ok(isLocal("data:image/png;base64,AA", o));
  assert.ok(!isLocal("https://api-evm.orderly.org/v1/public/futures", o));
  assert.ok(!isLocal("https://og.nexustradinglabs.com/intel/wire", o));
  assert.ok(!isLocal("not a url", o));
});

// A right dock at 360×800 with no inset: 56 tall, 10 off the bottom, so its top is 734.
const ok = { bg: BAR.bg, blur: "blur(12px) saturate(1.4)", radius: 9999, height: 56, top: 734, left: 12, rightGap: 12, bottomGap: 10, tabs: [65, 65, 65, 65, 65], gutterHit: null, lastBottom: 710 };

test("bottom nav gate: phones and tablets need the bar; 1024 and up must not have it", () => {
  assert.deepEqual(barVerdict({ width: 360, bar: ok }), []);
  for (const width of [768, 820, 1023]) {
    const side = (width - 480) / 2;
    assert.deepEqual(barVerdict({ width, bar: { ...ok, left: side, rightGap: side } }), [], `${width}: 480px, centred`);
    assert.match(barVerdict({ width, bar: ok })[0], /side gaps/, `${width}: a full-width dock fails`);
    assert.equal(barVerdict({ width, bar: null }).length, 1);
  }
  assert.deepEqual(barVerdict({ width: 1024, bar: null }), []);
  assert.deepEqual(barVerdict({ width: 1280, bar: null }), []);
  assert.equal(barVerdict({ width: 360, bar: null }).length, 1);
  assert.equal(barVerdict({ width: 1024, bar: ok }).length, 1);
  assert.equal(barVerdict({ width: 1280, bar: ok }).length, 1);
});

test("bottom nav gate: the glass, the capsule and where it floats, with and without an inset", () => {
  const one = (over, re) => { const p = barVerdict({ width: 360, bar: { ...ok, ...over } }); assert.equal(p.length, 1, JSON.stringify(over)); assert.match(p[0], re); };
  one({ bg: "rgb(10, 10, 11)" }, /background/);
  one({ blur: "none" }, /blur/);
  one({ radius: 10 }, /capsule/);
  one({ height: 90 }, /90px tall/);
  one({ bottomGap: 0 }, /floats 0px/);
  one({ left: 0 }, /side gaps/);
  one({ tabs: [90, 60, 60, 60, 60] }, /five equal/);
  one({ tabs: [40, 40, 40, 40, 40] }, /48\+/);
  one({ gutterHit: "the dock" }, /gutter/);
  assert.deepEqual(barVerdict({ width: 360, inset: 34, bar: { ...ok, top: 700, bottomGap: 44, lastBottom: 680 } }), [], "the inset lifts it, 10 + 34");
  assert.match(barVerdict({ width: 360, inset: 34, bar: { ...ok, height: 90, top: 700, lastBottom: 680 } }).join(), /90px tall/, "an inset padded INTO the dock fails");
});

test("header gate: glass on the layer behind, never on the header itself", () => {
  const good = { ownBlur: "none", layerBlur: "blur(12px) saturate(1.4)", layerBg: BAR.bg };
  assert.deepEqual(headerVerdict(good), []);
  assert.match(headerVerdict({ ...good, ownBlur: "blur(12px)" })[0], /::before/);
  assert.equal(headerVerdict({ ...good, layerBlur: "none" }).length, 1);
  assert.equal(headerVerdict({ ...good, layerBg: "rgb(0, 0, 0)" }).length, 1);
  assert.equal(headerVerdict(null).length, 1);
});

test("bottom nav gate: content under the bar and double padding both fail; a short page does not", () => {
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 750 } })[0], /under the bottom nav/);
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 600 } })[0], /dead space/);
  assert.deepEqual(barVerdict({ width: 360, bar: { ...ok, lastBottom: 670 } }), [], "64px of air is the cap");
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 669 } })[0], /over 64/);
  assert.deepEqual(barVerdict({ width: 360, scrollable: false, bar: { ...ok, lastBottom: 300 } }), [], "a page shorter than the screen has a gap by nature");
});

test("a double pad (row + float) fails on /perp and /markets, at 0px inset", () => {
  assert.deepEqual([...TIGHT_GAP_ROUTES], ["/perp", "/perp pro"]);
  for (const [route, natural] of [["/perp", 10], ["/perp pro", 10], ["/markets", 52]]) { // the gaps the offline gate measures
    const at = (gap) => barVerdict({ width: 360, bar: { ...ok, lastBottom: ok.top - gap }, maxGap: deadGapFor(route) });
    assert.deepEqual(at(natural), [], `${route} as it is passes`);
    assert.match(at(natural + BAR.row + BAR.float)[0], /dead space/, `${route} doubled fails`);
  }
  assert.equal(deadGapFor("/lab"), BAR.maxDeadGap);
  assert.equal(deadGapFor("/proof"), 96, "launcher clearance cap");
  assert.ok(BAR_EXTRA_ROUTES.includes("/portfolio/setting") && BAR_EXTRA_ROUTES.includes("/markets"));
});

test("shell gate: one header and one bar, switching together at 1024", () => {
  const nav = { deskHeader: false, sdkBar: false, burger: false, orbOnDock: false };
  assert.deepEqual(shellVerdict({ width: 1023, docked: true, nav }), []);
  assert.deepEqual(shellVerdict({ width: 1024, docked: false, nav: { ...nav, deskHeader: true } }), []);
  assert.match(shellVerdict({ width: 1023, docked: true, nav: { ...nav, deskHeader: true } })[0], /under the desktop header/);
  assert.match(shellVerdict({ width: 1024, docked: false, nav }).join(), /its cut moved/);
  assert.match(shellVerdict({ width: 820, docked: true, nav: { ...nav, sdkBar: true } }).join(), /own bottom bar/);
  assert.match(shellVerdict({ width: 820, docked: true, nav: { ...nav, burger: true } }).join(), /second Menu button/);
  assert.match(shellVerdict({ width: 768, docked: true, nav: { ...nav, orbOnDock: true } }).join(), /touches the dock/);
});

test("wide pages keep the launcher's room at their foot, but a doubled dock pad still fails", () => {
  assert.equal(deadGapFor("/perp", 820), BAR.tightDeadGap);
  assert.ok(deadGapFor("/proof", 820) >= 113 && deadGapFor("/proof", 820) < 113 + BAR.row + BAR.float);
});

test("Pro on a laptop: a cut column or control is named with its pixels, a missing one is never a pass", () => {
  assert.deepEqual(PRO_LAPTOPS, [1280, 1440]);
  const parts = [["markets list", 8, 78], ["chart", 86, 696], ["order book", 704, 984], ["order form", 1004, 1260], ["Buy", 1004, 1130], ["Sell", 1136, 1260]].map(([name, left, right]) => ({ name, left, right }));
  assert.deepEqual(proDesktopVerdict({ right: 1265, parts }), []);
  const moved = (name, by) => parts.map((p) => (p.name === name ? { ...p, left: p.left + by, right: p.right + by } : p));
  assert.deepEqual(proDesktopVerdict({ right: 1265, parts: moved("Sell", 154) }), ["Sell: cut by 149px on the right"]);
  assert.deepEqual(proDesktopVerdict({ right: 1265, parts: moved("markets list", -20) }), ["markets list: cut by 12px on the left"]);
  assert.deepEqual(proDesktopVerdict({ right: 1265, parts: parts.filter((p) => p.name !== "Buy") }), ["Buy: not on the page"]);
  assert.deepEqual(proDesktopVerdict({ right: 1265, parts: parts.map((p) => (p.name === "chart" ? { ...p, right: p.left } : p)) }), ["chart: has no width"]);
  assert.equal(proDesktopVerdict({ right: 1265 }).length, 6, "nothing drawn = every part missing");
});
