// GET /og/xboard(.png) + /feed?board=x's link card (borst 2026-12-19): the Verified X board's top 5 by Net R as a
// 1200×630 card, the preview pointing at it only while someone ranks, never a 500, cached by version.
// Run: node --test workers/nexus-lab-api/routes-xboardcard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { BRAND } from "../../app/lib/brand.mjs";
import { MARK_PNG } from "./ogMark.mjs";
import { handleXBoardCard, buildXBoardCardSvg, LONG_TTL_S, SHORT_TTL_S } from "./routes-xboardcard.mjs";
import { xBoardCardModel, xBoardCardVersion, xBoardImageUrl, XBOARD_FOOTER, XBOARD_EMPTY_NOTE, XBOARD_UNREAD_NOTE, XBOARD_TOP } from "../../app/lib/xBoardCard.mjs";
import { verifiedLeaderboard } from "../../app/lib/xHandle.mjs";
import { xBoardMeta } from "../../app/lib/xHandleMeta.mjs";
import { gateFeedPage } from "../../app/lib/seoGate.mjs";

const row = (handle, rank, closed, wins, netR, display = handle) => ({ handle, display, wallet: "0x" + "a".repeat(40), total: closed + 1, closed, wins, losses: closed - wins, open: 1, winRate: wins / closed, netR, rank });
const BOARD = {
  ranked: [
    row("kai", 1, 12, 8, 6.4, "Kai"), row("mo", 2, 9, 5, 2.25), row("zed", 3, 7, 3, 0), row("ann", 4, 20, 8, -1.5),
    row("bo", 5, 6, 2, -3), row("cy", 6, 5, 1, -4.75),
  ],
  unranked: [{ ...row("new", null, 2, 2, 3), rank: null, needs: 3 }],
  min: 5, builtAt: 1,
};
const EMPTY = { ranked: [], unranked: [{ ...row("new", null, 2, 2, 3), rank: null }], min: 5 };

