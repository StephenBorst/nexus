// The Verified X board's share link + x.com compose link (borst 2026-12-19): the link carries the card's version while
// someone ranks, so X re-reads the card when the top 5 changes; the compose link carries plain-English text.
// Run: node --test app/lib/xBoardShare.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { xBoardCardModel, xBoardCardVersion, xBoardShareUrl, xBoardShareIntent, XBOARD_SHARE_TEXT } from "./xBoardCard.mjs";

const row = (handle, rank, closed, wins, netR) => ({ handle, display: handle, wallet: "0x" + "a".repeat(40), total: closed, closed, wins, losses: closed - wins, open: 0, winRate: wins / closed, netR, rank });
const BOARD = { ranked: [row("kai", 1, 12, 8, 6.4), row("mo", 2, 9, 5, 2.25)], unranked: [], min: 5 };
const EMPTY = { ranked: [], unranked: [row("new", null, 2, 2, 3)], min: 5 };
const ORIGIN = "https://trade.nexustradinglabs.com";

test("share url: /feed?board=x plus the card version while someone ranks", () => {
  const v = xBoardCardVersion(xBoardCardModel(BOARD));
  assert.equal(xBoardShareUrl(ORIGIN, BOARD), `${ORIGIN}/feed?board=x&v=${v}`);
  assert.match(v, /^[0-9a-f]{8}$/);
});

test("share url: the version moves with the top 5, and not with build time", () => {
  const before = xBoardShareUrl(ORIGIN, BOARD);
  assert.equal(xBoardShareUrl(ORIGIN, structuredClone(BOARD)), before);
  assert.equal(xBoardShareUrl(ORIGIN, { ...BOARD, builtAt: 99 }), before);
  const moved = structuredClone(BOARD); moved.ranked[0].netR = 6.41;
  assert.notEqual(xBoardShareUrl(ORIGIN, moved), before);
  const more = structuredClone(BOARD); more.ranked.push(row("zed", 3, 6, 3, 1));
  assert.notEqual(xBoardShareUrl(ORIGIN, more), before);
});

test("share url: nothing ranked, unread or odd board = the plain link, no version", () => {
  for (const b of [EMPTY, null, undefined, {}, { ranked: "x" }]) assert.equal(xBoardShareUrl(ORIGIN, b), `${ORIGIN}/feed?board=x`);
});

test("share url: trailing slashes are dropped, an empty origin falls back to the site", () => {
  assert.equal(xBoardShareUrl(ORIGIN + "/", EMPTY), `${ORIGIN}/feed?board=x`);
  assert.equal(xBoardShareUrl("", EMPTY), `${ORIGIN}/feed?board=x`);
  assert.equal(xBoardShareUrl("http://localhost:5173", EMPTY), "http://localhost:5173/feed?board=x");
});

test("share intent: x.com compose link, text and link each encoded once, the version survives", () => {
  const url = xBoardShareUrl(ORIGIN, BOARD);
  const intent = xBoardShareIntent(url);
  const u = new URL(intent);
  assert.equal(u.origin + u.pathname, "https://x.com/intent/tweet");
  assert.equal(u.searchParams.get("text"), XBOARD_SHARE_TEXT);
  assert.equal(u.searchParams.get("url"), url, "the &v= inside the link is not mistaken for a second param");
  assert.deepEqual([...u.searchParams.keys()].sort(), ["text", "url"]);
});

test("share text: plain English, the grading rule, no emoji, no hashtags, no claims", () => {
  assert.equal(XBOARD_SHARE_TEXT, "Verified X Leaderboard on Nexus — settled from Nexus post time, never the X post’s time.");
  assert.doesNotMatch(XBOARD_SHARE_TEXT, /[#@]|\p{Extended_Pictographic}|\b(best|proven|alpha|guaranteed)\b/iu);
  assert.ok(XBOARD_SHARE_TEXT.length < 200, "leaves room for the link inside X's limit");
});
