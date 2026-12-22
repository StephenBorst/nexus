import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROUTES, VIEWPORT, benignConsole, overflowOf, routeVerdict, isLocal, barVerdict, BAR, deadGapFor, TIGHT_GAP_ROUTES, BAR_EXTRA_ROUTES } from "./viewportRules.mjs";

test("the gate checks the 7 swept routes at 360×800", () => {
  assert.deepEqual(VIEWPORT, { width: 360, height: 800 });
  assert.deepEqual(ROUTES, ["/lab", "/proof", "/intel", "/perp", "/token", "/portfolio", "/feed"]);
});

test("every gated route is a real app route", () => {
  const redirects = fs.readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8");
  for (const r of ROUTES) assert.match(redirects, new RegExp(`^${r}\\s`, "m"), `${r} missing from public/_redirects`);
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

test("bottom nav gate: phone needs the bar; 768 and up must not have it", () => {
  const ok = { bg: "rgb(10, 10, 11)", height: 56, top: 744, bottomGap: 0, lastBottom: 720 };
  assert.deepEqual(barVerdict({ width: 360, bar: ok }), []);
  assert.deepEqual(barVerdict({ width: 768, bar: null }), []);
  assert.deepEqual(barVerdict({ width: 1280, bar: null }), []);
  assert.equal(barVerdict({ width: 360, bar: null }).length, 1);
  assert.equal(barVerdict({ width: 768, bar: ok }).length, 1);
  assert.equal(barVerdict({ width: 1280, bar: ok }).length, 1);
});

test("bottom nav gate: colour, height with the inset, docking", () => {
  const ok = { bg: "rgb(10, 10, 11)", height: 56, top: 744, bottomGap: 0, lastBottom: 720 };
  assert.equal(barVerdict({ width: 360, bar: { ...ok, bg: "rgba(10, 10, 11, 0.9)" } }).length, 1, "translucent is not canvas");
  assert.equal(barVerdict({ width: 360, bar: { ...ok, bg: "rgb(0, 0, 0)" } }).length, 1);
  assert.equal(barVerdict({ width: 360, bar: { ...ok, height: 90 } }).length, 1, "90px with no inset is too tall");
  assert.deepEqual(barVerdict({ width: 360, inset: 34, bar: { ...ok, height: 90, top: 710, lastBottom: 690 } }), [], "56 + a 34px inset is fine");
  assert.equal(barVerdict({ width: 360, bar: { ...ok, bottomGap: 34 } }).length, 1, "floating above the edge");
  assert.equal(BAR.bg, "rgb(10, 10, 11)");
});

test("bottom nav gate: content under the bar and double padding both fail; a short page does not", () => {
  const ok = { bg: "rgb(10, 10, 11)", height: 56, top: 744, bottomGap: 0, lastBottom: 720 };
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 760 } })[0], /under the bottom nav/);
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 600 } })[0], /dead space/);
  assert.deepEqual(barVerdict({ width: 360, bar: { ...ok, lastBottom: 680 } }), [], "64px of air is the cap");
  assert.match(barVerdict({ width: 360, bar: { ...ok, lastBottom: 679 } })[0], /over 64/);
  assert.deepEqual(barVerdict({ width: 360, scrollable: false, bar: { ...ok, lastBottom: 300 } }), [], "a page shorter than the screen has a gap by nature");
});

test("a 56px double pad fails on /perp and /markets, at 0px inset", () => {
  assert.deepEqual([...TIGHT_GAP_ROUTES], ["/perp"]);
  for (const [route, natural] of [["/perp", 10], ["/markets", 52]]) { // the gaps the offline gate measures
    const at = (gap) => barVerdict({ width: 360, bar: { bg: BAR.bg, height: 56, top: 744, bottomGap: 0, lastBottom: 744 - gap }, maxGap: deadGapFor(route) });
    assert.deepEqual(at(natural), [], `${route} as it is passes`);
    assert.match(at(natural + 56)[0], /dead space/, `${route} + 56 fails`);
  }
  assert.equal(deadGapFor("/lab"), BAR.maxDeadGap);
  assert.ok(BAR_EXTRA_ROUTES.includes("/portfolio/setting") && BAR_EXTRA_ROUTES.includes("/markets"));
});
