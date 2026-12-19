// Run: node --test workers/nexus-lab-api/routes-xhandle.test.mjs
// GET /x/handle/:handle (an X handle's imported record) + POST /x/claim (verify a handle), and the /feed mark.
// No real network: fetch is injected; KV is an in-memory map.
import test from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { handleXHandle, shapeXUser, FX_USER_API } from "./routes-xhandle.mjs";
import { FX_API } from "./routes-xpost.mjs";
import { handleFeed } from "./routes-feed.mjs";
import { withCleanSource } from "./labWrite.mjs";
import { claimCode, xClaimMessage, XHANDLES_KEY, UNVERIFIED_LABEL, VERIFIED_LABEL, XREAD_RETRY } from "../../app/lib/xHandle.mjs";

const acct = privateKeyToAccount("0x" + "11".repeat(32));
const other = privateKeyToAccount("0x" + "22".repeat(32));
const W = acct.address.toLowerCase();
const W2 = other.address.toLowerCase();
const NOW = 1_800_000_000_000;
const ISSUED = NOW - 600_000;
const POST_ID = "1950000000000000000"; // a 2025 post
const NEW_POST = (() => { const t = BigInt(NOW - 60_000) - 1288834974657n; return String(t << 22n); })(); // posted after ISSUED

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return {
    m,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, v); },
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
  };
}
const req = (path, { origin = "https://trade.nexustradinglabs.com", method = "GET", body, ip = "1.2.3.4" } = {}) =>
  new Request(`https://og.nexustradinglabs.com${path}`, {
    method, headers: { ...(origin ? { Origin: origin } : {}), "CF-Connecting-IP": ip, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const parts = (path) => new URL(`https://x${path}`).pathname.split("/").filter(Boolean);
const noLimit = () => false;
const noLock = async (_env, _key, fn) => fn();
const res = (status, body) => new Response(JSON.stringify(body), { status });
async function call(path, env, deps = {}, opts) {
  const r = await handleXHandle(parts(path), req(path, opts), env, {
    cache: null, now: () => NOW, overRead: noLimit, overClaimIp: noLimit, overClaimHandle: noLimit, lock: noLock, ...deps,
  });
  return r && { status: r.status, body: await r.json() };
}
const thesis = (o) => ({ isPublic: true, symbol: "BTC", direction: "SHORT", entryPrice: 45060, stopLoss: 45510, takeProfit: 44385, ...o });
const LAB = {
  [`lab:${W}`]: { theses: [
    thesis({ id: "a", sourcePost: `https://x.com/TraderJoe/status/${POST_ID}`, publishedAt: 10, gradedOutcome: "WIN", gradedR: 1.5 }),
    thesis({ id: "b", publishedAt: 11 }),
  ] },
  [`lab:${W2}`]: { theses: [
    thesis({ id: "c", sourcePost: `https://x.com/traderjoe/status/${POST_ID.slice(0, -1)}1`, publishedAt: 12, gradedOutcome: "LOSS", gradedR: -1, sourceVerified: true }),
  ] },
};
async function claimBody(account, { handle = "TraderJoe", issuedAt = ISSUED, postUrl, wallet } = {}) {
  const w = (wallet || account.address).toLowerCase();
  const code = await claimCode(w, handle, issuedAt);
  const sig = await account.signMessage({ message: xClaimMessage(handle.toLowerCase(), w, code, issuedAt) });
  return { code, body: { handle, wallet: w, issuedAt, sig, ...(postUrl ? { postUrl } : {}) } };
}
const bio = (text, screen_name = "TraderJoe") => ({ code: 200, user: { screen_name, id: "77", description: text } });

test("not our route = null", async () => {
  assert.equal(await handleXHandle(["x", "post", "1"], req("/x/post/1"), {}, { cache: null }), null);
  assert.equal(await handleXHandle(["feed"], req("/feed"), {}, { cache: null }), null);
});

test("GET /x/handle: the record from every wallet's imported calls, unverified by default; any spelling of the handle", async () => {
  const env = { LAB_STORE: kv(LAB) };
  for (const h of ["traderjoe", "@TraderJoe", encodeURIComponent("https://x.com/TraderJoe")]) {
    const r = await call(`/x/handle/${h}`, env);
    assert.equal(r.status, 200, h);
    assert.equal(r.body.handle, "traderjoe");
    assert.equal(r.body.label, UNVERIFIED_LABEL);
    assert.deepEqual([r.body.stats.total, r.body.stats.closed, r.body.stats.wins, r.body.stats.netR], [2, 2, 1, 0.5]);
    assert.equal(r.body.importers, 2);
    assert.equal(r.body.verifiedUnread, false);
  }
  const none = await call("/x/handle/nobody_here", env);
  assert.equal(none.status, 200);
  assert.equal(none.body.stats.total, 0);
  assert.equal((await call("/x/handle/bad.handle", env)).status, 400);
  assert.equal((await call("/x/handle/traderjoe", env, {}, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("/x/handle/traderjoe", env, { overRead: () => true })).status, 429);
});

test("GET /x/handle: an unreadable binding store says so, never 'unverified'", async () => {
  const store = kv(LAB);
  const get = store.get;
  store.get = async (k) => { if (k === XHANDLES_KEY) throw new Error("kv down"); return get(k); };
  const r = await call("/x/handle/traderjoe", { LAB_STORE: store });
  assert.equal(r.status, 200);
  assert.equal(r.body.verifiedUnread, true);
});

test("POST /x/claim via the bio: binds the handle, then the record and /feed say Verified author for that wallet's calls only", async () => {
  const env = { LAB_STORE: kv(LAB) };
  const { code, body } = await claimBody(acct);
  const seen = [];
  const r = await call("/x/claim", env, { fetchImpl: async (u) => { seen.push(u); return res(200, bio(`perps on Nexus ${code}`)); } }, { method: "POST", body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.binding.wallet, W);
  assert.equal(r.body.binding.via, "bio");
  assert.equal(r.body.binding.userId, "77");
  assert.deepEqual(seen, [FX_USER_API + "traderjoe"], "only fxtwitter, only this account");

  const rec = await call("/x/handle/traderjoe", env);
  assert.equal(rec.body.label, VERIFIED_LABEL);
  assert.deepEqual(rec.body.calls.filter((c) => c.byAuthor).map((c) => c.id), ["a"]);
  assert.equal(rec.body.author.total, 1);

  const feed = await handleFeed(["feed"], req("/feed"), env);
  const items = (await feed.json()).feed;
  assert.equal(items.find((t) => t.id === "a").sourceVerified, true);
  assert.equal(items.find((t) => t.id === "c").sourceVerified, undefined, "a stored client value never shows; another wallet's import isn't the author's");
  assert.equal(items.find((t) => t.id === "b").sourceVerified, true, "a native call by the verified wallet is marked too (was undefined before feat/native-call-verified-badge)");
});

test("POST /x/claim via a post: the post must be FROM the handle, newer than the code, and hold it", async () => {
  const env = { LAB_STORE: kv(LAB) };
  const { code, body } = await claimBody(acct, { postUrl: `https://x.com/TraderJoe/status/${NEW_POST}` });
  const tweet = (id, screen_name, text) => ({ code: 200, tweet: { id, text, author: { screen_name } } });
  const ok = await call("/x/claim", env, { fetchImpl: async (u) => (assert.equal(u, FX_API + NEW_POST), res(200, tweet(NEW_POST, "TraderJoe", `verifying ${code}`))) }, { method: "POST", body });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.binding.via, "post");
  assert.equal(ok.body.binding.proofUrl, `https://x.com/TraderJoe/status/${NEW_POST}`);

  // Spoof: an impostor's post carrying the code (the link says TraderJoe, the post's author is someone else).
  const env2 = { LAB_STORE: kv(LAB) };
  const spoof = await call("/x/claim", env2, { fetchImpl: async () => res(200, tweet(NEW_POST, "impostor", code)) }, { method: "POST", body });
  assert.equal(spoof.status, 422);
  assert.equal(spoof.body.error, "wrong_author");
  assert.equal(env2.LAB_STORE.m.has(XHANDLES_KEY), false, "nothing written");

  // Replay: an old post (before the code was issued).
  const old = await claimBody(acct, { postUrl: `https://x.com/TraderJoe/status/${POST_ID}` });
  const replay = await call("/x/claim", env2, { fetchImpl: async () => res(200, tweet(POST_ID, "TraderJoe", old.code)) }, { method: "POST", body: old.body });
  assert.equal(replay.body.error, "post_too_old");
});

test("POST /x/claim: spoof and mismatch are refused before anything is stored", async () => {
  const env = { LAB_STORE: kv(LAB) };
  const mine = await claimBody(acct);
  const theirs = await claimBody(other);
  // The bio holds ANOTHER wallet's code.
  const r1 = await call("/x/claim", env, { fetchImpl: async () => res(200, bio(theirs.code)) }, { method: "POST", body: mine.body });
  assert.equal(r1.body.error, "code_not_found");
  // Signed by another wallet than the one claimed.
  const forged = { ...mine.body, sig: theirs.body.sig };
  const r2 = await call("/x/claim", env, { fetchImpl: async () => { throw new Error("no read before the signature checks"); } }, { method: "POST", body: forged });
  assert.equal(r2.status, 401);
  // Signed for another handle.
  const otherHandle = await claimBody(acct, { handle: "someoneelse" });
  const r3 = await call("/x/claim", env, { fetchImpl: async () => { throw new Error("no read"); } }, { method: "POST", body: { ...otherHandle.body, handle: "TraderJoe" } });
  assert.equal(r3.status, 401);
  // The bio of a different account (fxtwitter answered for someone else).
  const r4 = await call("/x/claim", env, { fetchImpl: async () => res(200, bio(mine.code, "TraderJoe2")) }, { method: "POST", body: mine.body });
  assert.equal(r4.body.error, "wrong_author");
  // An expired code.
  const stale = await claimBody(acct, { issuedAt: NOW - 25 * 3_600_000 });
  const r5 = await call("/x/claim", env, { fetchImpl: async () => { throw new Error("no read"); } }, { method: "POST", body: stale.body });
  assert.equal(r5.body.error, "code_expired");
  // Solana / junk wallets, bad handles, GET, no origin.
  assert.equal((await call("/x/claim", env, {}, { method: "POST", body: { ...mine.body, wallet: "So1ana" } })).body.error, "evm_only");
  assert.equal((await call("/x/claim", env, {}, { method: "POST", body: { ...mine.body, handle: "no way" } })).body.error, "bad_handle");
  assert.equal((await call("/x/claim", env, {}, { method: "GET" })).status, 405);
  assert.equal((await call("/x/claim", env, {}, { method: "POST", body: mine.body, origin: null })).status, 403);
  assert.equal(env.LAB_STORE.m.has(XHANDLES_KEY), false);
});

test("POST /x/claim: rate limits per IP and per handle", async () => {
  const env = { LAB_STORE: kv(LAB) };
  const { body } = await claimBody(acct);
  const r = await call("/x/claim", env, { overClaimIp: () => true, fetchImpl: async () => { throw new Error("no read"); } }, { method: "POST", body });
  assert.equal(r.status, 429);
  const r2 = await call("/x/claim", env, { overClaimHandle: (k) => k === "traderjoe", fetchImpl: async () => { throw new Error("no read"); } }, { method: "POST", body });
  assert.equal(r2.status, 429);
  assert.match(r2.body.hint, /ten minutes/);
});

test("POST /x/claim: X down = 502 with a retry line, nothing written", async () => {
  const env = { LAB_STORE: kv(LAB) };
  const { body } = await claimBody(acct);
  for (const fetchImpl of [async () => { throw new Error("timeout"); }, async () => res(503, {}), async () => new Response("<html>", { status: 200 }), async () => res(200, { code: 200 })]) {
    const r = await call("/x/claim", env, { fetchImpl }, { method: "POST", body });
    assert.equal(r.status, 502);
    assert.equal(r.body.hint, XREAD_RETRY);
  }
  const gone = await call("/x/claim", env, { fetchImpl: async () => res(404, {}) }, { method: "POST", body });
  assert.equal(gone.status, 404);
  assert.equal(env.LAB_STORE.m.has(XHANDLES_KEY), false);
});

test("POST /x/claim: an unreadable store writes nothing (503); a later claim by another wallet moves the handle", async () => {
  const store = kv(LAB);
  const get = store.get;
  store.get = async (k) => { if (k === XHANDLES_KEY) throw new Error("kv down"); return get(k); };
  const a = await claimBody(acct);
  const r = await call("/x/claim", { LAB_STORE: store }, { fetchImpl: async () => res(200, bio(a.code)) }, { method: "POST", body: a.body });
  assert.equal(r.status, 503);
  assert.equal(store.m.has(XHANDLES_KEY), false);

  const env = { LAB_STORE: kv(LAB) };
  await call("/x/claim", env, { fetchImpl: async () => res(200, bio(a.code)) }, { method: "POST", body: a.body });
  const b = await claimBody(other);
  const moved = await call("/x/claim", env, { fetchImpl: async () => res(200, bio(b.code)) }, { method: "POST", body: b.body });
  assert.equal(moved.body.binding.wallet, W2);
  const doc = JSON.parse(env.LAB_STORE.m.get(XHANDLES_KEY));
  assert.equal(doc.log.at(-1).from, W);
});

test("shapeXUser: off-shape replies are null", () => {
  assert.equal(shapeXUser({ user: { screen_name: "bad name" } }), null);
  assert.equal(shapeXUser({}), null);
  assert.deepEqual(shapeXUser(bio("hi")), { via: "bio", handle: "TraderJoe", text: "hi", userId: "77" });
});

test("a client can never store sourceVerified", () => {
  assert.equal("sourceVerified" in withCleanSource({ id: "x", sourceVerified: true }), false);
  assert.equal(withCleanSource({ id: "x", sourcePost: "junk", sourceVerified: true }).sourcePost, undefined);
});

// ── GET /x/leaderboard ───────────────────────────────────────────────────────────────────────────────────────────────
function memCache() {
  const m = new Map();
  return { m, match: async (k) => (m.has(k.url) ? new Response(m.get(k.url)) : undefined), put: async (k, r) => { m.set(k.url, await r.text()); } };
}
const closedCalls = (handle, n, r, from = 1) => Array.from({ length: n }, (_, i) =>
  thesis({ id: `${handle}${i}`, sourcePost: `https://x.com/${handle}/status/19500000000000${String(from + i).padStart(5, "0")}`, publishedAt: 100 + i, gradedOutcome: r > 0 ? "WIN" : "LOSS", gradedR: r }));
const BOARD_LAB = {
  [`lab:${W}`]: { theses: [...closedCalls("TraderJoe", 5, 1.5), thesis({ id: "open1", sourcePost: `https://x.com/TraderJoe/status/1950000000000099999`, publishedAt: 500 })] },
  // W2 imports TraderJoe's posts too (community) + is the verified author of @slowhand with 2 closed calls.
  [`lab:${W2}`]: { theses: [...closedCalls("TraderJoe", 6, -1, 100), ...closedCalls("SlowHand", 2, 1.5, 200), ...closedCalls("NoClaim", 9, 1.5, 300)] },
  [XHANDLES_KEY]: { handles: {
    traderjoe: { handle: "traderjoe", display: "TraderJoe", wallet: W, via: "bio", at: 1 },
    slowhand: { handle: "slowhand", display: "SlowHand", wallet: W2, via: "post", at: 2 },
  }, log: [] },
};

test("GET /x/leaderboard: verified authors only, on their own slice; the floor; same numbers as /x/handle", async () => {
  const env = { LAB_STORE: kv(BOARD_LAB) };
  const r = await call("/x/leaderboard", env);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.min, 5);
  assert.deepEqual(r.body.ranked.map((x) => [x.rank, x.handle, x.closed, x.open, x.netR]), [[1, "traderjoe", 5, 1, 7.5]]);
  assert.deepEqual(r.body.unranked.map((x) => [x.handle, x.closed, x.needsLine]), [["slowhand", 2, "Needs 3 more closed calls to rank."]]);
  assert.ok(![...r.body.ranked, ...r.body.unranked].some((x) => x.handle === "noclaim"), "unclaimed handles never appear");
  // W2's six community imports of @TraderJoe (−6R) are in the handle's whole record but never in its rank.
  const page = await call("/x/handle/traderjoe", env);
  assert.equal(page.body.stats.netR, 1.5);
  assert.deepEqual([page.body.author.closed, page.body.author.netR, page.body.author.winRate], [r.body.ranked[0].closed, r.body.ranked[0].netR, r.body.ranked[0].winRate]);
});

test("GET /x/leaderboard: reads the SAME cached index as /x/handle (one build in 5 min)", async () => {
  const store = kv(BOARD_LAB);
  let scans = 0;
  const list = store.list;
  store.list = async (o) => { if (o.prefix === "lab:") scans++; return list(o); };
  const cache = memCache();
  await call("/x/handle/traderjoe", { LAB_STORE: store }, { cache });
  const board = await call("/x/leaderboard", { LAB_STORE: store }, { cache });
  assert.equal(scans, 1, "the board reused the handle page's cached index");
  assert.equal(board.body.ranked[0].handle, "traderjoe");
  assert.equal(cache.m.size, 1);
});

test("GET /x/leaderboard: unreadable bindings or records = 503, never an empty board; GET only; origin + rate limit", async () => {
  const store = kv(BOARD_LAB);
  const get = store.get;
  store.get = async (k) => { if (k === XHANDLES_KEY) throw new Error("kv down"); return get(k); };
  const r = await call("/x/leaderboard", { LAB_STORE: store });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "verified_unread");
  assert.equal(r.body.ranked, undefined);
  const broken = kv(BOARD_LAB);
  broken.list = async () => { throw new Error("list down"); };
  assert.equal((await call("/x/leaderboard", { LAB_STORE: broken })).body.error, "records_unread");
  const env = { LAB_STORE: kv(BOARD_LAB) };
  assert.equal((await call("/x/leaderboard", env, {}, { method: "POST", body: {} })).status, 405);
  assert.equal((await call("/x/leaderboard/extra", env)).status, 404);
  assert.equal((await call("/x/leaderboard", env, {}, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call("/x/leaderboard", env, { overRead: () => true })).status, 429);
  const empty = await call("/x/leaderboard", { LAB_STORE: kv({}) });
  assert.deepEqual([empty.status, empty.body.ranked, empty.body.unranked], [200, [], []]);
});

test("GET /x/verified/:handle: the binding alone, no record scan; unread = 503, never 'not verified'", async () => {
  const store = kv(BOARD_LAB);
  let listed = 0;
  const list = store.list;
  store.list = async (o) => { listed++; return list(o); };
  const yes = await call("/x/verified/@TraderJoe", { LAB_STORE: store });
  assert.equal(yes.status, 200);
  assert.deepEqual(yes.body, { handle: "traderjoe", verified: { wallet: W, at: 1 } });
  const no = await call("/x/verified/NoClaim", { LAB_STORE: store });
  assert.deepEqual(no.body, { handle: "noclaim", verified: null });
  assert.equal(listed, 0, "no lab:* scan");
  assert.equal((await call("/x/verified/not%20a%20handle", { LAB_STORE: store })).status, 400);
  assert.equal((await call("/x/verified/joe", { LAB_STORE: store }, {}, { method: "POST" })).status, 405);
  assert.equal((await call("/x/verified/joe", { LAB_STORE: store }, { overRead: () => true })).status, 429);
  const down = kv(BOARD_LAB);
  down.get = async () => { throw new Error("kv down"); };
  const r = await call("/x/verified/traderjoe", { LAB_STORE: down });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "verified_unread");
});
