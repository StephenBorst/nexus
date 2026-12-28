// GET /og/xhandle/:handle(.png) (borst 2026-12-19): the picture /feed/x/:handle's link preview points at. The same split
// as the preview's words (xHandleView), brand colours only, Net R the one green/red mark, never a 500, cache by version.
// Run: node --test workers/nexus-lab-api/routes-xhandlecard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { BRAND } from "../../app/lib/brand.mjs";
import { handleXHandleCard, buildXHandleCardSvg, LONG_TTL_S, SHORT_TTL_S } from "./routes-xhandlecard.mjs";
import { xHandleView, xHandleCardModel, xHandleCardVersion, xHandleImageUrl, PILL_VERIFIED, PILL_UNVERIFIED, PILL_UNREAD, CARD_FOOTER, RECORD_UNREAD_NOTE } from "../../app/lib/xHandleCard.mjs";
import { xHandleMeta } from "../../app/lib/xHandleMeta.mjs";
import { MARK_PNG } from "./ogMark.mjs";

const W = "0x" + "a".repeat(40);
const BASE = { handle: "kai", display: "Kai", importers: 3, verifiedUnread: false, stats: { total: 20, closed: 15, wins: 9, winRate: 0.6, netR: 4.1 } };
const VERIFIED = { ...BASE, verified: { wallet: W }, author: { total: 14, closed: 12, wins: 7, winRate: 7 / 12, netR: 3.4 } };
const UNVERIFIED = { ...BASE, verified: null, author: null, stats: { total: 20, closed: 15, wins: 5, winRate: 1 / 3, netR: -2.25 } };
const UNREAD = { ...VERIFIED, verifiedUnread: true };
const EMPTY = { handle: "kai", display: "kai", importers: 0, verifiedUnread: false, stats: { total: 0, closed: 0, winRate: null, netR: null }, author: null, verified: null };

const ALLOWED = new Set(Object.values(BRAND).map((c) => c.toLowerCase()));
const colours = (svg) => [...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
const greenRed = (svg) => [...svg.matchAll(new RegExp(`fill="(${BRAND.win}|${BRAND.loss})"[^>]*>([^<]*)<`, "g"))].map((m) => [m[1], m[2]]);
const req = (path) => new Request(`https://og.nexustradinglabs.com${path}`);
const get = (path, rec, extra = {}) => handleXHandleCard(path.split("?")[0].split("/").filter(Boolean), req(path), {}, { loadRecord: async () => rec, ...extra });
const pngOk = async (svg) => new TextEncoder().encode(`PNG:${svg.length}`);

test("one split, the preview's: verified = the wallet's own slice; unverified / unread = the community's; empty = none", () => {
  assert.equal(xHandleView("kai", VERIFIED).state, "verified");
  assert.deepEqual(xHandleView("kai", VERIFIED).stats, { total: 14, closed: 12, wins: 7, losses: 5, winRate: 7 / 12, netR: 3.4 });
  assert.equal(xHandleView("kai", UNVERIFIED).state, "unverified");
  assert.equal(xHandleView("kai", UNVERIFIED).stats.closed, 15);
  assert.equal(xHandleView("kai", UNREAD).state, "unread");
  assert.equal(xHandleView("kai", UNREAD).stats.closed, 15, "unread bindings never show the verified slice");
  for (const r of [EMPTY, null, {}, { stats: null }]) assert.equal(xHandleView("kai", r).state, "empty");
  // no closed call: no win % or Net R, whatever the reply says
  const open = xHandleView("kai", { ...UNVERIFIED, stats: { total: 2, closed: 0, winRate: 0.5, netR: 9 } });
  assert.equal(open.stats.winRate, null);
  assert.equal(open.stats.netR, null);
});

test("verified card: the badge, the wallet's own numbers, Net R the ONE green mark", () => {
  const svg = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", VERIFIED)));
  assert.match(svg, />@Kai</);
  assert.ok(svg.includes(`>${PILL_VERIFIED}<`));
  assert.match(svg, />12</);
  assert.match(svg, />58%</);
  assert.match(svg, />of 14 calls</);
  assert.doesNotMatch(svg, />15<|4\.10/, "the community record never rides a verified card");
  assert.deepEqual(greenRed(svg), [[BRAND.win, "+3.40R"]]);
  assert.match(svg, /Counts only the calls @Kai’s verified wallet posted\./);
  assert.ok(svg.includes(CARD_FOOTER));
});

test("unverified card: the pill says so, red Net R, who imported it", () => {
  const svg = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", UNVERIFIED)));
  assert.ok(svg.includes(`>${PILL_UNVERIFIED}<`));
  assert.doesNotMatch(svg, /VERIFIED AUTHOR/);
  assert.deepEqual(greenRed(svg), [[BRAND.loss, "−2.25R"]]);
  assert.match(svg, /@Kai hasn’t claimed this record\. Imported by 3 wallets\./);
});

test("unread bindings: neither verified nor community-imported claimed", () => {
  const svg = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", UNREAD)));
  assert.ok(svg.includes(`>${PILL_UNREAD}<`));
  assert.doesNotMatch(svg, /VERIFIED AUTHOR|COMMUNITY-IMPORTED/);
  assert.match(svg, /Verification couldn’t be read; shown as unverified\./);
});

test("empty / no closed call: no numbers coloured, no pill", () => {
  const empty = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", EMPTY)));
  assert.match(empty, /No imported calls yet\./);
  assert.deepEqual(greenRed(empty), []);
  assert.doesNotMatch(empty, /VERIFIED|COMMUNITY/);
  const open = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", { ...UNVERIFIED, stats: { total: 2, closed: 0 } })));
  assert.deepEqual(greenRed(open), [], "Net R \"—\" is not money");
  assert.match(open, />—</);
});

test("brand: only brand colours, the bone top rule, the Nexus mark, mono only, 1200×630", () => {
  for (const r of [VERIFIED, UNVERIFIED, UNREAD, EMPTY]) {
    const svg = buildXHandleCardSvg(xHandleCardModel(xHandleView("kai", r)));
    const off = [...new Set(colours(svg))].filter((c) => !ALLOWED.has(c));
    assert.deepEqual(off, []);
    assert.equal(svg.match(/<rect\b[^>]*\bheight="3"[^>]*\bfill="(#[0-9a-fA-F]{6})"/)[1].toLowerCase(), BRAND.brand);
    assert.ok(svg.includes(`href="${MARK_PNG}"`));
    assert.doesNotMatch(svg, /Libre Baskerville|class="serif"/, "every share card stays mono (ogCards.test.mjs)");
    assert.match(svg, /<svg width="1200" height="630"/);
  }
});

test("a long handle still fits; markup in a display name is escaped", () => {
  const svg = buildXHandleCardSvg(xHandleCardModel(xHandleView("abcdefghijklmno", { ...UNVERIFIED, display: "ABCDEFGHIJKLMNO" })));
  const size = Number(svg.match(/font-size="(\d+)" font-weight="bold">@ABCDEFGHIJKLMNO</)[1]);
  assert.ok(16 * 0.6 * size <= 1104, `${size}px`);
  const esc = buildXHandleCardSvg({ ...xHandleCardModel(xHandleView("kai", UNVERIFIED)), handle: "@<b>&" });
  assert.ok(esc.includes(">@&lt;b&gt;&amp;<"));
});

test("route: PNG, versioned URL cached a day, any other URL 60 s", async () => {
  const v = xHandleCardVersion(xHandleView("kai", VERIFIED));
  let res = await get(`/og/xhandle/kai.png?v=${v}`, VERIFIED, { renderPng: pngOk });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), `public, max-age=${LONG_TTL_S}`);
  for (const p of ["/og/xhandle/kai.png", "/og/xhandle/kai.png?v=verified-1-1-1-1-"]) {
    res = await get(p, VERIFIED, { renderPng: pngOk });
    assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`, p);
  }
});

test("route: records unread / a throwing read = a plain card that claims nothing, 200, short cache", async () => {
  for (const loadRecord of [async () => { throw new Error("kv down"); }]) {
    const res = await handleXHandleCard(["og", "xhandle", "Kai"], req("/og/xhandle/Kai"), {}, { loadRecord });
    assert.equal(res.status, 200);
    const svg = await res.text();
    assert.ok(svg.includes(RECORD_UNREAD_NOTE));
    assert.doesNotMatch(svg, /No imported calls|VERIFIED|COMMUNITY/);
    assert.deepEqual(greenRed(svg), []);
    assert.match(svg, />@Kai</);
    assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`);
  }
});

