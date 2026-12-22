// The /lab boot snapshot (borst 2026-12-17): GET /lab/boot's shaper (labBoot.mjs), the fixed layer it draws
// (labBootSnapshot.mjs + bootLayer.mjs), the page Function's gate (seoGate.mjs gateLabPage) and who removes the layer.
// Run: node --test app/lib/labBoot.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickRegime, pickStory, pickActive, labBootReply, BOOT_PARTS, BOOT_GROUPS_MAX } from "./labBoot.mjs";
import { labBootSnapshotHtml, activeHead, bootAsOf, LAB_BOOT_LAYER_ID } from "./labBootSnapshot.mjs";
import { withBootLayer, dismissBootLayer, BOOT_LAYER_ATTR, BOOT_LAYER_CAP_S } from "./bootLayer.mjs";
import { gateLabPage } from "./seoGate.mjs";
import { BRAND } from "./brand.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const INDEX = read("../../index.html");

// Shapes the live routes served on 2026-12-17, trimmed.
const REGIME = { v: 2, line: "Regime · BTC 4h UP · Vol NORMAL · Macro CLEAR", note: "A label on the market, not a signal. Not graded.", stale: false, builtAt: 1 };
const sides = (l, s) => [{ name: "Longs", usd: l, tone: "pos" }, { name: "Shorts", usd: s, tone: "neg" }];
const STORY = { v: 1, title: "This week longs made money, shorts lost.", windows: [{ label: "This week", sides: sides("+$438", "−$1,754") }, { label: "30 days", sides: sides("−$4,352", "+$4,400") }], families: Array(200).fill({ x: 1 }) };
const TOLD = { title: STORY.title, rows: [["This week", "+$438", "−$1,754"], ["30 days", "−$4,352", "+$4,400"]] };
const group = (coin, i) => ({ key: `g:${coin}`, coin, asset: coin, sub: "7 reads", reads: `${i} long · 1 short`, stage: "Edge · 6 open", detail: "Open bets 3.7× traded", idx: [i] });
const COINS = ["BTC", "HYPE", "ETH", "SOL", "ARB", "DOGE", "AVAX", "LINK"];
const TABLE = { hero: { defaultView: "active", views: [
  { id: "active", label: "Active", count: 39, groupCount: 11, empty: "No paper trade open, or closed in the last 24h, on any market right now.", groups: COINS.map(group) },
  { id: "all", label: "All 53", count: 53, groupCount: 25, groups: [] },
] }, inspect: { BTC: { raw: Array(50).fill(1) } } };
const BOOT = labBootReply({ regime: { data: pickRegime(200, REGIME) }, story: { data: pickStory(200, STORY) }, active: { data: pickActive(200, TABLE) } }, Date.UTC(2026, 11, 17, 14, 5));

test("the shaper picks each pre-written line, and nothing it can't read", () => {
  assert.deepEqual(pickRegime(200, REGIME), { line: REGIME.line, note: REGIME.note });
  assert.equal(pickRegime(200, { ...REGIME, stale: true }), null, "a stale regime isn't shown old");
  assert.equal(pickRegime(503, REGIME), null);
  assert.equal(pickRegime(200, { line: "" }), null);
  assert.deepEqual(pickStory(200, STORY), TOLD);
  assert.equal(pickStory(503, STORY), null);
  assert.equal(pickStory(200, { ...STORY, windows: [STORY.windows[0]] }), null, "half a story is unread, never a 0");
  const a = pickActive(200, TABLE);
  assert.equal(a.count, 39); assert.equal(a.groupCount, 11); assert.equal(a.groups.length, BOOT_GROUPS_MAX);
  assert.deepEqual(a.groups[0], { coin: "BTC", reads: "0 long · 1 short", stage: "Edge · 6 open" });
  assert.equal(pickActive(200, { hero: { views: [{ id: "all", count: 1, groupCount: 1 }] } }), null);
  assert.equal(pickActive(200, { hero: { views: [{ id: "active", count: "39" }] } }), null);
  assert.equal(pickActive(500, TABLE), null);
});

test("the reply: each part or null, the unread ones named, ~2 KB", () => {
  assert.deepEqual(BOOT.unread, []);
  assert.equal(BOOT.v, 1);
  const size = Buffer.byteLength(JSON.stringify(BOOT));
  assert.ok(size < 2_500, `reply is ${size} B`);
  const part = labBootReply({ regime: { unread: true }, story: { data: TOLD } });
  assert.deepEqual(part.unread, ["regime", "active"]);
  assert.equal(part.regime, null); assert.equal(part.active, null);
  assert.deepEqual(BOOT_PARTS, ["regime", "story", "active"]);
});

test("the layer: fixed, opaque, capped at 30 s, text only, no links, no money colours", () => {
  const s = labBootSnapshotHtml(BOOT);
  assert.match(s, new RegExp(`^<div id="${LAB_BOOT_LAYER_ID}" ${BOOT_LAYER_ATTR}=""`));
  assert.match(s, /position:fixed;inset:0;z-index:2147483000/);
  assert.match(s, new RegExp(`background:${BRAND.canvas}`));
  assert.match(s, new RegExp(`animation:${LAB_BOOT_LAYER_ID}-cap 0s linear ${BOOT_LAYER_CAP_S}s forwards`));
  assert.equal(BOOT_LAYER_CAP_S, 30);
  assert.match(s, /\{to\{visibility:hidden\}\}/);
  assert.match(s, /Regime · BTC 4h UP · Vol NORMAL · Macro CLEAR/);
  for (const x of [STORY.title, "+$438", "−$1,754", "−$4,352", "+$4,400"]) assert.ok(s.includes(x), x);
  assert.match(s, /Active · 11 coins/);
  assert.match(s, /\+ 5 more coins/);
  assert.match(s, /Loading the live Lab… · as of 14:05 UTC/);
  assert.doesNotMatch(s, /<a[\s>]|href=|<button|onclick|<script/i, "nothing to tap: the live page decides every action");
  assert.ok(!s.includes(BRAND.win) && !s.includes(BRAND.loss), "no green or red: nothing here is money");
});

