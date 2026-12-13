// Link cards for /proof/timeline, /proof/graveyard and /proof/studies (borst 2026-12-12, studies 2026-12-13; the pattern of the autopsy card in #668): a shared
// link carries the page's own title, description and card, ONE set of tags, and the tab title comes from the same source.
// Run: node --test app/lib/proofLinkCards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROOF_SUBPAGES, ROUTE_META, routeMetaFor, sitemapXml, SITE_TITLE } from "./routeMeta.mjs";
import { gateRoutePage } from "./seoGate.mjs";
import { TIMELINE_LINE } from "./pipelineTimeline.mjs";
import { GRAVEYARD_LINE } from "./graveyard.mjs";
import { STUDIES_LINE } from "./studiesView.mjs";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const PATHS = ["/proof/timeline", "/proof/graveyard", "/proof/studies"];
const NOW = Date.parse("2026-12-12T09:00:00Z");

const APP = `<!doctype html><html><head>
    <title>Nexus Trading Labs</title>
    <meta property="og:title" content="Nexus Trading Labs" />
    <meta property="og:description" content="site blurb" />
    <meta property="og:type" content="website" />
    <meta name="twitter:title" content="Nexus Trading Labs" />
  </head><body><div id="root"></div></body></html>`;
const appRes = (body = APP, status = 200) => async () => new Response(body, { status, headers: { "Content-Type": "text/html", ETag: "x" } });

test("both pages have their own meta: a title with the site suffix, a canonical url, the record card dated by UTC day", () => {
  assert.deepEqual(Object.keys(PROOF_SUBPAGES), PATHS);
  for (const p of PATHS) {
    const m = routeMetaFor(p, NOW);
    assert.equal(m.url, `https://trade.nexustradinglabs.com${p}`);
    assert.ok(m.title.endsWith(` | ${SITE_TITLE}`) && m.title.length <= 75, m.title);
    assert.match(m.image, /og\/record\.png\?v=2026-12-12$/, "X keeps a card by its URL: the link says which day it is");
    assert.equal(m.type, "website");
    assert.equal(routeMetaFor(`${p}/`, NOW).url, m.url, "a trailing slash is the same page");
  }
});

test("plain copy: what the page is, in the page's own words; no claims, no emoji, ’ not '", () => {
  for (const p of PATHS) {
    const { name, description } = PROOF_SUBPAGES[p];
    assert.ok(description.length >= 60 && description.length <= 170, `${p} description ${description.length} chars`);
    assert.doesNotMatch(`${name} ${description}`, /\b(proven|guarantee\w*|best|edge|signal|alpha|moon)\b/i, p);
    assert.doesNotMatch(`${name} ${description}`, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, p);
    assert.doesNotMatch(description, /'/, p);
  }
  // each description says what the page's own first line says (one idea, one source: a sentence from that line)
  assert.ok(TIMELINE_LINE.includes("Every dated change to every registered read:"));
  assert.ok(PROOF_SUBPAGES["/proof/timeline"].description.startsWith("Every dated change to every registered read:"));
  assert.ok(GRAVEYARD_LINE.startsWith("Every read that failed, fell back or was dropped, with the date and the number."));
  assert.ok(PROOF_SUBPAGES["/proof/graveyard"].description.startsWith("Every read that failed, fell back or was dropped, with the date and the number."));
  assert.ok(STUDIES_LINE.startsWith(PROOF_SUBPAGES["/proof/studies"].description));
});

test("the shared gate writes ONE set of tags into the head and keeps the app body", async () => {
  for (const p of PATHS) {
    const res = await gateRoutePage({ pathname: p, loadApp: appRes() });
    assert.equal(res.status, 200);
    const html = await res.text();
    const m = routeMetaFor(p);
    assert.match(html, new RegExp(`<title>${m.headline.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\| Nexus Trading Labs</title>`));
    assert.equal((html.match(/property="og:title"/g) || []).length, 1, "the site tag is replaced, not doubled");
    assert.equal((html.match(/property="og:description"/g) || []).length, 1);
    assert.equal((html.match(/name="twitter:title"/g) || []).length, 1);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://trade\\.nexustradinglabs\\.com${p}" />`));
    assert.match(html, /<div id="root"><\/div>/);
    assert.doesNotMatch(html, /anchored on Arbitrum/i);
  }
});

test("fails open: a non-200 app or HTML without a head comes back untouched", async () => {
  const a = await gateRoutePage({ pathname: "/proof/timeline", loadApp: appRes("oops", 503) });
  assert.equal(a.status, 503);
  const b = await gateRoutePage({ pathname: "/proof/graveyard", loadApp: appRes("no head here") });
  assert.equal(await b.text(), "no head here");
});

test("a Function per page calls the shared gate and fails open; the app route and the indexable header are in place", () => {
  for (const name of ["timeline", "graveyard", "studies"]) {
    const src = read(`functions/proof/${name}.js`);
    assert.match(src, /import \{ gateRoutePage \} from "\.\.\/\.\.\/app\/lib\/seoGate\.mjs";/);
    assert.match(src, /try \{ return await loadApp\(\); \} catch \{ return next\(\); \}/);
    assert.match(read("public/_redirects"), new RegExp(`^/proof/${name}\\s+/\\s+200`, "m"), "an app route");
    assert.doesNotMatch(read("public/_headers"), new RegExp(`^/proof/${name}`, "m"), "not under a noindex header");
  }
});

test("the tab title comes from the same source, and the page adds no second description or og tag", () => {
  const t = read("app/pages/proof/Timeline.tsx");
  const g = read("app/pages/proof/Graveyard.tsx");
  const st = read("app/pages/proof/Studies.tsx");
  assert.match(t, /<PageMeta route="\/proof\/timeline" \/>/);
  assert.match(g, /<PageMeta route="\/proof\/graveyard" \/>/);
  assert.match(st, /<PageMeta route="\/proof\/studies" \/>/);
  assert.doesNotMatch(`${t}\n${g}\n${st}`, /<PageMeta title=/, "a title-only PageMeta would add a second og:title under the Function's");
});

test("not in the sitemap or ROUTE_META: they are sub-pages of /proof, like the paper run and autopsy pages", () => {
  for (const p of PATHS) {
    assert.equal(p in ROUTE_META, false);
    assert.equal(sitemapXml().includes(`<loc>https://trade.nexustradinglabs.com${p}</loc>`), false);
  }
});
