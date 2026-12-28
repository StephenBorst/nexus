// Run: node --test app/lib/xHandle.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeHandle, parseHandleLookup, handleOfCall, claimCode, xClaimMessage, codeInText, claimFresh, judgeProof, importedCalls,
  recordStats, handleRecord, isVerifiedAuthor, bindHandle, recordLines, CLAIM_TTL_MS, UNVERIFIED_LABEL, VERIFIED_LABEL,
  XHANDLE_LOG_MAX, verifiedLeaderboard, xBoardRowView, needsLine, X_RANK_MIN_CLOSED,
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
  assert.match(comp, /Manrope/, "the handle in Manrope");
  assert.doesNotMatch(comp, /Libre Baskerville|SERIF/, "no serif on the card");
  assert.doesNotMatch(comp, /#[0-9a-fA-F]{6}\b/, "theme tokens only");
});

// ── Verified X authors leaderboard ───────────────────────────────────────────────────────────────────────────────────
const C1 = "0x" + "c".repeat(40), D1 = "0x" + "d".repeat(40), E1 = "0x" + "e".repeat(40);
let postSeq = 1n;
const pid = () => String(1_868_100_000_000_000_000n + postSeq++);
// n closed calls on @handle by `wallet`, each with its own R (an array) or WIN/LOSS by sign; `open` adds open ones.
function calls(handle, wallet, rs, { open = 0, at = 100 } = {}) {
  const out = rs.map((r, i) => ({
    wallet, isPublic: true, id: `${handle}-${wallet.slice(2, 4)}-${i}`, sourcePost: `https://x.com/${handle}/status/${pid()}`, publishedAt: at + i,
    symbol: "PERP_BTC_USDC", direction: "LONG", gradedOutcome: r > 0 ? "WIN" : "LOSS", gradedR: r,
  }));
  for (let i = 0; i < open; i++) out.push({ wallet, isPublic: true, id: `${handle}-o${i}`, sourcePost: `https://x.com/${handle}/status/${pid()}`, publishedAt: at + 50 + i, symbol: "PERP_ETH_USDC", direction: "SHORT" });
  return out;
}
const bind = (handle, wallet, display = handle) => [handle.toLowerCase(), { handle: handle.toLowerCase(), display, wallet, via: "bio", at: 1 }];

test("verifiedLeaderboard: only claimed handles, ranked on the verified wallet's OWN calls; community imports never count", () => {
  const index = importedCalls([
    ...calls("Alice", A, [1.5, 1.5, -1, 1.5, -1]),            // Alice's own: 5 closed, +2.5R
    ...calls("Alice", B, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]),     // community imports of Alice: +9R, must NOT count
    ...calls("Ghost", C1, [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]),    // never claimed: never listed
    ...calls("Bob", D1, [-1, -1, -1, 1.5, -1]),               // Bob's own: −2.5R
  ]);
  const board = verifiedLeaderboard(index, Object.fromEntries([bind("Alice", A), bind("Bob", D1)]));
  assert.deepEqual(board.ranked.map((r) => [r.handle, r.rank, r.closed, r.netR]), [["alice", 1, 5, 2.5], ["bob", 2, 5, -2.5]]);
  assert.equal(board.unranked.length, 0);
  assert.ok(![...board.ranked, ...board.unranked].some((r) => r.handle === "ghost"), "an unclaimed handle is never listed");
  // The board's numbers ARE the handle page's verified slice (one function, so they can't disagree).
  const page = handleRecord(index, "alice", Object.fromEntries([bind("Alice", A)]).alice);
  assert.equal(board.ranked[0].netR, page.author.netR);
  assert.equal(board.ranked[0].closed, page.author.closed);
  assert.equal(board.ranked[0].winRate, page.author.winRate);
  assert.notEqual(page.stats.netR, page.author.netR, "the whole (community) record differs and is not what ranks");
  // Losses included: no net-positive filter.
  assert.ok(board.ranked.some((r) => r.netR < 0));
});

