// Run: node --test app/lib/xHandle.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeHandle, handleOfCall, claimCode, xClaimMessage, codeInText, claimFresh, judgeProof, importedCalls,
  recordStats, handleRecord, isVerifiedAuthor, bindHandle, recordLines, CLAIM_TTL_MS, UNVERIFIED_LABEL, VERIFIED_LABEL,
  XHANDLE_LOG_MAX,
} from "./xHandle.mjs";

const A = "0x" + "a".repeat(40);
const B = "0x" + "b".repeat(40);
const ID1 = "1868000000000000001", ID2 = "1868000000000000002", ID3 = "1868000000000000003";

test("normalizeHandle: @, bare, profile and post links, any case → one lowercase key", () => {
  for (const s of ["@TraderJoe", "traderjoe", " TRADERJOE ", "https://x.com/TraderJoe", "x.com/traderjoe/", "https://twitter.com/TraderJoe?s=20",
    "https://mobile.x.com/TraderJoe", `https://x.com/TraderJoe/status/${ID1}`]) {
    assert.equal(normalizeHandle(s)?.key, "traderjoe", s);
  }
  assert.equal(normalizeHandle("@TraderJoe").display, "TraderJoe");
  for (const s of ["", "@", "a".repeat(16), "trader.joe", "trader joe", "https://evil.com/TraderJoe", "https://x.com/home", "https://x.com/i/flow",
    "@search", 42, null, "x.com/a/b/c"]) {
    assert.equal(normalizeHandle(s), null, String(s));
  }
});

test("claimCode: deterministic, bound to wallet + handle + issue time; another wallet's code never matches", async () => {
  const c = await claimCode(A, "@TraderJoe", 1_700_000_000_000);
  assert.match(c, /^nexus-[0-9a-f]{10}$/);
  assert.equal(await claimCode(A.toUpperCase().replace("0X", "0x"), "traderjoe", 1_700_000_000_000), c, "case of wallet / handle doesn't matter");
  assert.notEqual(await claimCode(B, "traderjoe", 1_700_000_000_000), c, "another wallet");
  assert.notEqual(await claimCode(A, "traderjo", 1_700_000_000_000), c, "another handle");
  assert.notEqual(await claimCode(A, "traderjoe", 1_700_000_000_001), c, "another issue time");
  assert.equal(await claimCode("0x12", "traderjoe", 1), null);
  assert.equal(await claimCode(A, "bad handle", 1), null);
  assert.equal(await claimCode(A, "traderjoe", "soon"), null);
});

test("xClaimMessage names handle, wallet, code and says it moves no funds", () => {
  const m = xClaimMessage("TraderJoe", A.toUpperCase(), "nexus-0123456789", 5);
  assert.match(m, /Handle: @traderjoe\n/);
  assert.match(m, new RegExp(`Wallet: ${A}\\n`));
  assert.match(m, /Code: nexus-0123456789\nIssued: 5\n/);
  assert.match(m, /moves no funds/);
  assert.doesNotMatch(m, /onchain|on-chain/i);
});

test("codeInText: its own word only, any case", () => {
  const c = "nexus-0a1b2c3d4e";
  assert.ok(codeInText(`trading perps. ${c}`, c));
  assert.ok(codeInText(`(${c.toUpperCase()})`, c));
  assert.ok(codeInText(c, c));
  assert.ok(!codeInText(`x${c}`, c));
  assert.ok(!codeInText(`${c}9`, c));
  assert.ok(!codeInText(`-${c}`, c));
  assert.ok(!codeInText("nexus-0a1b2c3d4f", c));
  assert.ok(!codeInText("", c));
  assert.ok(!codeInText(`${c}`, "nexus-.*"), "a code that isn't one is never a pattern");
});