const ALLOWED = new Set(Object.values(BRAND).map((c) => c.toLowerCase()));
const colours = (svg) => [...svg.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
const greenRed = (svg) => [...svg.matchAll(new RegExp(`fill="(${BRAND.win}|${BRAND.loss})"[^>]*>([^<]*)<`, "g"))].map((m) => [m[1], m[2]]);
const req = (path, init) => new Request(`https://og.nexustradinglabs.com${path}`, init);
const parts = (path) => path.split("?")[0].split("/").filter(Boolean);
const get = (path, board, extra = {}) => handleXBoardCard(parts(path), req(path), {}, { loadBoard: async () => board, ...extra });
const pngOk = async (svg) => new TextEncoder().encode(`PNG:${svg.length}`);

test("populated: the top 5 by rank, the board's own words, Net R the one green / red mark", () => {
  const m = xBoardCardModel(BOARD);
  assert.equal(m.state, "ranked");
  assert.equal(m.ranked, 6);
  assert.equal(m.rows.length, XBOARD_TOP);
  assert.deepEqual(m.rows.map((r) => [r.rank, r.handle, r.closed, r.winRate, r.netR]), [
    ["#1", "@Kai", "12", "67%", "+6.40R"], ["#2", "@mo", "9", "56%", "+2.25R"], ["#3", "@zed", "7", "43%", "0.00R"],
    ["#4", "@ann", "20", "40%", "−1.50R"], ["#5", "@bo", "6", "33%", "−3.00R"],
  ]);
  const svg = buildXBoardCardSvg(m);
  assert.deepEqual(greenRed(svg), [[BRAND.win, "+6.40R"], [BRAND.win, "+2.25R"], [BRAND.loss, "−1.50R"], [BRAND.loss, "−3.00R"]], "0.00R is not money; nothing else green / red");
  assert.doesNotMatch(svg, /@cy|@new/, "only the top 5 ranked; never an unranked handle");
  assert.match(svg, />TOP 5 BY NET R · 6 RANKED</);
  assert.ok(svg.includes(XBOARD_FOOTER));
  assert.equal(XBOARD_FOOTER, "Verified X handles only · Settled from Nexus post time");
});

test("rows are taken in rank order whatever order they arrive in; odd rows are dropped", () => {
  const shuffled = { ranked: [BOARD.ranked[2], BOARD.ranked[0], { handle: "", rank: 1 }, null, { ...BOARD.ranked[1], rank: "2" }, BOARD.ranked[1]] };
  assert.deepEqual(xBoardCardModel(shuffled).rows.map((r) => r.handle), ["@Kai", "@mo", "@zed"]);
});

test("the model reads verifiedLeaderboard's output as is (the route's source)", () => {
  // two verified handles, each with 5 closed calls of their own wallet
  const W1 = "0x" + "1".repeat(40), W2 = "0x" + "2".repeat(40);
  const calls = (handle, wallet, rs) => rs.map((r, i) => ({ handle, display: handle, wallet, id: `${handle}${i}`, postId: `${handle}${i}`, closed: true, r, win: r > 0, at: i }));
  const index = [...calls("aa", W1, [1.5, 1.5, -1, -1, 1.5]), ...calls("bb", W2, [-1, -1, -1, 1.5, -1])];
  const handles = { aa: { handle: "aa", display: "aa", wallet: W1, at: 1 }, bb: { handle: "bb", display: "bb", wallet: W2, at: 1 } };
  const lb = verifiedLeaderboard(index, handles);
  const m = xBoardCardModel(lb);
  assert.equal(m.rows.length, lb.ranked.length);
  assert.deepEqual(m.rows.map((r) => r.handle), lb.ranked.map((r) => `@${r.display}`));
});

test("empty board / unread board: a plain card, nothing coloured, nothing claimed", () => {
  const e = buildXBoardCardSvg(xBoardCardModel(EMPTY));
  assert.ok(e.includes(XBOARD_EMPTY_NOTE));
  assert.deepEqual(greenRed(e), []);
  assert.doesNotMatch(e, /@new|RANK<|TOP \d/);
  for (const note of [XBOARD_EMPTY_NOTE, XBOARD_UNREAD_NOTE]) {
    const svg = buildXBoardCardSvg({ ...xBoardCardModel(null), note });
    const size = Number(svg.match(new RegExp(`font-size="(\\d+)" font-weight="bold">${note}<`))[1]);
    assert.ok(note.length * 0.6 * size <= 1104, `${note}: ${size}px fits the card`);
  }
  for (const r of [null, {}, { error: "verified_unread" }, { ranked: "x" }, "nope"]) {
    const m = xBoardCardModel(r);
    assert.equal(m.state, "unread");
    const svg = buildXBoardCardSvg(m);
    assert.ok(svg.includes(XBOARD_UNREAD_NOTE));
    assert.doesNotMatch(svg, new RegExp(XBOARD_EMPTY_NOTE), "unread never says nobody ranks");
    assert.deepEqual(greenRed(svg), []);
  }
});

test("brand: brand colours only, the bone top rule, the Nexus mark, mono, 1200×630; markup escaped", () => {
  for (const b of [BOARD, EMPTY, null]) {
    const svg = buildXBoardCardSvg(xBoardCardModel(b));
    assert.deepEqual([...new Set(colours(svg))].filter((c) => !ALLOWED.has(c)), []);
    assert.equal(svg.match(/<rect\b[^>]*\bheight="3"[^>]*\bfill="(#[0-9a-fA-F]{6})"/)[1].toLowerCase(), BRAND.brand);
    assert.ok(svg.includes(`href="${MARK_PNG}"`));
    assert.doesNotMatch(svg, /Libre Baskerville|class="serif"/);
    assert.match(svg, /<svg width="1200" height="630"/);
  }
  const svg = buildXBoardCardSvg(xBoardCardModel({ ranked: [row("x", 1, 5, 3, 1, "<b>&")] }));
  assert.ok(svg.includes(">@&lt;b&gt;&amp;<"));
  const words = [...svg.matchAll(/<text\b[^>]*>([^<]*)</g)].map((m) => m[1]).join(" ");
  assert.doesNotMatch(words, /\b(best|top trader|proven|edge|alpha)\b/i, "visible text only (gradient ids aren't words)");
});

test("version: changes with anything printed, stable otherwise, URL-safe", () => {
  const v = xBoardCardVersion(xBoardCardModel(BOARD));
  assert.match(v, /^[0-9a-f]{8}$/);
  assert.equal(xBoardCardVersion(xBoardCardModel(structuredClone(BOARD))), v);
  assert.equal(xBoardCardVersion(xBoardCardModel({ ...BOARD, builtAt: 99 })), v, "build time isn't printed");
  const moved = structuredClone(BOARD); moved.ranked[0].netR = 6.41;
  assert.notEqual(xBoardCardVersion(xBoardCardModel(moved)), v);
  const more = structuredClone(BOARD); more.ranked.push(row("dd", 7, 5, 0, -5));
  assert.notEqual(xBoardCardVersion(xBoardCardModel(more)), v, "the ranked count is printed");
});

test("route: PNG; the current version cached a day, any other URL 60 s", async () => {
  const v = xBoardCardVersion(xBoardCardModel(BOARD));
  let res = await get(`/og/xboard.png?v=${v}`, BOARD, { renderPng: pngOk });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("Cache-Control"), `public, max-age=${LONG_TTL_S}`);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  for (const p of ["/og/xboard.png", "/og/xboard.png?v=deadbeef"]) {
    res = await get(p, BOARD, { renderPng: pngOk });
    assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`, p);
  }
  // an unread board never takes the long cache, even with a matching-looking v
  const uv = xBoardCardVersion(xBoardCardModel(null));
  res = await get(`/og/xboard.png?v=${uv}`, null, { renderPng: pngOk });
  assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`);
  // SVG without .png
  res = await get("/og/xboard", BOARD);
  assert.equal(res.headers.get("Content-Type"), "image/svg+xml");
});

