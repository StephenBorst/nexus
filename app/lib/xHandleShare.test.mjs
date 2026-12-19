// "Share on 𝕏" on /feed/x/:handle (borst 2026-12-19, rules app/lib/xHandleCard.mjs): the post's words + the versioned
// page link. Same split as the card and the link preview (verified = the verified wallet's own calls), never an "@" on a
// stranger's unverified record, hidden when the unfurl has no picture, always ≤ 280 with the link.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  xHandleView, xHandleImageUrl, xHandleCardVersion, xHandleShareLink, xHandleShareText, xHandleTweetHref, xPostLength, X_POST_MAX,
  claimSharePrompt, CLAIM_IMPORT_LINE, CLAIM_PENDING_LINE,
} from "./xHandleCard.mjs";
import { gateXHandlePage } from "./seoGate.mjs";

const stats = (o) => ({ total: 10, closed: 8, wins: 5, open: 2, expired: 0, winRate: 0.625, netR: 3.4, ...o });
const VERIFIED = {
  handle: "kai", display: "Kai", importers: 3, verifiedUnread: false,
  stats: stats({ total: 20, closed: 15, wins: 6, winRate: 0.4, netR: -2.1 }),
  author: stats(), verified: { wallet: "0x" + "a".repeat(40), at: 1, via: "bio" },
};
const UNVERIFIED = { ...VERIFIED, verified: null, author: null, stats: stats() };
const UNREAD = { ...UNVERIFIED, verifiedUnread: true };
const EMPTY = { ...UNVERIFIED, importers: 0, stats: { total: 0, closed: 0, wins: 0, winRate: null, netR: null } };

test("verified: the verified wallet's own numbers, the @handle, the versioned page link", () => {
  const v = xHandleView("kai", VERIFIED);
  const text = xHandleShareText(v);
  assert.equal(text, "@Kai’s verified record on Nexus: 8 closed · 63% win · +3.40R Net R. Graded from Nexus post time, never the X post’s time.");
  assert.ok(!text.includes("15 closed"), "never the community record");
  assert.equal(xHandleShareLink(v), `https://trade.nexustradinglabs.com/feed/x/kai?v=${xHandleCardVersion(v)}`);
  const href = new URL(xHandleTweetHref(v));
  assert.equal(href.origin + href.pathname, "https://twitter.com/intent/tweet");
  assert.equal(href.searchParams.get("text"), text);
  assert.equal(href.searchParams.get("url"), xHandleShareLink(v));
});

test("unverified: community imports, labelled, and no @ that would ping the account", () => {
  const text = xHandleShareText(xHandleView("kai", UNVERIFIED));
  assert.ok(!text.includes("@"), text);
  assert.match(text, /^Calls imported from Kai’s X posts, graded on Nexus: 8 closed · 63% win · \+3\.40R Net R\. Unverified: community-imported/);
  assert.match(text, /Graded from Nexus post time/);
  const unread = xHandleShareText(xHandleView("kai", UNREAD));
  assert.ok(!unread.includes("@"));
  assert.match(unread, /Verification couldn’t be read; shown as unverified\./);
  assert.ok(!/Unverified: community-imported/.test(unread), "unread claims neither");
});

test("no closed call yet: counts the calls, prints no win % or Net R", () => {
  const text = xHandleShareText(xHandleView("kai", { ...UNVERIFIED, stats: stats({ total: 3, closed: 0, wins: 0, winRate: null, netR: null }) }));
  assert.match(text, /graded on Nexus: 3 calls, none closed yet\./);
  assert.ok(!/win|Net R|NaN|null/.test(text), text);
});

test("nothing to unfurl = nothing offered (no calls, no record, a verified handle whose wallet posted none)", () => {
  const ownEmpty = { ...VERIFIED, author: { total: 0, closed: 0, wins: 0, winRate: null, netR: null } };
  for (const rec of [EMPTY, null, ownEmpty]) {
    const v = xHandleView("kai", rec);
    assert.equal(xHandleShareText(v), null);
    assert.equal(xHandleShareLink(v), null);
    assert.equal(xHandleTweetHref(v), null);
  }
});

test("the share is offered exactly when the link preview has a picture", () => {
  for (const rec of [VERIFIED, UNVERIFIED, UNREAD, EMPTY, null]) {
    const v = xHandleView("kai", rec);
    assert.equal(!!xHandleTweetHref(v), !!xHandleImageUrl(v));
  }
});

