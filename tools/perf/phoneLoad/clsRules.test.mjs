import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { SIMPLE_CONTENT, CLS_BUDGET, RUNS, TARGETS, DATA_HOSTS, clsOf, contentFor, decided, keyOf, median, verdict } from "./clsRules.mjs";

const here = (p) => new URL(p, import.meta.url);

test("the gate holds /perp and /lab (phone, tablet, desktop) and /proof (phone, desktop) under 0.05, by a median of 3", () => {
  assert.equal(CLS_BUDGET, 0.05);
  assert.equal(RUNS, 3);
  assert.deepEqual(TARGETS.map((t) => [t.name, t.route, t.size]), [
    ["/perp phone", "/perp/PERP_ETH_USDC", undefined], ["/perp tablet", "/perp/PERP_ETH_USDC", "820x1180"], ["/perp desktop", "/perp/PERP_ETH_USDC", "1440x900"],
    ["/perp simple phone", "/perp/PERP_ETH_USDC", undefined], ["/perp simple tablet", "/perp/PERP_ETH_USDC", "820x1180"], ["/perp simple desktop", "/perp/PERP_ETH_USDC", "1440x900"],
    ["/proof phone", "/proof", undefined], ["/proof desktop", "/proof", "1440x900"],
    ["/lab phone", "/lab", undefined], ["/lab tablet", "/lab", "820x1180"], ["/lab desktop", "/lab", "1440x900"]]);
  for (const t of TARGETS) assert.ok(contentFor(t.route, t.size, t.simple).length, `${t.name} must name what has to be drawn, or a blank page scores 0`);
  // The phone's tab row isn't on the desktop page, and the cards that used to push the order form down aren't on the phone.
  assert.ok(contentFor("/perp/X").includes(".oui-trading-topTab .oui-tab-trigger") && contentFor("/perp/X", "360x800").includes(".oui-trading-topTab .oui-tab-trigger"));
  assert.ok(contentFor("/perp/X", "820x1180").includes(".oui-trading-topTab .oui-tab-trigger"), "a tablet draws the phone page");
  assert.ok(!contentFor("/perp/X", "1440x900").includes(".oui-trading-topTab .oui-tab-trigger") && contentFor("/perp/X", "1440x900").includes(".oui-assetView"));
  // Simple is only measured where the device picked it, and drawn = its candles, its price and its positions line.
  assert.deepEqual(TARGETS.filter((t) => t.simple).map((t) => t.name), ["/perp simple phone", "/perp simple tablet", "/perp simple desktop"]);
  assert.deepEqual(contentFor("/perp/X", undefined, true), SIMPLE_CONTENT);
  assert.ok(!contentFor("/perp/X").some((q) => SIMPLE_CONTENT.includes(q)));
  assert.deepEqual(contentFor("/proof", "1440x900"), contentFor("/proof"));
  // Drawn = a market row on Boards (the Lab home), a read row on Proof. Both names must still be on the page.
  assert.equal(contentFor("/lab").length, 1);
  assert.ok(fs.readFileSync(here("../../../app/pages/lab/MarketTable.tsx"), "utf8").includes('aria-label="Every market"'));
  assert.ok(fs.readFileSync(here("../../../app/pages/proof/ReadTable.tsx"), "utf8").includes('id="proof-reads-table"'));
});

test("CLS is the worst session window, and a shift right after a tap doesn't count", () => {
  assert.equal(clsOf([]), 0);
  assert.equal(clsOf([{ at: 100, value: 0.5 }, { at: 900, value: 0.25 }]), 0.75, "within 1 s: one window");
  assert.equal(clsOf([{ at: 100, value: 0.5 }, { at: 1101, value: 0.25 }]), 0.5, "more than 1 s apart: two windows");
  assert.equal(clsOf([0, 900, 1800, 2700, 3600, 4500, 5400].map((at) => ({ at, value: 0.125 }))), 0.75, "a window ends at 5 s");
  assert.equal(clsOf([{ at: 1, value: 0.5, hadRecentInput: true }, { at: 2, value: 0.125 }]), 0.125);
});

test("one bad load never fails a page, two do; exactly the budget is over it", () => {
  const v = (...xs) => verdict(xs.map((cls) => ({ cls }))).pass;
  assert.equal(v(0.001, 0.001), true);
  assert.equal(v(0.001, 0.9, 0.001), true);
  assert.equal(v(0.9, 0.001, 0.9), false);
  assert.equal(v(0.05, 0.05), false);
  assert.equal(median([0.9, 0.001, 0.002]), 0.002);
});

test("a load that errored is over budget, never a 0, and one good load alone decides nothing", () => {
  assert.equal(verdict([{ error: "never drew" }, { error: "never drew" }]).pass, false);
  assert.equal(verdict([{ error: "x" }, { cls: 0 }, { cls: 0 }]).pass, true);
  assert.equal(verdict([{ cls: NaN }, { cls: undefined }]).pass, false);
  assert.equal(verdict([]).pass, false);
  assert.equal(verdict([{ cls: 0 }]).pass, false);
});

test("stopping early gives the same answer as all 3 loads", () => {
  for (let n = 0; n < 8; n++) {
    const all = [0, 1, 2].map((i) => (n & (1 << i) ? 0.9 : 0.001)), ran = [];
    for (const s of all) { if (decided(ran)) break; ran.push(s); }
    assert.equal(verdict(ran.map((cls) => ({ cls }))).pass, median(all) < CLS_BUDGET, String(all));
  }
});

test("the recording: public GETs from the two data hosts, each filed under its own key, no account data", () => {
  const { recordedAt, requests } = JSON.parse(zlib.gunzipSync(fs.readFileSync(here("clsFixtures.json.gz"))));
  assert.ok(recordedAt > Date.UTC(2026, 11, 1));
  assert.ok(Object.keys(requests).length >= 10);
  for (const [k, r] of Object.entries(requests)) {
    assert.equal(keyOf(r.url), k);
    assert.ok(DATA_HOSTS.has(new URL(r.url).hostname), r.url);
    assert.doesNotMatch(r.url, /0x[0-9a-f]{40}|sig=|token=/i);
    assert.equal(r.status, 200, r.url);
    assert.ok(r.body.length > 0);
  }
  assert.equal(keyOf("https://og.nexustradinglabs.com/a?t=1&x=2"), keyOf("https://og.nexustradinglabs.com/a?x=2&t=9"), "time parameters are not part of a name");
});

test("CI runs it on the build the 360px job already made, and the gate itself never fetches", () => {
  const yml = fs.readFileSync(here("../../../.github/workflows/viewport-360.yml"), "utf8");
  assert.match(yml, /node tools\/perf\/phoneLoad\/clsGate\.mjs --shots viewport-shots/);
  assert.equal(yml.match(/yarn vite build/g).length, 1, "one build");
  assert.doesNotMatch(yml, /continue-on-error|--record/);
  const src = fs.readFileSync(here("clsGate.mjs"), "utf8");
  assert.doesNotMatch(src.slice(src.indexOf("async function gate()")), /fetch\(/);
  assert.doesNotMatch(fs.readFileSync(here("clsLoad.mjs"), "utf8"), /[^.\w]fetch\(/);
});