test("verifiedLeaderboard: the closed-call floor; open and expired calls don't count toward it", () => {
  assert.equal(X_RANK_MIN_CLOSED, 5);
  const index = importedCalls([
    ...calls("Four", A, [1.5, 1.5, 1.5, 1.5], { open: 3 }),   // 4 closed + 3 open = unranked
    ...calls("Five", B, [-1, -1, -1, -1, -1]),                // 5 closed = ranked, even at −5R
  ]);
  const board = verifiedLeaderboard(index, Object.fromEntries([bind("Four", A), bind("Five", B), bind("Empty", C1)]));
  assert.deepEqual(board.ranked.map((r) => r.handle), ["five"]);
  assert.deepEqual(board.unranked.map((r) => [r.handle, r.closed, r.needs, r.rank]), [["four", 4, 1, null], ["empty", 0, 5, null]]);
  assert.equal(board.unranked[0].needsLine, "Needs 1 more closed call to rank.");
  assert.equal(board.unranked[1].needsLine, "Needs 5 more closed calls to rank.");
  assert.equal(needsLine(2, 3), "Needs 1 more closed call to rank.");
  // A floor of 3 (one constant) moves the line without touching anything else.
  assert.deepEqual(verifiedLeaderboard(index, Object.fromEntries([bind("Four", A)]), { min: 3 }).ranked.map((r) => r.handle), ["four"]);
});

test("verifiedLeaderboard: ties break on Net R, then more closed calls, then win rate, then the handle", () => {
  const index = importedCalls([
    ...calls("zed", A, [1, 1, 1, 1, -1]),               // +3R, 5 closed, 80%
    ...calls("amy", B, [1, 1, 1, 1, -1]),               // +3R, 5 closed, 80% → beats zed on the handle
    ...calls("max", C1, [1.5, 1.5, 1.5, 1.5, -1, -1, -1]), // +3R, 7 closed at 57% → first among the +3R (count before win rate)
    ...calls("kim", D1, [2, 2, 1, -1, -1]),             // +3R, 5 closed, 60% → after amy/zed
    ...calls("top", E1, [1.5, 1.5, 1.5, 1.5, 1.5]),     // +7.5R
  ]);
  const handles = Object.fromEntries([bind("zed", A), bind("amy", B), bind("max", C1), bind("kim", D1), bind("top", E1)]);
  assert.deepEqual(verifiedLeaderboard(index, handles).ranked.map((r) => r.handle), ["top", "max", "amy", "zed", "kim"]);
  // Same input, any key order → same board.
  const shuffled = Object.fromEntries(Object.entries(handles).reverse());
  assert.deepEqual(verifiedLeaderboard(index, shuffled).ranked.map((r) => r.rank + r.handle), ["1top", "2max", "3amy", "4zed", "5kim"]);
});

test("verifiedLeaderboard: a moved handle ranks only the NEW wallet's calls; a broken binding is skipped", () => {
  const index = importedCalls([...calls("Moved", A, [1.5, 1.5, 1.5, 1.5, 1.5]), ...calls("Moved", B, [-1, 1.5])]);
  const board = verifiedLeaderboard(index, Object.fromEntries([bind("Moved", B), ["bad", { handle: "bad", wallet: "nope" }], ["mismatch", { handle: "other", wallet: A }]]));
  assert.deepEqual(board.ranked, []);
  assert.deepEqual(board.unranked.map((r) => [r.handle, r.closed, r.netR]), [["moved", 2, 0.5]]);
  assert.deepEqual(verifiedLeaderboard(index, null), { ranked: [], unranked: [], min: 5 });
});

test("xBoardRowView: finished words, links to the handle page, Net R signed", () => {
  const v = xBoardRowView({ handle: "alice", display: "Alice", closed: 7, winRate: 4 / 7, netR: 2.5, rank: 1 });
  assert.deepEqual(v, { key: "alice", rank: "#1", handle: "@Alice", href: "/feed/x/Alice", closed: "7", winRate: "57%", netR: "+2.50R", netTone: "pos", note: null });
  const u = xBoardRowView({ handle: "bob", display: "Bob", closed: 2, winRate: 0, netR: -2, rank: null, needsLine: "Needs 3 more closed calls to rank." });
  assert.equal(u.rank, "—");
  assert.equal(u.netR, "−2.00R");
  assert.equal(u.netTone, "neg");
  assert.equal(u.note, "Needs 3 more closed calls to rank.");
  assert.equal(xBoardRowView({ handle: "e", closed: 0, winRate: null, netR: null, rank: null }).winRate, "—");
});