test("route: a PNG failure falls back to the SVG; bad handles 404; other paths aren't ours", async () => {
  const res = await get("/og/xhandle/kai.png", VERIFIED, { renderPng: async () => { throw new Error("resvg"); } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/svg+xml");
  for (const p of ["/og/xhandle/home.png", "/og/xhandle/a.b.png", "/og/xhandle/%E0%A4%A.png"]) assert.equal((await get(p, VERIFIED)).status, 404, p);
  assert.equal(await handleXHandleCard(["og", "record.png"], req("/og/record.png"), {}, {}), null);
  assert.equal(await handleXHandleCard(["og", "xhandle"], req("/og/xhandle"), {}, {}), null);
  assert.equal((await handleXHandleCard(["og", "xhandle", "kai"], new Request("https://og.x/og/xhandle/kai", { method: "POST" }), {}, {})).status, 405);
});

test("meta wiring: og:image = this route (versioned) for a record with calls; the site card otherwise", () => {
  const v = xHandleCardVersion(xHandleView("kai", VERIFIED));
  assert.equal(xHandleMeta("kai", VERIFIED).image, `https://og.nexustradinglabs.com/og/xhandle/kai.png?v=${v}`);
  assert.match(xHandleMeta("kai", UNVERIFIED).image, /\/og\/xhandle\/kai\.png\?v=unverified-20-15-5--2\.25-3$/);
  assert.match(xHandleMeta("kai", UNREAD).image, /\/og\/xhandle\/kai\.png\?v=unread-/);
  for (const r of [EMPTY, null, { error: "x" }]) assert.match(xHandleMeta("kai", r).image, /og-default-v2\.png/);
  // verified, but its own wallet imported nothing: no picture of an empty verified slice
  assert.match(xHandleMeta("kai", { ...VERIFIED, author: { total: 0, closed: 0 } }).image, /og-default-v2\.png/);
  assert.equal(xHandleImageUrl(null), null);
  // the version moves with what the picture shows
  assert.notEqual(v, xHandleCardVersion(xHandleView("kai", { ...VERIFIED, author: { ...VERIFIED.author, netR: 2.4 } })));
});