test("route: a throwing read = the unread card, 200, short cache; PNG failure = SVG; not ours = null; POST = 405", async () => {
  let res = await handleXBoardCard(["og", "xboard.png"], req("/og/xboard.png"), {}, { loadBoard: async () => { throw new Error("kv down"); }, renderPng: pngOk });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`);
  res = await handleXBoardCard(["og", "xboard"], req("/og/xboard"), {}, { loadBoard: async () => { throw new Error("kv down"); } });
  assert.ok((await res.text()).includes(XBOARD_UNREAD_NOTE));
  res = await get("/og/xboard.png", BOARD, { renderPng: async () => { throw new Error("resvg"); } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/svg+xml");
  assert.equal(res.headers.get("Cache-Control"), `public, max-age=${SHORT_TTL_S}`);
  for (const p of [["og", "xhandle", "kai"], ["og", "xboard.png", "x"], ["og", "xboards.png"], ["x", "leaderboard"]]) assert.equal(await handleXBoardCard(p, req("/" + p.join("/")), {}, {}), null, p.join("/"));
  assert.equal((await handleXBoardCard(["og", "xboard.png"], req("/og/xboard.png", { method: "POST" }), {}, {})).status, 405);
});

// ── /feed?board=x's head ──────────────────────────────────────────────────────────────────────────────────────────
const APP = `<!doctype html><html><head><title>Nexus Trading Labs</title><meta property="og:image" content="https://trade.nexustradinglabs.com/og-v2.png" /><meta name="twitter:card" content="summary_large_image" /></head><body><div id="root"></div></body></html>`;
const appRes = () => async () => new Response(APP, { status: 200, headers: { "Content-Type": "text/html" } });
const jsonRes = (body, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const tag = (html, attr, name) => {
  const all = [...html.matchAll(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`, "g"))].map((m) => m[1]);
  assert.equal(all.length, 1, `exactly one ${name}`);
  return all[0].replace(/&amp;/g, "&");
};

test("meta: og:image = the versioned board card when someone ranks; the site card otherwise", () => {
  const v = xBoardCardVersion(xBoardCardModel(BOARD));
  assert.equal(xBoardImageUrl(BOARD), `https://og.nexustradinglabs.com/og/xboard.png?v=${v}`);
  assert.equal(xBoardMeta("?board=x", BOARD).image, xBoardImageUrl(BOARD));
  for (const r of [EMPTY, null, { error: "x" }, "<html>", { ranked: [{ handle: "a" }] }]) {
    assert.equal(xBoardImageUrl(r), null);
    assert.match(xBoardMeta("?board=x", r).image, /og-default-v4\.png/);
  }
  assert.equal(xBoardMeta("?board=x", BOARD).description, xBoardMeta("?board=x", null).description, "the words never change");
});

test("gate: ranked → og:image + twitter:image = the card, summary_large_image, 1200×630; it asked /x/leaderboard", async () => {
  let asked = null;
  const fetchImpl = async (u, init) => { asked = { u, init }; return jsonRes(BOARD)(); };
  const res = await gateFeedPage({ pathname: "/feed", search: "?board=x", loadApp: appRes(), fetchImpl });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.equal(asked.u, "https://og.nexustradinglabs.com/x/leaderboard");
  assert.ok(asked.init.signal, "a timeout rides the request");
  const og = tag(html, "property", "og:image");
  assert.equal(og, xBoardImageUrl(BOARD));
  assert.equal(tag(html, "name", "twitter:image"), og);
  assert.equal(tag(html, "name", "twitter:card"), "summary_large_image");
  assert.equal(tag(html, "property", "og:image:width"), "1200");
  assert.equal(tag(html, "property", "og:image:height"), "630");
});

test("gate: empty, 503, thrown, bad JSON or slow (timeout) = the site card, 200, never a 500", async () => {
  const hang = (_u, { signal }) => new Promise((_, rej) => { const keep = setTimeout(() => {}, 5000); signal.addEventListener("abort", () => { clearTimeout(keep); rej(signal.reason); }); });
  const fails = [jsonRes(EMPTY), jsonRes({ error: "verified_unread" }, 503), async () => { throw new Error("network"); },
    async () => new Response("<html>oops", { status: 200 }), hang];
  for (const fetchImpl of fails) {
    const t0 = Date.now();
    const res = await gateFeedPage({ pathname: "/feed", search: "?board=x", loadApp: appRes(), fetchImpl, timeoutMs: 20 });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - t0 < 1000);
    const html = await res.text();
    assert.match(tag(html, "property", "og:image"), /og-default-v4\.png/);
    assert.doesNotMatch(html, /og\/xboard/);
    assert.match(html, /Verified X Leaderboard · Nexus/);
  }
});