test("parseHandleLookup: strip leading @ and whitespace, validate [A-Za-z0-9_]{1,15}, reject invalid/reserved", () => {
  assert.equal(parseHandleLookup("@elonmusk"), "elonmusk");
  assert.equal(parseHandleLookup("@@elonmusk"), "elonmusk");
  assert.equal(parseHandleLookup("  trader_01  "), "trader_01");
  assert.equal(parseHandleLookup("@TraderJoe_99"), "TraderJoe_99");
  assert.equal(parseHandleLookup("a"), "a");
  assert.equal(parseHandleLookup("123456789012345"), "123456789012345"); // 15 chars

  // Invalid / non-handles
  assert.equal(parseHandleLookup(""), null);
  assert.equal(parseHandleLookup("   "), null);
  assert.equal(parseHandleLookup("@"), null);
  assert.equal(parseHandleLookup("@@"), null);
  assert.equal(parseHandleLookup(null), null);
  assert.equal(parseHandleLookup(123), null);
  assert.equal(parseHandleLookup("toolonghandletoolong"), null); // > 15 chars
  assert.equal(parseHandleLookup("trader.joe"), null); // invalid char dot
  assert.equal(parseHandleLookup("trader-joe"), null); // invalid char hyphen
  assert.equal(parseHandleLookup("trader joe"), null); // whitespace inside
  assert.equal(parseHandleLookup("@home"), null); // reserved
  assert.equal(parseHandleLookup("search"), null); // reserved
  assert.equal(parseHandleLookup("https://x.com/traderjoe"), "traderjoe"); // a pasted profile link opens it too
});

// ── Import from X: verified badge before submit ──
import { lookupVerified, importBadge, verifiedOf, VERIFY_LOOKUP_MS, IMPORT_VERIFIED_ON, SHARE_TIP } from "./xHandle.mjs";

const VW = "0x" + "ab".repeat(20);
const okFetch = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });

test("verifiedOf: only a binding of this handle to an EVM wallet", () => {
  assert.deepEqual(verifiedOf({ handle: "joe", wallet: VW, at: 5 }, "joe"), { wallet: VW, at: 5 });
  assert.equal(verifiedOf({ handle: "other", wallet: VW }, "joe"), null);
  assert.equal(verifiedOf({ handle: "joe", wallet: "not-a-wallet" }, "joe"), null);
  assert.equal(verifiedOf(null, "joe"), null);
});

test("lookupVerified: verified / unclaimed / unread (error, off-shape, other handle)", async () => {
  assert.deepEqual(await lookupVerified("@Joe", { api: "A", fetchImpl: okFetch({ handle: "joe", verified: { wallet: VW, at: 1 } }) }),
    { state: "verified", handle: "joe", wallet: VW });
  assert.deepEqual(await lookupVerified("Joe", { api: "A", fetchImpl: okFetch({ handle: "joe", verified: null }) }), { state: "unclaimed", handle: "joe" });
  for (const f of [okFetch({ error: "verified_unread" }, 503), okFetch({ handle: "other", verified: null }), okFetch({ nope: 1 }),
    okFetch({ handle: "joe", verified: { wallet: "x" } }), async () => { throw new Error("offline"); }]) {
    assert.equal((await lookupVerified("joe", { api: "A", fetchImpl: f })).state, "unread");
  }
  assert.equal((await lookupVerified("not a handle!", { api: "A", fetchImpl: okFetch({}) })).state, "unread");
  let url = null;
  await lookupVerified("Joe", { api: "https://og", fetchImpl: async (u) => { url = u; return new Response("{}"); } });
  assert.equal(url, "https://og/x/verified/joe");
});

test("lookupVerified: a slow answer times out as unread (fail open), and the request is aborted", async () => {
  let aborted = false;
  const slow = (_u, init) => new Promise((resolve) => {
    init?.signal?.addEventListener("abort", () => { aborted = true; });
    setTimeout(() => resolve(new Response(JSON.stringify({ handle: "joe", verified: { wallet: VW } }))), 200);
  });
  const t0 = Date.now();
  const r = await lookupVerified("joe", { api: "A", fetchImpl: slow, timeoutMs: 20 });
  assert.equal(r.state, "unread");
  assert.ok(Date.now() - t0 < 150, "returned at the timeout, not when the server answered");
  assert.equal(aborted, true);
  assert.ok(VERIFY_LOOKUP_MS <= 3000, "the dialog never waits long");
});

test("importBadge: Verified author only for the bound wallet; others see the handle is verified; else nothing", () => {
  const v = { state: "verified", handle: "joe", wallet: VW };
  assert.equal(importBadge(v, "Joe", VW.toUpperCase().replace("0X", "0x")).badge, VERIFIED_LABEL);
  const other = importBadge(v, "joe", "0x" + "cd".repeat(20));
  assert.equal(other.badge, IMPORT_VERIFIED_ON);
  assert.match(other.line, /community import/);
  assert.equal(importBadge(v, "joe", null).badge, IMPORT_VERIFIED_ON);
  assert.equal(importBadge(v, "someoneelse", VW), null, "a lookup for an older link never shows");
  assert.equal(importBadge({ state: "unclaimed", handle: "joe" }, "joe", VW), null);
  assert.equal(importBadge({ state: "unread", handle: "joe" }, "joe", VW), null);
  assert.equal(importBadge(null, "joe", VW), null);
  for (const s of [VERIFIED_LABEL, IMPORT_VERIFIED_ON, other.line, importBadge(v, "joe", VW).line, SHARE_TIP]) {
    assert.doesNotMatch(s, /\b(proven|edge|good|best|trusted)\b/i, s);
  }
  assert.ok(SHARE_TIP.length <= 48, "one line at 360 px");
});

