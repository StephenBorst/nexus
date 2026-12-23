// The /lab boot snapshot (borst 2026-12-17): GET /lab/boot's shaper (labBoot.mjs), the fixed layer it draws
// (labBootSnapshot.mjs + bootLayer.mjs), the page Function's gate (seoGate.mjs gateLabPage) and who removes the layer.
// Run: node --test app/lib/labBoot.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickRegime, pickStory, pickStyles, labBootReply, BOOT_PARTS } from "./labBoot.mjs";
import { labBootSnapshotHtml, bootAsOf, LAB_BOOT_LAYER_ID } from "./labBootSnapshot.mjs";
import { withBootLayer, dismissBootLayer, BOOT_LAYER_ATTR, BOOT_LAYER_CAP_S } from "./bootLayer.mjs";
import { gateLabPage } from "./seoGate.mjs";
import { BRAND } from "./brand.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const INDEX = read("../../index.html");

// Shapes the live routes served on 2026-12-17, trimmed.
const REGIME = { v: 2, line: "Regime · BTC 4h UP · Vol NORMAL · Macro CLEAR", note: "A label on the market, not a signal. Not graded.", stale: false, builtAt: 1 };
const sides = (l, s) => [{ name: "Longs", usd: l, tone: "pos" }, { name: "Shorts", usd: s, tone: "neg" }];
const STYLES = [["Session", "+$580"], ["Bounce", "+$125"], ["Washout", "−$260"], ["Breakout", "−$476"], ["Momentum", "−$618"], ["Funding", "−$626"]];
const STORY = { v: 1, title: "This week longs made money, shorts lost.", windows: [{ label: "This week", sides: sides("+$438", "−$1,754") }, { label: "30 days", sides: sides("−$4,352", "+$4,400") }], families: STYLES.map(([name, usd]) => ({ key: name, name, d7: { usd, tone: "pos" } })) };
const TOLD = { title: STORY.title, rows: [["This week", "+$438", "−$1,754"], ["30 days", "−$4,352", "+$4,400"]] };
const BOOT = labBootReply({ regime: { data: pickRegime(200, REGIME) }, story: { data: pickStory(200, STORY) }, styles: { data: pickStyles(200, STORY) } }, Date.UTC(2026, 11, 17, 14, 5));

test("the shaper picks each pre-written line, and nothing it can't read", () => {
  assert.deepEqual(pickRegime(200, REGIME), { line: REGIME.line, note: REGIME.note });
  assert.equal(pickRegime(200, { ...REGIME, stale: true }), null, "a stale regime isn't shown old");
  assert.equal(pickRegime(503, REGIME), null);
  assert.equal(pickRegime(200, { line: "" }), null);
  assert.deepEqual(pickStory(200, STORY), TOLD);
  assert.equal(pickStory(503, STORY), null);
  assert.equal(pickStory(200, { ...STORY, windows: [STORY.windows[0]] }), null, "half a story is unread, never a 0");
});

test("the reply: each part or null, the unread ones named, ~2 KB", () => {
  assert.deepEqual(BOOT.unread, []);
  assert.equal(BOOT.v, 1);
  const size = Buffer.byteLength(JSON.stringify(BOOT));
  assert.ok(size < 2_500, `reply is ${size} B`);
  const part = labBootReply({ regime: { unread: true }, story: { data: TOLD } });
  assert.deepEqual(part.unread, ["regime", "styles"]);
  assert.equal(part.regime, null); assert.equal(part.styles, null);
  assert.deepEqual(BOOT_PARTS, ["regime", "story", "styles"]);
});

test("the layer: fixed, opaque, capped at 30 s, text only, no links, no money colours", () => {
  const s = labBootSnapshotHtml(BOOT);
  assert.match(s, new RegExp(`^<div id="${LAB_BOOT_LAYER_ID}" ${BOOT_LAYER_ATTR}=""`));
  assert.match(s, /position:fixed;inset:0;z-index:2147483000/);
  assert.match(s, new RegExp(`background:${BRAND.canvas}`));
  assert.match(s, new RegExp(`animation:${LAB_BOOT_LAYER_ID}-cap 0s linear ${BOOT_LAYER_CAP_S}s forwards`));
  assert.equal(BOOT_LAYER_CAP_S, 30);
  assert.match(s, /\{to\{visibility:hidden\}\}/);
  // No story block (2026-12-22): the boot layer draws no story, regime or styles; those are Proof's.
  for (const x of [STORY.title, "+$438", "−$1,754", "−$4,352", "+$4,400", "Regime · BTC", ...STYLES.map(([n]) => n)]) assert.ok(!s.includes(x), x);
  assert.doesNotMatch(s, /Edge|Lead\b|stage/i, "no stage on the first paint");
  assert.match(s, /Loading the live Lab… · as of 14:05 UTC/);
  assert.doesNotMatch(s, /<a[\s>]|href=|<button|onclick|<script/i, "nothing to tap: the live page decides every action");
  assert.ok(!s.includes(BRAND.win) && !s.includes(BRAND.loss), "no green or red: nothing here is money");
});

test("the layer escapes every served string and draws nothing when nothing read", () => {
  const evil = labBootReply({ story: { data: { ...TOLD, title: `<img src=x onerror="1">` } } });
  const s = labBootSnapshotHtml(evil);
  assert.doesNotMatch(s, /onerror/, "the story is not drawn, escaped or otherwise");
  assert.doesNotMatch(s, /<img/);
  assert.equal(labBootSnapshotHtml(labBootReply({})), null);
  assert.equal(labBootSnapshotHtml(null), null);
  assert.equal(labBootSnapshotHtml({ v: 2, story: TOLD }), null, "an unknown reply version draws nothing");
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
