// Share previews for /proof and a read's autopsy (borst 2026-12-11, before the first FAIL-day post goes on X): honest words,
// one set of OG / Twitter tags, a real dark card at 1200x630, and no claim ahead of the grade.
// Run: node --test app/lib/shareMeta.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { routeMetaFor, ROUTE_META, dailyImage, DEFAULT_IMAGE } from "./routeMeta.mjs";
import { injectCallMeta } from "./callPageMeta.mjs";
import { autopsyMeta, gateAutopsyPage, paperRunMeta } from "./seoGate.mjs";
import { AUTOPSY_NOTE } from "./autopsy.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const NOW = Date.parse("2026-12-11T18:00:00Z");

const metaTags = (html) => [...html.matchAll(/<meta\s+(?:property|name)="((?:og|twitter):[^"]+|description)"\s+content="([^"]*)"/g)].map((m) => [m[1], m[2]]);

test("index.html: ONE set of OG + Twitter tags, plain words, and no claim the app can't back", () => {
  const html = read("index.html");
  const tags = metaTags(html);
  for (const k of ["og:title", "og:description", "og:image", "og:url", "og:type", "twitter:card", "twitter:title", "twitter:description", "twitter:image"]) {
    assert.equal(tags.filter(([n]) => n === k).length, 1, `${k} appears exactly once`);
  }
  assert.equal(tags.find(([n]) => n === "twitter:card")[1], "summary_large_image");
  // On-chain anchoring is OFF (CLAUDE.md, borst 2026-11-26): no share preview may say the ledger is anchored.
  for (const [n, v] of tags) assert.doesNotMatch(v, /anchor/i, `${n}: "${v}"`);
  assert.equal(tags.find(([n]) => n === "og:description")[1], "Perp and spot trading terminal with an open public paper Lab. Raw trade records, no hype.");
  assert.equal(tags.find(([n]) => n === "og:description")[1], tags.find(([n]) => n === "twitter:description")[1], "og and twitter say the same thing");
});

test("the default card is a real dark 1200x630 PNG in public/, never a favicon or a missing path", () => {
  const url = new URL(read("index.html").match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(url.origin, "https://trade.nexustradinglabs.com");
  const file = `public${url.pathname}`;
  assert.ok(existsSync(new URL(file, root)), `${file} exists`);
  const b = readFileSync(new URL(file, root));
  assert.equal(b.subarray(1, 4).toString(), "PNG");
  assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [1200, 630]);
  assert.ok(b.length > 20_000, "not a tiny icon");
  assert.equal(DEFAULT_IMAGE.split("?")[0], url.origin + url.pathname, "index.html and routeMeta.mjs name the same default card");
});