test("the link's version = the og:image's version for the same reply (one split, one version)", async () => {
  const fetchImpl = async () => new Response(JSON.stringify(VERIFIED), { status: 200, headers: { "content-type": "application/json" } });
  const loadApp = async () => new Response("<!doctype html><html><head><title>x</title></head><body></body></html>", { headers: { "content-type": "text/html" } });
  const html = await (await gateXHandlePage({ handle: "kai", loadApp, fetchImpl })).text();
  const img = html.match(/property="og:image" content="([^"]+)"/)[1];
  const v = new URL(img.replace(/&amp;/g, "&")).searchParams.get("v");
  assert.equal(new URL(xHandleShareLink(xHandleView("kai", VERIFIED))).searchParams.get("v"), v);
});

test("every post fits 280 with the link, on 500 seeded records incl. the longest handles and numbers", () => {
  let seed = 20261219;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const states = [VERIFIED, UNVERIFIED, UNREAD];
  for (let i = 0; i < 500; i++) {
    const total = Math.floor(rnd() * 100000);
    const closed = Math.floor(rnd() * (total + 1));
    const s = { total, closed, wins: Math.floor(rnd() * (closed + 1)), winRate: closed ? rnd() : null, netR: closed ? (rnd() - 0.5) * 2e5 : null };
    const base = states[i % 3];
    const display = "W".repeat(1 + Math.floor(rnd() * 15));
    const rec = { ...base, display, handle: display.toLowerCase(), stats: s, author: base.author ? s : null };
    const text = xHandleShareText(xHandleView(display.toLowerCase(), rec));
    if (!text) continue;
    assert.ok(xPostLength(text) <= X_POST_MAX, `${xPostLength(text)}: ${text}`);
  }
});

test("the handle page wires Share on X beside the Share card", () => {
  const src = readFileSync(new URL("../pages/feed/XHandle.tsx", import.meta.url), "utf8");
  assert.match(src, /<ShareOnX handleKey=\{h\.key\} rec=\{rec\} \/>/);
  assert.match(src, /xHandleTweetHref\(view\)/);
  assert.match(src, /rel="noopener noreferrer"/);
});

// ── The prompt right after a claim ───────────────────────────────────────────────────────────────────────────────────────
const ME = "0x" + "a".repeat(40);

test("after a claim: verified for THIS wallet with calls = share the same post + versioned link as Share on X", () => {
  const v = xHandleView("kai", VERIFIED);
  const p = claimSharePrompt(v, VERIFIED, ME.toUpperCase().replace("0X", "0x"));
  assert.equal(p.kind, "share");
  assert.equal(p.href, xHandleTweetHref(v));
  assert.equal(p.link, xHandleShareLink(v));
  assert.equal(p.text, xHandleShareText(v));
  assert.match(p.line, /^8 closed · 63% win · \+3\.40R Net R, on the calls your verified wallet posted\./);
});

test("after a claim: verified but the wallet posted no call yet = import the first one, no share", () => {
  const rec = { ...VERIFIED, author: { total: 0, closed: 0, wins: 0, winRate: null, netR: null } };
  const p = claimSharePrompt(xHandleView("kai", rec), rec, ME);
  assert.deepEqual(p, { kind: "import", line: CLAIM_IMPORT_LINE });
});

test("after a claim: the re-read doesn't show THIS wallet verified yet = check again, never a share", () => {
  for (const rec of [UNVERIFIED, UNREAD, EMPTY, { ...VERIFIED, verified: { ...VERIFIED.verified, wallet: "0x" + "b".repeat(40) } }]) {
    const p = claimSharePrompt(xHandleView("kai", rec), rec, ME);
    assert.deepEqual(p, { kind: "pending", line: CLAIM_PENDING_LINE });
  }
  assert.equal(claimSharePrompt(xHandleView("kai", VERIFIED), VERIFIED, null), null, "no wallet, no prompt");
});

test("the page shows the prompt only after a read that came AFTER the claim", () => {
  const src = readFileSync(new URL("../pages/feed/XHandle.tsx", import.meta.url), "utf8");
  assert.match(src, /claimedAt != null && loadedTick > claimedAt && \(/);
  assert.match(src, /onVerified=\{\(\) => \{ setClaimedAt\(tick\); setTick\(\(t\) => t \+ 1\); \}\}/);
  assert.match(src, /setRec\(j as Rec\);\n\s+setLoadedTick\(tick\);/);
  assert.match(src, /claimSharePrompt\(view, rec, wallet\)/);
});