// ── Post-claim nudge + posted confirmation line ──
import { claimNudgeLabel, postedRecordLine } from "./xHandle.mjs";

test("claimNudgeLabel: 'first' only when the verified wallet has no calls; unread never says first", () => {
  assert.equal(claimNudgeLabel(0), "Import your first X post");
  assert.equal(claimNudgeLabel(3), "Import another X post");
  assert.equal(claimNudgeLabel(null), "Import an X post");
  assert.equal(claimNudgeLabel(undefined), "Import an X post");
});

test("postedRecordLine: verified record only for the bound wallet; community imports labelled; unread says nothing", () => {
  const v = { state: "verified", handle: "joe", wallet: VW };
  assert.deepEqual(postedRecordLine(v, "Joe", "0x" + "AB".repeat(20)),
    { verified: true, line: "Counts on @Joe’s verified record." });
  const other = postedRecordLine(v, "joe", "0x" + "cd".repeat(20));
  assert.equal(other.verified, false);
  assert.match(other.line, /^Community import/);
  assert.equal(postedRecordLine(v, "joe", null).verified, false);
  const unclaimed = postedRecordLine({ state: "unclaimed", handle: "joe" }, "@joe", VW);
  assert.match(unclaimed.line, /^Community import/);
  assert.doesNotMatch(unclaimed.line, /verified record/);
  assert.equal(postedRecordLine({ state: "unread", handle: "joe" }, "joe", VW), null);
  assert.equal(postedRecordLine(v, "someoneelse", VW), null, "a lookup for an older link never speaks");
  assert.equal(postedRecordLine(null, "joe", VW), null);
  for (const s of [other.line, unclaimed.line, claimNudgeLabel(0)]) assert.doesNotMatch(s, /\b(proven|edge|good|best|trusted)\b/i, s);
});

test("wiring: the claim box nudges after a fresh claim, the dialog speaks the record line, no stray $ in JSX copy", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../pages/feed/XHandle.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../components/XImportDialog.tsx", import.meta.url), "utf8");
  assert.match(page, /mine && justVerified[\s\S]{0,200}claimNudgeLabel\(authorTotal\)/);
  assert.match(page, /onImport=\{\(\) => setImportOpen\(true\)\}/);
  assert.doesNotMatch(page, />Claim @\$\{/, "JSX text renders ${…} literally");
  assert.doesNotMatch(page, /1\. Add this code to @\$\{/);
  assert.match(dialog, /postedRecordLine\(lookup, handleNow, walletAddress\)/);
  assert.match(dialog, /\{recordLine\.line\}/);
});

import { earlierImportsLine } from "./xHandle.mjs";

test("earlierImportsLine: counts the wallet's earlier imports once verified; none or unread = no line", () => {
  assert.equal(earlierImportsLine(1, "Joe"), "Your 1 earlier import from @Joe now counts as verified.");
  assert.equal(earlierImportsLine(3, "Joe"), "Your 3 earlier imports from @Joe now count as verified.");
  for (const n of [0, null, undefined, -1, NaN]) assert.equal(earlierImportsLine(n, "Joe"), null, String(n));
  assert.equal(earlierImportsLine(2, ""), null);
});

test("wiring: the claim box says the earlier-imports line only after a fresh claim", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../pages/feed/XHandle.tsx", import.meta.url), "utf8");
  assert.match(page, /mine && justVerified[\s\S]{0,400}earlierImportsLine\(authorTotal, display\)/);
});

test("parseHandleLookup: pasted profile and post links, trailing slash, typed case kept, reserved paths still rejected", () => {
  assert.equal(parseHandleLookup("https://x.com/TraderJoe_99/"), "TraderJoe_99");
  assert.equal(parseHandleLookup("x.com/traderjoe"), "traderjoe");
  assert.equal(parseHandleLookup("https://twitter.com/traderjoe?s=20"), "traderjoe");
  assert.equal(parseHandleLookup("https://x.com/traderjoe/status/1234567890123456789"), "traderjoe");
  assert.equal(parseHandleLookup("https://x.com/home"), null);
  assert.equal(parseHandleLookup("https://x.com/i/status/1234567890123456789"), null);
  assert.equal(parseHandleLookup("https://evil.com/traderjoe"), null);
});
