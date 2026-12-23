// Link cards for /feed/x/:handle and /feed?board=x (borst 2026-12-19): verified, unverified, unread bindings, nothing
// imported, and every failure path (non-2xx, timeout, thrown fetch, bad JSON) → the plain card, never a 404 or a 500.
// Run: node --test app/lib/xHandleMeta.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { xHandleMeta, xBoardMeta, statsLine, FALLBACK_DESCRIPTION, GRADED_FROM_NEXUS, X_BOARD_TITLE } from "./xHandleMeta.mjs";
import { gateXHandlePage, gateFeedPage, LAB_API } from "./seoGate.mjs";
import { UNVERIFIED_LABEL } from "./xHandle.mjs";

const APP = `<!doctype html><html><head>
    <title>Nexus Trading Labs</title>
    <meta name="description" content="site blurb" />
    <meta property="og:title" content="Nexus Trading Labs" />
    <meta property="og:description" content="site blurb" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Nexus Trading Labs" />
  </head><body><div id="root"></div></body></html>`;
const appRes = () => async () => new Response(APP, { status: 200, headers: { "Content-Type": "text/html", ETag: "x" } });
const jsonRes = (body, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const tag = (html, attr, name) => {
  const all = [...html.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`, "g"))].map((m) => m[1]);
  assert.equal(all.length, 1, `exactly one ${name}`);
  return all[0];
};
const unesc = (s) => s.replace(/&quot;/g, "\"").replace(/&amp;/g, "&");

const VERIFIED = {
  handle: "kai", display: "Kai", importers: 3, verifiedUnread: false,
  stats: { total: 20, closed: 15, wins: 9, winRate: 0.6, netR: 4.1 },
  author: { total: 14, closed: 12, wins: 7, winRate: 7 / 12, netR: 3.4 },
  verified: { wallet: "0x" + "a".repeat(40), at: 1, via: "bio" },
};
const UNVERIFIED = { ...VERIFIED, verified: null, author: null, label: UNVERIFIED_LABEL };
const EMPTY = { handle: "nobody", display: "nobody", importers: 0, verifiedUnread: false, stats: { total: 0, closed: 0, winRate: null, netR: null }, author: null, verified: null };

test("verified: title + the verified wallet's OWN slice, never the community record", () => {
  const m = xHandleMeta("@kai", VERIFIED);
  assert.equal(m.headline, "@Kai · Verified on Nexus");
  assert.equal(m.title, "@Kai · Verified on Nexus | Nexus Trading Labs");
  assert.equal(m.description, `12 closed · 58% win · +3.40R Net R, on the calls @Kai’s verified wallet posted. ${GRADED_FROM_NEXUS}`);
  assert.doesNotMatch(m.description, /15 closed|4\.10/, "the community numbers never ride a verified card");
  assert.equal(m.url, "https://trade.nexustradinglabs.com/feed/x/kai");
});

test("verified with no closed call: no win % or Net R invented", () => {
  const m = xHandleMeta("kai", { ...VERIFIED, author: { total: 2, closed: 0, winRate: null, netR: null } });
  assert.match(m.description, /^No closed calls yet, on the calls @Kai’s verified wallet posted\./);
  assert.equal(statsLine({ closed: 3, winRate: 0, netR: -3 }), "3 closed · 0% win · −3.00R Net R");
});

test("unverified: labelled in the title AND the description; community counts named as imports", () => {
  const m = xHandleMeta("Kai", UNVERIFIED);
  assert.equal(m.headline, "@Kai · Community-imported on Nexus");
  assert.match(m.description, /^Unverified: @Kai hasn’t claimed this record\. 20 imported calls · 15 closed · 60% win · \+4\.10R Net R\. Imported by 3 wallets\./);
  assert.ok(m.description.endsWith(GRADED_FROM_NEXUS));
  assert.doesNotMatch(`${m.title} ${m.description}`, /Verified/);
});

test("bindings unread: neither verified nor 'community-imported' is claimed", () => {
  const m = xHandleMeta("kai", { ...VERIFIED, verifiedUnread: true });
  assert.equal(m.headline, "@Kai on Nexus");
  assert.match(m.description, /^Verification couldn’t be read; shown as unverified\. 20 imported calls/);
});

test("nothing imported, a miss or junk = the plain card, no numbers", () => {
  for (const reply of [EMPTY, null, {}, { error: "records_unread" }, "x", { stats: null }]) {
    const m = xHandleMeta("%40nobody", reply);
    assert.equal(m.headline, "@nobody on Nexus");
    assert.equal(m.description, FALLBACK_DESCRIPTION);
    assert.doesNotMatch(m.description, /\d/);
  }
  assert.match(FALLBACK_DESCRIPTION, /posted on Nexus, never from the X post’s time/, "never 'from post time' alone: that reads as the X post");
});

test("not a handle (reserved, too long, a path) = null: the page is served as it came", () => {
  for (const h of ["home", "a".repeat(16), "foo.bar", "", "%E0%A4%A"]) assert.equal(xHandleMeta(h, VERIFIED), null, h);
});

test("the display name only comes from a reply for the SAME handle", () => {
  assert.equal(xHandleMeta("kai", { ...UNVERIFIED, display: "<script>" }).headline, "@kai · Community-imported on Nexus");
  assert.equal(xHandleMeta("kai", { ...UNVERIFIED, display: "Someone" }).headline, "@kai · Community-imported on Nexus");
});

test("board: ?board=x only; the same words with or without a leaderboard reply", () => {
  const m = xBoardMeta("?board=x&foo=1");
  assert.equal(m.headline, X_BOARD_TITLE);
  assert.equal(m.title, "Verified X Leaderboard · Nexus | Nexus Trading Labs");
  assert.match(m.description, /Only X handles whose owner proved control of the account are ranked, each by the Net R/);
  assert.match(m.description, /posted on Nexus/);
  assert.equal(m.url, "https://trade.nexustradinglabs.com/feed?board=x");
  for (const s of ["", "?board=callers", "?board=X", "?x=@kai"]) assert.equal(xBoardMeta(s), null, s);
  assert.match(m.image, /embed-mini\.png/, "no reply = the site card");
});

test("copy: no claims, no emoji, ’ not '", () => {
  const all = [xHandleMeta("kai", VERIFIED), xHandleMeta("kai", UNVERIFIED), xHandleMeta("kai", null), xBoardMeta("?board=x")];
  for (const m of all) {
    const t = `${m.title} ${m.description}`;
    assert.doesNotMatch(t, /\b(proven|guarantee\w*|edge|alpha|onchain|on-chain)\b/i, t);
    assert.doesNotMatch(t, /'/, t);
    assert.ok(m.description.length <= 260, `${m.description.length}: ${m.description}`);
  }
});

test("gate: verified reply → one set of tags in the head, 200, the app body kept, edge-cached lookup", async () => {
  let asked = null;
  const fetchImpl = async (url, opts) => { asked = { url, opts }; return jsonRes(VERIFIED)(); };
  const res = await gateXHandlePage({ handle: "@Kai", loadApp: appRes(), fetchImpl });
  assert.equal(asked.url, `${LAB_API}/x/handle/kai`);
  assert.equal(asked.opts.cf.cacheTtl, 60);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-cache");
  const html = await res.text();
  assert.equal(unesc(tag(html, "property", "og:title")), "@Kai · Verified on Nexus | Nexus Trading Labs");
  assert.equal(unesc(tag(html, "name", "twitter:title")), "@Kai · Verified on Nexus | Nexus Trading Labs");
  assert.match(unesc(tag(html, "name", "twitter:description")), /^12 closed · 58% win/);
  assert.equal(tag(html, "name", "twitter:card"), "summary_large_image");
  assert.ok(html.includes('<div id="root"></div>'));
});

test("gate: unverified + empty replies", async () => {
  let html = await (await gateXHandlePage({ handle: "kai", loadApp: appRes(), fetchImpl: jsonRes(UNVERIFIED) })).text();
  assert.match(unesc(tag(html, "property", "og:description")), /^Unverified: @Kai/);
  html = await (await gateXHandlePage({ handle: "nobody", loadApp: appRes(), fetchImpl: jsonRes(EMPTY) })).text();
  assert.equal(unesc(tag(html, "property", "og:title")), "@nobody on Nexus | Nexus Trading Labs");
});

test("gate: 4xx / 5xx / 429 / timeout / thrown fetch / bad JSON → the plain card, status 200, never a throw", async () => {
  const fails = [
    jsonRes({ error: "records_unread" }, 503),
    jsonRes({ error: "rate_limited" }, 429),
    jsonRes({ error: "bad_handle" }, 400),
    async () => { throw new Error("network"); },
    async () => new Response("<html>not json", { status: 200 }),
    // A reply that never comes (AbortSignal.timeout's timer doesn't hold the loop open, so this one does).
    (_u, { signal }) => new Promise((_, rej) => { const keep = setTimeout(() => {}, 5000); signal.addEventListener("abort", () => { clearTimeout(keep); rej(signal.reason); }); }),
  ];
  for (const fetchImpl of fails) {
    const res = await gateXHandlePage({ handle: "kai", loadApp: appRes(), fetchImpl, timeoutMs: 20 });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.equal(unesc(tag(html, "property", "og:title")), "@kai on Nexus | Nexus Trading Labs");
    assert.equal(unesc(tag(html, "property", "og:description")), FALLBACK_DESCRIPTION);
  }
});

test("gate: a non-handle path asks nothing and serves the app as it came", async () => {
  let called = false;
  const res = await gateXHandlePage({ handle: "home", loadApp: appRes(), fetchImpl: async () => { called = true; } });
  assert.equal(called, false);
  assert.equal(await res.text(), APP);
});

test("feed gate: ?board=x gets the board card; plain /feed keeps the route's own", async () => {
  let html = await (await gateFeedPage({ pathname: "/feed", search: "?board=x", loadApp: appRes(), fetchImpl: jsonRes({ ranked: [], unranked: [], min: 5 }) })).text();
  assert.equal(unesc(tag(html, "property", "og:title")), "Verified X Leaderboard · Nexus | Nexus Trading Labs");
  let asked = false;
  html = await (await gateFeedPage({ pathname: "/feed", search: "", loadApp: appRes(), fetchImpl: async () => { asked = true; } })).text();
  assert.equal(asked, false, "plain /feed asks nothing");
  assert.match(unesc(tag(html, "property", "og:title")), /^Feed: traders’ calls, on the record/);
});

test("the Functions are wired: /feed passes its search, /feed/x/[handle] calls the handle gate", () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  assert.match(read("functions/feed/index.js"), /gateFeedPage\(\{ pathname: u\.pathname, search: u\.search, loadApp \}\)/);
  assert.match(read("functions/feed/x/[handle].js"), /gateXHandlePage\(\{ handle: params\.handle, loadApp \}\)/);
});

test("gate: a record with calls points og:image + twitter:image at its own card, with 1200×630 dims", async () => {
  for (const [rec, state] of [[VERIFIED, "verified"], [UNVERIFIED, "unverified"]]) {
    const html = await (await gateXHandlePage({ handle: "kai", loadApp: appRes(), fetchImpl: jsonRes(rec) })).text();
    const og = unesc(tag(html, "property", "og:image"));
    assert.match(og, new RegExp(`^https://og\\.nexustradinglabs\\.com/og/xhandle/kai\\.png\\?v=${state}-`));
    assert.equal(unesc(tag(html, "name", "twitter:image")), og);
    assert.equal(tag(html, "name", "twitter:card"), "summary_large_image");
    assert.equal(tag(html, "property", "og:image:width"), "1200");
    assert.equal(tag(html, "property", "og:image:height"), "630");
  }
});

test("gate: no calls, an error or a timeout = the site card", async () => {
  const fails = [jsonRes(EMPTY), jsonRes({ error: "records_unread" }, 503), async () => { throw new Error("network"); },
    (_u, { signal }) => new Promise((_, rej) => { const keep = setTimeout(() => {}, 5000); signal.addEventListener("abort", () => { clearTimeout(keep); rej(signal.reason); }); })];
  for (const fetchImpl of fails) {
    const html = await (await gateXHandlePage({ handle: "kai", loadApp: appRes(), fetchImpl, timeoutMs: 20 })).text();
    assert.match(unesc(tag(html, "property", "og:image")), /^https:\/\/trade\.nexustradinglabs\.com\/embed-mini\.png/);
    assert.doesNotMatch(html, /og\/xhandle/);
  }
});