test("app/App.tsx's Helmet emits no OG / Twitter tags; the route's PageMeta adds only the tab title where a Function wrote the head", () => {
  const app = read("app/App.tsx");
  const helmet = app.slice(app.indexOf("<Helmet>"), app.indexOf("</Helmet>"));
  assert.ok(helmet.length > 20);
  assert.doesNotMatch(helmet, /og:|twitter:|name="description"/, "no tags that index.html or a Function already write");
  const pm = read("app/components/PageMeta.tsx");
  assert.match(pm, /if \(rm\) description = undefined;/, "route mode never re-adds description / og:description");
  assert.match(pm, /\{!rm && <meta property="og:title"/, "route mode never re-adds og:title");
  assert.doesNotMatch(pm, /twitter:/);
  assert.match(pm, /const full = rm \? rm\.title : generatePageTitle\(title \|\| ""\);/);
});

test("/proof: plain, honest copy; today's record card; no stale 'retired' wording (nothing retires)", () => {
  const m = routeMetaFor("/proof", NOW);
  assert.equal(m.title, "Proof — Nexus Trading Labs");
  assert.doesNotMatch(m.description, /retired|proven|edge|guarantee|anchor/i);
  assert.match(m.description, /The losing ones stay up\./);
  assert.equal(m.image, "https://og.nexustradinglabs.com/og/record.png?v=2026-12-11");
  assert.equal(routeMetaFor("/proof", NOW + 86_400_000).image, "https://og.nexustradinglabs.com/og/record.png?v=2026-12-12", "a new UTC day is a new URL");
  assert.equal(routeMetaFor("/feed", NOW).image, DEFAULT_IMAGE, "a card that doesn't change keeps its URL");
  assert.equal(dailyImage("https://x.test/a.png?s=1", NOW), "https://x.test/a.png?s=1&v=2026-12-11");
  assert.ok(ROUTE_META["/proof"].dailyImage);
  const html = injectCallMeta('<html><head><title>x</title></head><body></body></html>', m);
  const tags = metaTags(html);
  assert.equal(tags.find(([n]) => n === "og:image")[1], tags.find(([n]) => n === "twitter:image")[1], "one card for og and twitter");
  assert.equal(tags.find(([n]) => n === "twitter:card")[1], "summary_large_image");
});

test("a read's paper run link card carries today's record card too", () => {
  const meta = paperRunMeta("btc_lead_lag", { axis: "btc_lead_lag", count: 5, target: 30, tally: { win: 2, loss: 3 } }, NOW);
  assert.equal(meta.image, "https://og.nexustradinglabs.com/og/record.png?v=2026-12-11");
  assert.match(meta.description, /settled on public price\. No dollar P&L until the sample is complete\./);
});

const ok = { status: 200, body: { autopsy: { name: "Level reclaim", verdict: "FAIL", trades: 30, recordedAt: Date.parse("2026-12-10T12:00:00Z"), splits: [], title: "Level reclaim: its autopsy" } } };

test("autopsyMeta: the recorded verdict as a fact + 'a description, not a result'; nothing else", () => {
  const m = autopsyMeta("level_reclaim", ok, NOW);
  assert.equal(m.url, "https://trade.nexustradinglabs.com/proof/paper/level_reclaim/autopsy");
  assert.equal(m.title, "Level reclaim: its autopsy | Nexus Trading Labs");
  assert.match(m.description, /^Level reclaim: 30 paper trades · failed · recorded Dec 10\. /);
  assert.ok(m.description.endsWith(AUTOPSY_NOTE), "the page's own note, word for word");
  assert.ok(m.title.length <= 75 && m.description.length >= 60 && m.description.length <= 220, `${m.title.length} / ${m.description.length}`);
  assert.doesNotMatch(`${m.title} ${m.description}`, /\b(proven|guarantee\w*|edge|alpha|signal)\b/i);
  assert.match(m.image, /og\/record\.png\?v=2026-12-11$/);
  assert.equal(m.type, "website");
  assert.equal(autopsyMeta("x", { status: 404, body: { error: "no_autopsy" } }), null, "no autopsy yet = no card");
  assert.equal(autopsyMeta("x", { status: 503, body: null }), null, "unread = no card");
  assert.equal(autopsyMeta("x", null), null);
});

const APP = `<!doctype html><html><head><title>Nexus Trading Labs</title>
    <meta property="og:title" content="Nexus Trading Labs" />
    <meta name="twitter:image" content="https://trade.nexustradinglabs.com/embed-mini.png" />
  </head><body><div id="root"></div></body></html>`;
const appRes = (status = 200) => async () => new Response(APP, { status, headers: { "Content-Type": "text/html", ETag: "x" } });
const lab = (status, body) => async () => new Response(JSON.stringify(body), { status });

test("gateAutopsyPage: its own head once; 404 / 400 = real 404 + noindex; everything else fails open", async () => {
  const res = await gateAutopsyPage({ axis: "level_reclaim", loadApp: appRes(), fetchImpl: lab(200, ok.body), now: NOW });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal((html.match(/property="og:title"/g) || []).length, 1, "the site tag is replaced, not doubled");
  assert.match(html, /<title>Level reclaim: its autopsy \| Nexus Trading Labs<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/trade\.nexustradinglabs\.com\/proof\/paper\/level_reclaim\/autopsy"/);
  assert.match(html, /<div id="root"><\/div>/, "same app body");

  const none = await gateAutopsyPage({ axis: "level_reclaim", loadApp: appRes(), fetchImpl: lab(404, { error: "no_autopsy" }), now: NOW });
  assert.equal(none.status, 404);
  assert.match(none.headers.get("X-Robots-Tag") || "", /noindex/);
  assert.equal((await gateAutopsyPage({ axis: "", loadApp: appRes(), fetchImpl: lab(200, ok.body) })).status, 404);
  assert.equal((await gateAutopsyPage({ axis: "x".repeat(65), loadApp: appRes(), fetchImpl: lab(200, ok.body) })).status, 404);
  assert.equal((await gateAutopsyPage({ axis: "a", loadApp: appRes(), fetchImpl: lab(400, {}) })).status, 404);

  for (const f of [lab(503, {}), lab(405, {}), async () => { throw new Error("down"); }, lab(200, { autopsy: null })]) {
    const r = await gateAutopsyPage({ axis: "level_reclaim", loadApp: appRes(), fetchImpl: f, now: NOW });
    assert.equal(r.status, 200, "fail open");
    assert.equal(await r.text(), APP, "the page exactly as before");
  }
});

test("the autopsy Function: the shared gate, GET only, fails open", () => {
  const f = "functions/proof/paper/[axis]/autopsy.js";
  assert.ok(existsSync(new URL(f, root)), f);
  const src = read(f);
  assert.match(src, /import \{ gateAutopsyPage \} from "\.\.\/\.\.\/\.\.\/\.\.\/app\/lib\/seoGate\.mjs";/);
  assert.match(src, /request\.method !== "GET" && request\.method !== "HEAD"\) return next\(\)/);
  assert.match(src, /try \{ return await loadApp\(\); \} catch \{ return next\(\); \}/);
  assert.match(read("public/_redirects"), /^\/proof\/paper\/:axis\/autopsy\s+\/\s+200/m, "an app route");
});