test("claimFresh: 24h life, a little clock skew forward", () => {
  const t = 1_800_000_000_000;
  assert.ok(claimFresh(t, t));
  assert.ok(claimFresh(t - CLAIM_TTL_MS, t));
  assert.ok(!claimFresh(t - CLAIM_TTL_MS - 1, t));
  assert.ok(claimFresh(t + 60_000, t));
  assert.ok(!claimFresh(t + 3_600_000, t));
  assert.ok(!claimFresh(NaN, t));
});

test("judgeProof: author, freshness and code must all hold; spoofs refused", async () => {
  const now = 1_800_000_000_000, issuedAt = now - 3_600_000;
  const code = await claimCode(A, "traderjoe", issuedAt);
  const base = { handleKey: "traderjoe", code, issuedAt, now };
  assert.deepEqual(judgeProof({ ...base, proof: { via: "bio", handle: "TraderJoe", text: `perps. ${code}` } }), { ok: true });
  assert.deepEqual(judgeProof({ ...base, proof: { via: "post", handle: "traderjoe", text: `verifying ${code}`, postedAt: now - 60_000 } }), { ok: true });
  // Someone else's account holding the code.
  assert.equal(judgeProof({ ...base, proof: { via: "post", handle: "impostor", text: code, postedAt: now } }).error, "wrong_author");
  assert.equal(judgeProof({ ...base, proof: { via: "bio", handle: "traderjoe2", text: code } }).error, "wrong_author");
  // Another wallet's code in the right bio.
  const other = await claimCode(B, "traderjoe", issuedAt);
  assert.equal(judgeProof({ ...base, proof: { via: "bio", handle: "traderjoe", text: other } }).error, "code_not_found");
  // A post older than the code (a replay of an old proof).
  assert.equal(judgeProof({ ...base, proof: { via: "post", handle: "traderjoe", text: code, postedAt: issuedAt - 3_600_000 } }).error, "post_too_old");
  assert.equal(judgeProof({ ...base, proof: null }).error, "unread");
  for (const r of [judgeProof({ ...base, proof: { via: "bio", handle: "x", text: "" } })]) assert.doesNotMatch(r.hint, /onchain/i);
});

const call = (o) => ({ isPublic: true, symbol: "BTC", direction: "LONG", entryPrice: 100, stopLoss: 95, takeProfit: 107.5, ...o });

test("importedCalls: public imported calls only, one row per post (the first Nexus post of it)", () => {
  const rows = importedCalls([
    call({ id: "1", wallet: A, sourcePost: `https://x.com/TraderJoe/status/${ID1}`, publishedAt: 2000, gradedOutcome: "WIN", gradedR: 1.5 }),
    call({ id: "2", wallet: B, sourcePost: `https://x.com/TraderJoe/status/${ID1}`, publishedAt: 1000, gradedOutcome: "LOSS", gradedR: -1 }),
    call({ id: "3", wallet: A, sourcePost: `https://x.com/traderjoe/status/${ID2}`, publishedAt: 3000 }),
    call({ id: "4", wallet: A, sourcePost: `https://x.com/traderjoe/status/${ID3}`, isPublic: false }),
    call({ id: "5", wallet: A, sourcePost: `https://x.com/traderjoe/status/${ID3}`, duplicateOf: "x" }),
    call({ id: "6", wallet: A, sourcePost: `https://x.com/traderjoe/status/${ID3}`, holdersOnly: true }),
    call({ id: "7", wallet: A, sourcePost: "https://evil.com/traderjoe/status/1" }),
    call({ id: "8", wallet: A }),
    { resolution: true, sourcePost: `https://x.com/traderjoe/status/${ID3}`, isPublic: true, wallet: A },
  ]);
  assert.equal(rows.length, 2);
  const first = rows.find((r) => r.postId === ID1);
  assert.equal(first.wallet, B, "the earlier Nexus post wins, so a later importer can't re-time it");
  assert.equal(first.outcome, "LOSS");
  assert.equal(rows[0].postId, ID2, "newest first");
  assert.equal(rows[0].outcome, "OPEN");
  assert.ok(rows.every((r) => r.handle === "traderjoe"));
});

