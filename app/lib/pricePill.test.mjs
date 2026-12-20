// The price-connection pill (app/lib/pricePill.mjs, App.tsx, hooks/useAppResumeReconnect.ts). Source-pinned: the runner
// is plain node, no DOM. Run: node --test app/lib/pricePill.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRICE_PILL_TEXT, PRICE_PILL_MAX_MS, PRICE_PILL_TOP } from "./pricePill.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("App.tsx");
const pill = app.slice(app.indexOf("function AppResumeReconnectPill"), app.indexOf("interface OrderlyContextShape"));
const hook = read("hooks/useAppResumeReconnect.ts");

test("it names the price feed in plain words, never the wallet, and never says Connect", () => {
  assert.equal(PRICE_PILL_TEXT, "Live prices paused · tap to retry");
  assert.match(pill, /\{PRICE_PILL_TEXT\}/);
  const code = pill.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.doesNotMatch(code, /Reconnecting…|\bConnect\b|wallet/, "the wallet's Connect button is its own thing");
});

test("it sits under the header, centred: never over the bell or Connect", () => {
  assert.match(PRICE_PILL_TOP, /\+ 72px\)$/);
  assert.match(pill, /top: PRICE_PILL_TOP/);
  assert.match(pill, /left: "50%"/);
  assert.doesNotMatch(pill, /right: "calc/, "no longer pinned in the top-right corner");
});

test("a tap retries now; after 10 s it becomes the header dot, never just gone; it is a real button in theme colours", () => {
  assert.equal(PRICE_PILL_MAX_MS, 10_000);
  assert.match(pill, /<button\s+type="button"/);
  assert.match(pill, /onClick=\{retry\}/);
  assert.doesNotMatch(pill, /pointerEvents: "none"/, "tappable");
  assert.match(pill, /background: SIGNAL\.watch/, "the caution amber from the theme");
  assert.doesNotMatch(pill, /#[0-9a-fA-F]{3,8}\b/, "no hard-coded colours");
  assert.match(hook, /show\(pausedView\(\{ paused: pub\.pill/, "pill → dot is pausedView's call (priceFeedWatch.mjs)");
  assert.doesNotMatch(hook, /PRICE_PILL_MAX_MS\)/, "no auto-hide timer of its own");
  assert.match(hook, /const retry = \(\) => \{[\s\S]*nudge\([\s\S]*wakeLabFeed\(\);/);
  assert.match(hook, /return \{ isReconnecting: view === "pill", view, retry, dismiss \};/);
  assert.match(hook, /visibleSince\.current = now;[\s\S]*pausedSince\.current = null;/, "a later resume gives the pill its 10 s again");
});

test("the header dot: amber, tappable, beside the bell, only while prices are still paused", () => {
  const dot = read("components/PriceFeedDot.tsx");
  const config = read("utils/config.tsx");
  assert.match(dot, /if \(view !== "dot"\) return null;/);
  assert.match(dot, /<button\s+type="button"/);
  assert.match(dot, /onClick=\{\(\) => retryFeed\(\)\}/);
  assert.match(dot, /aria-label=\{PRICE_DOT_LABEL\}/);
  assert.match(dot, /background: SIGNAL\.watch/);
  assert.doesNotMatch(dot, /#[0-9a-fA-F]{3,8}\b/);
  assert.match(config, /<PriceFeedDot \/>\s*<SignalsNavButton \/>/, "in the header, beside the bell, never over Connect");
});

test("on a phone the pill is in flow, so it pushes content down and never covers the Tools sub-tabs; desktop keeps the fixed pill", () => {
  assert.match(pill, /const inFlow = useIsMobile\(\);/);
  assert.match(pill, /inFlow\s*\? \{ position: "relative" as const \}\s*: \{ position: "fixed" as const, top: PRICE_PILL_TOP/, "desktop keeps the fixed, centred pill");
  assert.match(pill, /return inFlow \? <div style=\{\{ display: "flex", justifyContent: "center"/, "phone: its own row");
  assert.equal(PRICE_PILL_MAX_MS, 10_000, "the pill still shows for 10 s before it becomes the dot");
});