test("the layer escapes every served string and draws nothing when nothing read", () => {
  const evil = labBootReply({ story: { data: { ...TOLD, title: `<img src=x onerror="1">` } } });
  const s = labBootSnapshotHtml(evil);
  assert.match(s, /&lt;img src=x onerror=&quot;1&quot;&gt;/);
  assert.doesNotMatch(s, /<img/);
  assert.equal(labBootSnapshotHtml(labBootReply({})), null);
  assert.equal(labBootSnapshotHtml(null), null);
  assert.equal(labBootSnapshotHtml({ v: 2, story: TOLD }), null, "an unknown reply version draws nothing");
  assert.equal(activeHead({ label: "Active", count: 0, groupCount: 0, empty: "Nothing open." }), "Nothing open.");
  assert.equal(activeHead({ label: "Active", count: 3, groupCount: 1 }), "Active · 1 coin");
  assert.equal(bootAsOf(NaN), "");
});

test("withBootLayer: before #root, the boot screen inside #root left as it is", () => {
  const layer = labBootSnapshotHtml(BOOT);
  const out = withBootLayer(INDEX, layer);
  assert.ok(out.indexOf(layer) >= 0 && out.indexOf(layer) < out.indexOf('<div id="root">'));
  assert.match(out, /<div id="root">\s*<div class="nx-boot"/, "React's root is untouched: nothing to hydrate, nothing to mismatch");
  assert.equal(withBootLayer("<html><body>no root</body></html>", layer), "<html><body>no root</body></html>");
  assert.equal(withBootLayer(INDEX, null), INDEX);
});

test("dismissBootLayer removes every layer, a no-op without one or without a document", () => {
  const removed = [];
  const el = (id) => ({ remove: () => removed.push(id) });
  const doc = { querySelectorAll: (sel) => { assert.equal(sel, `[${BOOT_LAYER_ATTR}]`); return [el("a"), el("b")]; } };
  assert.equal(dismissBootLayer(doc), 2);
  assert.deepEqual(removed, ["a", "b"]);
  assert.equal(dismissBootLayer({ querySelectorAll: () => [] }), 0);
  assert.equal(dismissBootLayer(null), 0);
  assert.equal(dismissBootLayer({ querySelectorAll: () => { throw new Error("x"); } }), 0);
});

const app = (html = INDEX, status = 200) => async () => new Response(html, { status, headers: { "Content-Type": "text/html" } });
const serving = (body, status = 200) => { const calls = []; return { calls, fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); } }; };

test("gateLabPage: meta + the layer from GET /lab/boot, cached at the edge, 2.5 s budget", async () => {
  const f = serving(BOOT);
  const res = await gateLabPage({ pathname: "/lab", loadApp: app(), fetchImpl: f.fetchImpl });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(f.calls[0].url, "https://og.nexustradinglabs.com/lab/boot");
  assert.deepEqual(f.calls[0].init.cf, { cacheTtl: 60, cacheEverything: true });
  assert.ok(f.calls[0].init.signal, "bounded by a timeout");
  assert.match(html, new RegExp(`<div id="${LAB_BOOT_LAYER_ID}"`));
  assert.match(html, /class="nx-boot-sub"/, "the boot screen stays under the layer");
  assert.match(html, /<title>[^<]*Lab[^<]*<\/title>/);
  assert.equal(res.headers.get("Cache-Control"), "no-cache");
});

test("gateLabPage fails open: dead, slow, odd or empty = the page as gateRoutePage serves it", async () => {
  for (const fetchImpl of [
    async () => { throw new Error("down"); },
    // slow: a good reply that lands after the budget (the abort wins)
    async (_u, init) => new Promise((res, rej) => {
      const t = setTimeout(() => res(new Response(JSON.stringify(BOOT), { status: 200 })), 300);
      init.signal.addEventListener("abort", () => { clearTimeout(t); rej(new Error("timeout")); });
    }),
    async () => new Response("oops", { status: 500 }),
    async () => new Response("not json", { status: 200 }),
    async () => new Response(JSON.stringify(labBootReply({})), { status: 200 }),
  ]) {
    const res = await gateLabPage({ pathname: "/lab", loadApp: app(), fetchImpl, timeoutMs: 20 });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.doesNotMatch(html, new RegExp(LAB_BOOT_LAYER_ID));
    assert.match(html, /class="nx-boot-sub"/);
    assert.match(html, /<title>[^<]*Lab/);
  }
  const notFound = await gateLabPage({ pathname: "/lab", loadApp: app(INDEX, 404), fetchImpl: serving(BOOT).fetchImpl });
  assert.equal(notFound.status, 404);
});

test("wiring: /lab's Function uses gateLabPage; the Lab, the crash screen and onboarding remove the layer; /proof untouched", () => {
  assert.match(read("../../functions/lab/index.js"), /gateLabPage\(/);
  assert.match(read("../../functions/proof/index.js"), /gateProofPage\(/);
  for (const f of ["../pages/lab/index.tsx", "../components/ErrorBoundary.tsx", "../components/OnboardingModal.jsx"]) {
    assert.match(read(f), /useLayoutEffect\(\(\) => \{ dismissBootLayer\(\); \}, \[\]\)/, f);
  }
  for (const f of ["../main.tsx", "../App.tsx"]) assert.doesNotMatch(read(f), /bootLayer/, `${f}: the layer needs nothing from the app shell`);
});