test("recordStats + handleRecord: counts, win rate, net R; unverified label by default", () => {
  const idx = importedCalls([
    call({ id: "1", wallet: A, sourcePost: `https://x.com/TraderJoe/status/${ID1}`, publishedAt: 1, gradedOutcome: "WIN", gradedR: 1.5 }),
    call({ id: "2", wallet: B, sourcePost: `https://x.com/TraderJoe/status/${ID2}`, publishedAt: 2, gradedOutcome: "LOSS", gradedR: -1 }),
    call({ id: "3", wallet: B, sourcePost: `https://x.com/TraderJoe/status/${ID3}`, publishedAt: 3, fillState: "EXPIRED", status: "EXPIRED" }),
    call({ id: "4", wallet: B, sourcePost: `https://x.com/SomeoneElse/status/${ID3}9`, publishedAt: 4, gradedOutcome: "WIN", gradedR: 2 }),
  ]);
  const rec = handleRecord(idx, "traderjoe");
  assert.deepEqual(rec.stats, { total: 3, closed: 2, wins: 1, losses: 1, open: 0, expired: 1, winRate: 0.5, netR: 0.5 });
  assert.equal(rec.label, UNVERIFIED_LABEL);
  assert.equal(rec.verified, null);
  assert.equal(rec.author, null);
  assert.equal(rec.importers, 2);
  assert.ok(rec.calls.every((c) => c.byAuthor === false));
  const lines = recordLines(rec);
  assert.equal(lines.label, UNVERIFIED_LABEL);
  assert.equal(lines.winRate, "50%");
  assert.equal(lines.netR, "+0.50R");
  assert.equal(lines.counts, "3 imported calls · 2 closed · 1 expired unfilled");

  const v = handleRecord(idx, "traderjoe", { handle: "traderjoe", wallet: A, at: 9, via: "bio" });
  assert.equal(v.label, VERIFIED_LABEL);
  assert.deepEqual(v.verified, { wallet: A, at: 9, via: "bio" });
  assert.deepEqual(v.calls.filter((c) => c.byAuthor).map((c) => c.id), ["1"]);
  assert.equal(v.author.total, 1);
  assert.equal(v.stats.total, 3, "the whole record stays; the author's part is shown apart");
  assert.match(recordLines(v).label, /^Verified author · 0xaaaa…aaaa$/);
  // A binding for another handle verifies nothing here.
  assert.equal(handleRecord(idx, "traderjoe", { handle: "someoneelse", wallet: A }).verified, null);
  // Nothing closed = no win rate / net R, never 0.
  assert.deepEqual(recordStats([]), { total: 0, closed: 0, wins: 0, losses: 0, open: 0, expired: 0, winRate: null, netR: null });
  assert.equal(recordLines(handleRecord([], "nobody")).netR, "—");
});

test("isVerifiedAuthor: the call's wallet must be the one bound to the handle its post names", () => {
  const handles = { traderjoe: { handle: "traderjoe", wallet: A } };
  const t = { sourcePost: `https://x.com/TraderJoe/status/${ID1}`, wallet: A.toUpperCase().replace("0X", "0x") };
  assert.ok(isVerifiedAuthor(t, handles));
  assert.ok(!isVerifiedAuthor({ ...t, wallet: B }, handles), "someone else importing the handle's post");
  assert.ok(!isVerifiedAuthor({ ...t, sourcePost: `https://x.com/other/status/${ID1}` }, handles));
  assert.ok(!isVerifiedAuthor(t, null), "unread store = no mark");
  assert.ok(!isVerifiedAuthor({ wallet: A }, handles));
});

test("bindHandle: a later valid claim by another wallet moves the handle, and the move is logged", () => {
  let doc = bindHandle(null, { handleKey: "traderjoe", display: "TraderJoe", wallet: A, via: "bio", now: 1 });
  assert.equal(doc.handles.traderjoe.wallet, A);
  doc = bindHandle(doc, { handleKey: "traderjoe", display: "TraderJoe", wallet: B, via: "post", proofUrl: "u", now: 2 });
  assert.equal(doc.handles.traderjoe.wallet, B);
  assert.deepEqual(doc.log.at(-1), { handle: "traderjoe", wallet: B, via: "post", at: 2, from: A });
  for (let i = 0; i < XHANDLE_LOG_MAX + 5; i++) doc = bindHandle(doc, { handleKey: "h" + i, display: "h", wallet: A, via: "bio", now: i });
  assert.equal(doc.log.length, XHANDLE_LOG_MAX);
});

test("handleOfCall reads only the canonical link", () => {
  assert.deepEqual(handleOfCall({ sourcePost: `https://x.com/TraderJoe/status/${ID1}` }), { key: "traderjoe", display: "TraderJoe", id: ID1, url: `https://x.com/TraderJoe/status/${ID1}` });
  assert.equal(handleOfCall({}), null);
});

// ── Share card ────────────────────────────────────────────────────────────────────────────────────────────────────
import { handleShareCard, CARD_GRADED_LINE, CARD_PICKED_LINE, CARD_VERIFY_LINE, CARD_UNREAD_LABEL } from "./xHandle.mjs";

const NOW_CARD = Date.UTC(2026, 11, 18, 12);
const stats = (o) => ({ total: 0, closed: 0, wins: 0, losses: 0, open: 0, expired: 0, winRate: null, netR: null, ...o });
const recOf = (o) => ({ handle: "apextape", display: "ApexTape", importers: 3, stats: stats({ total: 12, closed: 10, wins: 6, losses: 4, open: 2, winRate: 0.6, netR: 3.25 }), author: null, verified: null, verifiedUnread: false, calls: [], ...o });
const drawn = (c) => [c.brand, c.handle, c.badge, c.slice, c.status, c.whole, ...c.footer, ...c.stats.flat(), c.asOf].filter(Boolean).join(" | ");

test("share card: unverified = the whole record, labelled community-imported, never a self-claim", () => {
  const c = handleShareCard(recOf({}), { now: NOW_CARD });
  assert.equal(c.handle, "@ApexTape");
  assert.equal(c.verified, false);
  assert.equal(c.badge, "Community-imported · unverified");
  assert.equal(c.slice, "IMPORTED BY 3 WALLETS");
  assert.deepEqual(c.stats, [["Imported", "12"], ["Closed", "10"], ["Win %", "60%"], ["Net R", "+3.25R"]]);
  assert.equal(c.netTone, "pos");
  assert.equal(c.status, "6 won · 4 lost · 2 open");
  assert.equal(c.whole, null);
  assert.deepEqual(c.footer, [CARD_GRADED_LINE, CARD_PICKED_LINE]);
  assert.doesNotMatch(drawn(c), /verified author/i, "an unverified card never says verified author");
  assert.equal(c.fileName, "nexus-x-apextape-record.png");
  assert.equal(c.asOf, "2026-12-18");
  assert.equal(handleShareCard(recOf({ importers: 1 }), { now: NOW_CARD }).slice, "IMPORTED BY 1 WALLET");
});

test("share card: verified leads with the author's own slice + the badge; the whole record is one named line", () => {
  const c = handleShareCard(recOf({
    verified: { wallet: "0x" + "ab".repeat(20), at: NOW_CARD - 86_400_000, via: "bio" },
    author: stats({ total: 4, closed: 3, wins: 1, losses: 2, open: 1, winRate: 1 / 3, netR: -0.5 }),
  }), { now: NOW_CARD });
  assert.equal(c.verified, true);
  assert.equal(c.badge, "Verified author");
  assert.equal(c.slice, "POSTED BY THE VERIFIED WALLET");
  assert.deepEqual(c.stats, [["Imported", "4"], ["Closed", "3"], ["Win %", "33%"], ["Net R", "−0.50R"]], "the author's slice, not the community's better one");
  assert.equal(c.netTone, "neg");
  assert.equal(c.status, "1 won · 2 lost · 1 open");
  assert.match(c.whole, /^Whole record, community imports included: 12 imported · 10 closed · 60% won · \+3\.25R$/);
  assert.deepEqual(c.footer, [CARD_GRADED_LINE, CARD_VERIFY_LINE]);
  assert.match(CARD_VERIFY_LINE, /Not that the calls are good/);
});

test("share card: an unread binding is never shown as verified", () => {
  const c = handleShareCard(recOf({ verifiedUnread: true, verified: null }), { now: NOW_CARD });
  assert.equal(c.verified, false);
  assert.equal(c.badge, CARD_UNREAD_LABEL);
  assert.match(c.badge, /shown as unverified/);
  // a binding with no author slice can't lead with one either
  assert.equal(handleShareCard(recOf({ verified: { wallet: "0x" + "ab".repeat(20) }, author: null }), { now: NOW_CARD }).verified, false);
});

test("share card: zero closed calls print dashes and say so; nothing imported = no card", () => {
  const open = handleShareCard(recOf({ stats: stats({ total: 3, open: 2, expired: 1 }) }), { now: NOW_CARD });
  assert.deepEqual(open.stats, [["Imported", "3"], ["Closed", "0"], ["Win %", "—"], ["Net R", "—"]]);
  assert.equal(open.netTone, "none");
  assert.equal(open.status, "No closed calls yet · 2 open · 1 expired unfilled");
  assert.doesNotMatch(drawn(open), /0%|0\.00R/, "no closed call never reads as 0% or 0R");
  // verified wallet that hasn't posted its own call yet: its slice is empty, said plainly; the whole record still shows
  const v = handleShareCard(recOf({ verified: { wallet: "0x" + "cd".repeat(20) }, author: stats({}) }), { now: NOW_CARD });
  assert.equal(v.verified, true);
  assert.equal(v.status, "No calls posted by the verified wallet yet");
  assert.deepEqual(v.stats.map(([, x]) => x), ["0", "0", "—", "—"]);
  assert.match(v.whole, /12 imported/);
  assert.equal(handleShareCard(recOf({ stats: stats({}) })), null);
  assert.equal(handleShareCard(null), null);
  assert.equal(handleShareCard(recOf({ stats: stats({ total: 2, closed: 2, wins: 1, losses: 1, winRate: 0.5, netR: 0 }) }), { now: NOW_CARD }).netTone, "none", "a 0R net is ink");
});

test("share card: never says onchain, proven or edge; the page mounts the button", async () => {
  const cards = [
    handleShareCard(recOf({}), { now: NOW_CARD }),
    handleShareCard(recOf({ verified: { wallet: "0x" + "ab".repeat(20) }, author: stats({ total: 1, closed: 1, wins: 1, winRate: 1, netR: 1.5 }) }), { now: NOW_CARD }),
  ];
  for (const c of cards) {
    const words = drawn(c).toLowerCase();
    for (const bad of ["onchain", "on-chain", "anchored", "proven", "edge", "guaranteed"]) assert.ok(!words.includes(bad), bad);
    assert.match(words, /posted on nexus, never from the x post/);
  }
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../pages/feed/XHandle.tsx", import.meta.url), "utf8");
  assert.match(page, /<XHandleShareButton rec=\{rec\} \/>/);
  const comp = await readFile(new URL("../components/XHandleShareCard.tsx", import.meta.url), "utf8");
  assert.match(comp, /handleShareCard\(/, "the card's words come from the tested rules");
  assert.match(comp, /logo-mark\.png/, "the real Nexus mark");
  assert.match(comp, /Libre Baskerville/, "the handle in the serif");
  assert.doesNotMatch(comp, /#[0-9a-fA-F]{6}\b/, "theme tokens only");
});
