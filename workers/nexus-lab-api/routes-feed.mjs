// ── Feed / comments / reactions routes ──
// The public thesis feed, the $NEXUS holders-only feed (signature + on-chain balance
// gated), and per-thesis comments and reactions.
//
// Fourth and FINAL family in this migration (rules in shared.mjs). Everything left in
// index.js after this either moves funds (trade / deposit / withdraw / sub) or is
// wallet-authed agent control — those stay put deliberately: they're only reachable
// through live wallet flows that can't be exercised from a dev machine, so the
// line-count win is not worth the risk without a staging environment.
//
// ⚠️ Pure move — logic byte-identical to what shipped.
// (Since 2026-10-16 every write here — comment, comment delete, reaction, take, take delete —
// needs the wallet's Lab signature: socialAuth.mjs.)
import { json, recoverEthAddress, holdersRoomMessage, appendNotification } from "./shared.mjs";
import { isHoldersCall, HOLDERS_SIG_TTL_MS } from "../../app/lib/holdersRoom.mjs";
import { listAllKeys } from "./kvList.mjs";
import { mapLimit } from "./orderlyGet.mjs";
import { cleanCall, cleanAgentRow, cleanResolution } from "./callFields.mjs"; // what a row may show: never the stored object as it is
import { RESOLVED_FEED_KEY } from "./resolutions.mjs";
import { provenWallet, unsignedSocial, verifiedAuthor } from "./socialAuth.mjs";
import { firstPage } from "../../app/lib/feedFirst.mjs";
import { swrServe } from "./swrCache.mjs";
import { wholeFeed } from "./feedCache.mjs";
import { XHANDLES_KEY, isVerifiedAuthor, verifiedWalletSet } from "../../app/lib/xHandle.mjs";

// A Worker holds 6 connections open at once. Read one at a time, a cold /feed took 6 to 7s (2026-12-29).
const FEED_READS = 6;
const eachKey = (keys, fn) => mapLimit(keys, FEED_READS, fn, { gapMs: 0 });

export const FEED_FIRST_KEY = "feed:first:v2"; // v2 (2027-01-02): a v1 copy was built before rows were cut to the allowed fields
const FEED_FIRST_FRESH_MS = 30_000;

/**
 * Every public call (people, agents) and every resolution, newest first. A best-effort part that couldn't be READ is pushed on
 * `missed`, so the answer isn't stored for everyone (feedCache.mjs). A record that reads but is broken is only skipped: it
 * would be broken next time too.
 */
async function publicFeed(env, missed = []) {
  // List all LAB_STORE keys, collect public theses across all wallets
  const listed = { keys: await listAllKeys(env.LAB_STORE, "lab:") };
  const feedItems = [];
  // Verified X handles (routes-xhandle.mjs): a call imported from @h by the wallet bound to @h is marked
  // `sourceVerified`, and so is a native call (no sourcePost) by a wallet that holds any verified handle.
  // Worked out here on every read, never stored; an unreadable store = no mark on anything.
  // ONE read of the bindings per page: the wallet set is built from it once, the cards only look it up.
  let xHandles = null, xRaw = null;
  try { xRaw = await env.LAB_STORE.get(XHANDLES_KEY); } catch { missed.push(XHANDLES_KEY); }
  try { xHandles = JSON.parse(xRaw || "null")?.handles || null; } catch { xHandles = null; }
  const verifiedWallets = verifiedWalletSet(xHandles);

  // Results come back in key order, so the page is the same as when they were read one by one.
  const labItems = await eachKey(listed.keys, async (key) => {
    const raw = await env.LAB_STORE.get(key.name);
    if (!raw) return [];
    const data = JSON.parse(raw);
    const address = key.name.replace("lab:", "");

    // A copy of a call another wallet is proven to have made (callDedupe.mjs) shows once, in its owner's record.
    const publicTheses = (data.theses || []).filter((t) => t.isPublic === true && !t.duplicateOf);
    if (!publicTheses.length) return [];

    // Fetch profile for this wallet (pfp + displayName)
    const profileRaw = await env.LAB_STORE.get(`profile:${address}`);
    const profile = profileRaw ? JSON.parse(profileRaw) : {};

    return publicTheses.map((stored) => {
      const thesis = cleanCall(stored);
      const item = {
        ...thesis,
        wallet: address,
        pfp: profile.pfp || null,
        displayName: profile.displayName || null,
      };
      if (thesis.sourcePost) {
        if (isVerifiedAuthor(item, xHandles)) item.sourceVerified = true;
      } else if (verifiedWallets.has(address.toLowerCase())) item.sourceVerified = true;
      return item;
    });
  });
  for (const items of labItems) feedItems.push(...items);

  // Merge autonomous-agent calls (written per-user by nexus-agent-exec to
  // agent:feed:{address}). Gives the public feed a live heartbeat from the
  // bot's real trades instead of looking abandoned. Tagged agent:true under a
  // single "Nexus Agent" identity. Best-effort — never break /feed if the
  // agent namespace is unavailable. NOTE: these are NOT in lab:, so they never
  // leak into /theses/leaderboard or /theses/ledger (those read lab: only).
  try {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    // Every page of keys: one list() call stops at 1000, and agent 1001's trades were silently left out (2027-01-02).
    const agentItems = await eachKey(await listAllKeys(AGENT_KV, "agent:feed:"), async (key) => {
      // one unreadable agent record drops that agent's calls only
      let raw;
      try { raw = await AGENT_KV.get(key.name); }
      catch (e) { missed.push(key.name); console.error("[feed] agent record unread:", key.name, e); return []; }
      try {
        if (!raw) return [];
        const address = key.name.replace("agent:feed:", "");
        return JSON.parse(raw)
          .filter((t) => t.isPublic !== false)
          .map((t) => ({ ...cleanAgentRow(t), wallet: address, agent: true, pfp: null, displayName: "Nexus Agent" }));
      } catch (e) {
        console.error("[feed] agent record unread:", key.name, e);
        return [];
      }
    });
    for (const items of agentItems) feedItems.push(...items);
  } catch (e) {
    missed.push("agent:feed:");
    console.error("[feed] agent merge failed:", e);
  }

  // Merge RESOLUTION events — a call hitting its target or stop is the most
  // interesting thing that happens here, and it used to be invisible: the cron
  // stamped the grade silently and the feed showed nothing. These are outcomes of
  // calls already public, so they expose nothing new. Best-effort.
  let rraw = null;
  try { rraw = await env.LAB_STORE.get(RESOLVED_FEED_KEY); }
  catch (e) { missed.push(RESOLVED_FEED_KEY); console.error("[feed] resolutions unread:", e); }
  try {
    for (const ev of (rraw ? JSON.parse(rraw) : [])) feedItems.push({ ...cleanResolution(ev), resolution: true });
  } catch (e) {
    console.error("[feed] resolution merge failed:", e);
  }

  // Sort newest first
  feedItems.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return feedItems;
}

export async function handleFeed(parts, request, env, { now = Date.now, waitUntil = null } = {}) {
  if (!["feed", "comments", "reactions", "takes"].includes(parts[0])) return null;
  if (parts[0] === "feed" && !parts[1]) {
    if (request.method !== "GET") {
      return json({ error: "method not allowed" }, request, 405);
    }
    // ?page=first = the newest calls with their callers' records (feedFirst.mjs), from a stored copy that is rebuilt behind
    // the visitor. The whole feed comes from a copy at most a minute old, and is read fresh for a minute after any public change
    // (feedCache.mjs), so a call just posted is never missing for whoever posted it.
    if (new URL(request.url).searchParams.get("page") === "first") {
      const { body } = await swrServe({ kv: env.LAB_STORE, key: FEED_FIRST_KEY, now: now(), freshMs: FEED_FIRST_FRESH_MS, waitUntil,
        keep: (o) => o.feed.length > 0, compose: async () => firstPage(await publicFeed(env), now()) });
      return json(body, request);
    }
    return json({ feed: await wholeFeed({ kv: env.LAB_STORE, build: (missed) => publicFeed(env, missed), now, waitUntil }) }, request);
  }

  // ── /feed/holders ──────────────────────────────────────
  // $NEXUS Holders Room: holders-only calls. POST {address, ts, sig} (2026-11-27: the signature used to ride in the
  // query string, so it sat in edge and proxy logs). The signature proves the wallet (EIP-191, 10-min window) and an
  // on-chain balanceOf on Base proves the OPERATOR line. No RPC answer = 503 balance_unread, never "not a holder".
  // The built feed is the same for every holder, so it is kept 60 s; `lab:*` is paged with the cursor (one list call
  // returns <= 1000 keys, so records past the first page never reached the room).
  if (parts[0] === "feed" && parts[1] === "holders") {
    if (request.method !== "POST") {
      return json({ error: "use_post", hint: "POST {address, ts, sig}: a signature never goes in a URL" }, request, 405);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
    const claimed = String(body?.address || "").toLowerCase();
    const ts = Number(body?.ts) || 0;
    const sig = typeof body?.sig === "string" ? body.sig : "";
    if (!/^0x[0-9a-f]{40}$/.test(claimed)) {
      return json({ error: "address required" }, request, 400);
    }
    if (!ts || Math.abs(Date.now() - ts) > HOLDERS_SIG_TTL_MS) {
      return json({ error: "stale or missing timestamp" }, request, 401);
    }
    const recovered = recoverEthAddress(holdersRoomMessage(claimed, ts), sig);
    if (!recovered || recovered !== claimed) {
      return json({ error: "invalid signature" }, request, 401);
    }
    const NEXUS_TOKEN = "0x3D958634ab725B627919EF8F2Ed59227309fDba3";
    const OPERATOR_MIN = 50000000n * (10n ** 18n); // matches frontend TIER_THRESHOLDS (OPERATOR)
    const callData = "0x70a08231000000000000000000000000" + claimed.slice(2);
    let balance = null;
    for (const rpc of ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.llamarpc.com"]) {
      try {
        const res = await fetch(rpc, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: NEXUS_TOKEN, data: callData }, "latest"] }),
        });
        const j = await res.json();
        if (typeof j?.result === "string" && /^0x[0-9a-f]*$/i.test(j.result)) { balance = BigInt(j.result === "0x" ? 0 : j.result); break; }
      } catch (_) { /* try next rpc */ }
    }
    if (balance == null) return json({ error: "balance_unread", feed: [] }, request, 503);
    if (balance < OPERATOR_MIN) return json({ error: "not a $NEXUS holder", feed: [] }, request, 403);

    const CACHE = "feed:holders:v1";
    const cached = await env.LAB_STORE.get(CACHE, "json").catch(() => null);
    if (cached && Array.isArray(cached.feed) && Date.now() - Number(cached.at) < 60_000) {
      return json({ feed: cached.feed, builtAt: cached.at }, request);
    }
    const feedItems = [];
    for (const key of await listAllKeys(env.LAB_STORE, "lab:")) {
      const raw = await env.LAB_STORE.get(key.name);
      if (!raw) continue;
      let data;
      try { data = JSON.parse(raw); } catch { continue; }
      const holderTheses = (data.theses || []).filter(isHoldersCall);
      if (!holderTheses.length) continue;
      const address = key.name.replace("lab:", "");
      const profileRaw = await env.LAB_STORE.get(`profile:${address}`);
      let profile = {};
      try { profile = profileRaw ? JSON.parse(profileRaw) : {}; } catch { profile = {}; }
      for (const thesis of holderTheses) {
        feedItems.push({ ...cleanCall(thesis), wallet: address, pfp: profile.pfp || null, displayName: profile.displayName || null });
      }
    }
    feedItems.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const at = Date.now();
    await env.LAB_STORE.put(CACHE, JSON.stringify({ at, feed: feedItems }), { expirationTtl: 120 }).catch(() => {});
    return json({ feed: feedItems, builtAt: at }, request);
  }

  // ── /profile/:address ──────────────────────────────────

  // ── /comments/counts (POST {ids, wallet?}) → batched social summary for the feed.
  // Kept OFF the hot /feed path: one call resolves comment counts + 🔥-like counts (and
  // whether the viewer liked) for the visible theses in parallel, so the SocialBar shows
  // real numbers immediately without N extra KV reads on every feed poll.
  if (parts[0] === "comments" && parts[1] === "counts" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
    const ids = Array.isArray(body?.ids) ? body.ids.filter((x) => typeof x === "string").slice(0, 200) : [];
    const wallet = typeof body?.wallet === "string" ? body.wallet.toLowerCase() : null;
    const entries = await Promise.all(ids.map(async (id) => {
      try {
        const [cRaw, rRaw] = await Promise.all([
          env.LAB_STORE.get(`comments:${id}`),
          env.LAB_STORE.get(`reactions:${id}`),
        ]);
        const c = cRaw ? JSON.parse(cRaw).length : 0;
        const reactions = rRaw ? JSON.parse(rRaw) : {};
        const counts = {}; const you = [];
        for (const [emoji, list] of Object.entries(reactions)) {
          const arr = Array.isArray(list) ? list : [];
          if (arr.length) counts[emoji] = arr.length;
          if (wallet && arr.some((w) => String(w).toLowerCase() === wallet)) you.push(emoji);
        }
        return [id, { c, reactions: counts, you }];
      } catch { return [id, { c: 0, reactions: {}, you: [] }]; }
    }));
    return json({ counts: Object.fromEntries(entries) }, request);
  }

  // ── Ph29: /comments/:thesisId ─────────────────────────
  if (parts[0] === "comments" && parts[1]) {
    const thesisId = parts[1];
    const commentKey = `comments:${thesisId}`;

    if (request.method === "GET" && parts.length === 2) {
      const raw = await env.LAB_STORE.get(commentKey);
      return json(raw ? JSON.parse(raw) : [], request);
    }

    if (request.method === "POST" && parts.length === 2) {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 280) : null;
      if (typeof body.wallet !== "string" || !body.wallet.trim() || !text) return json({ error: "missing wallet or text" }, request, 400);
      // The wallet must have signed: no comment under an address the caller can't prove.
      const who = provenWallet(body.wallet, body.labAuth, now());
      if (!who.ok) return unsignedSocial(request, who);
      const wallet = who.wallet;
      const raw = await env.LAB_STORE.get(commentKey);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift({
        id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        wallet,
        text,
        createdAt: Date.now(),
      });
      await env.LAB_STORE.put(commentKey, JSON.stringify(list.slice(0, 50)));
      // Lifecycle notify: tell the author someone is discussing it (skip self). The author, market
      // and side come from the stored call or take, never from the request (verifiedAuthor).
      const author = await verifiedAuthor(env, thesisId, body);
      if (author && author.wallet !== wallet) {
        await appendNotification(env, author.wallet, {
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "comment",
          message: `New comment on your ${author.label}`,
          fromWallet: wallet,
          thesisId,
          createdAt: Date.now(),
        });
      }
      return json({ ok: true }, request);
    }

    if (request.method === "DELETE" && parts.length === 3) {
      const commentId = parts[2];
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      if (typeof body.wallet !== "string" || !body.wallet.trim()) return json({ error: "missing wallet" }, request, 400);
      const who = provenWallet(body.wallet, body.labAuth, now());
      if (!who.ok) return unsignedSocial(request, who);
      const wallet = who.wallet;
      const raw = await env.LAB_STORE.get(commentKey);
      if (!raw) return json({ ok: true }, request);
      const list = JSON.parse(raw);
      const target = list.find((c) => c.id === commentId);
      if (!target) return json({ error: "not found" }, request, 404);
      if (target.wallet !== wallet) return json({ error: "forbidden" }, request, 403);
      await env.LAB_STORE.put(commentKey, JSON.stringify(list.filter((c) => c.id !== commentId)));
      return json({ ok: true }, request);
    }

    return json({ error: "method not allowed" }, request, 405);
  }

  // ── Ph29: /reactions/:thesisId ────────────────────────
  if (parts[0] === "reactions" && parts[1]) {
    const thesisId = parts[1];
    const reactionKey = `reactions:${thesisId}`;
    // Superset kept backward-compatible (old ✅ ❌ stay toggleable) + richer trading set.
    const ALLOWED_EMOJIS = ["🔥", "🚀", "📈", "📉", "💎", "🎯", "💀", "✅", "❌"];

    if (request.method === "GET" && parts.length === 2) {
      const raw = await env.LAB_STORE.get(reactionKey);
      return json(raw ? JSON.parse(raw) : {}, request);
    }

    if (request.method === "PUT" && parts.length === 3) {
      const emoji = decodeURIComponent(parts[2]);
      if (!ALLOWED_EMOJIS.includes(emoji)) return json({ error: "emoji not allowed" }, request, 400);
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      if (typeof body.wallet !== "string" || !body.wallet.trim()) return json({ error: "missing wallet" }, request, 400);
      const who = provenWallet(body.wallet, body.labAuth, now());
      if (!who.ok) return unsignedSocial(request, who);
      const wallet = who.wallet;
      const raw = await env.LAB_STORE.get(reactionKey);
      const reactions = raw ? JSON.parse(raw) : {};
      const reactors = reactions[emoji] ?? [];
      const idx = reactors.indexOf(wallet);
      const added = idx < 0;
      if (idx >= 0) reactors.splice(idx, 1);
      else reactors.push(wallet);
      reactions[emoji] = reactors;
      await env.LAB_STORE.put(reactionKey, JSON.stringify(reactions));
      // Notify the author when someone ADDS a reaction (skip removals + self). Author, market and
      // side come from the stored call or take (verifiedAuthor), not from the request.
      const rAuthor = added ? await verifiedAuthor(env, thesisId, body) : null;
      if (rAuthor && rAuthor.wallet !== wallet) {
        await appendNotification(env, rAuthor.wallet, {
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: "reaction",
          message: `${emoji} reacted to your ${rAuthor.label}`,
          fromWallet: wallet,
          thesisId,
          createdAt: Date.now(),
        });
      }
      return json({ ok: true }, request);
    }

    return json({ error: "method not allowed" }, request, 405);
  }

  // ── Ph27: /notifications/:wallet ──────────────────────

  // ── Spot TAKES — /takes/:chain/:ca ─────────────────────
  // FOMO-style ungraded conviction on a token (bull/bear + free text), keyed by the token
  // itself, discussable via the SAME comments/reactions layer (each take's id → SocialBar).
  // ⚠️ FIREWALL: takes live under their OWN key (`takes:{chain}:{ca}`), never in `lab:` — so
  // they can NEVER enter grading, the caller leaderboard, or the on-chain ledger. Memecoin
  // opinions stay off the trustless perp moat by construction. Signed by the posting wallet
  // (socialAuth.mjs, same as comments), self-delete only.
  // ── /takes/hot — latest takes across ALL tokens (discovery strip for the Feed) ──
  // Cross-pollination: surface fresh conviction from every token so the Feed drives traffic
  // back into /token pages. Recency-ranked (cheap); still firewalled (read-only aggregate of
  // the same takes: store — never joins the graded boards).
  if (parts[0] === "takes" && parts[1] === "hot" && parts.length === 2) {
    if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
    // Served from a 60s KV cache so the cross-token scan + 🔥 reads run at most once/min globally,
    // not once per viewer poll (the Feed polls every 30s). Hardening for the discovery strip.
    const CACHE_KEY = "cache:takes:hot";
    try { const c = await env.LAB_STORE.get(CACHE_KEY); if (c) return json(JSON.parse(c), request); } catch { /* recompute */ }

    const listed = { keys: await listAllKeys(env.LAB_STORE, "takes:") }; // past KV's 1000 keys a page, like lab: and agent:feed:
    const all = [];
    for (const key of listed.keys) {
      const rest = key.name.slice("takes:".length);
      const sep = rest.indexOf(":");
      if (sep < 0) continue;
      const chain = rest.slice(0, sep), ca = rest.slice(sep + 1);
      const raw = await env.LAB_STORE.get(key.name);
      if (!raw) continue;
      let list; try { list = JSON.parse(raw); } catch { continue; }
      for (const t of (Array.isArray(list) ? list : [])) all.push({ ...t, chain, ca });
    }
    // Rank by HOTNESS, not just recency: take the 60 most recent as candidates, read their 🔥
    // counts (bounded), score = 🔥·3 + a decaying <24h freshness nudge. Cached 60s so the reaction
    // reads are amortized. Fresh conviction people are reacting to floats up; stale posts sink.
    all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const candidates = all.slice(0, 60);
    const now = Date.now();
    await Promise.all(candidates.map(async (t) => {
      let fire = 0;
      try { const rRaw = await env.LAB_STORE.get(`reactions:${t.id}`); const r = rRaw ? JSON.parse(rRaw) : {}; fire = Array.isArray(r["🔥"]) ? r["🔥"].length : 0; } catch { /* 0 */ }
      t.fire = fire;
      const ageH = (now - (t.createdAt || now)) / 3600000;
      t._score = fire * 3 + Math.max(0, 24 - ageH) / 4;
    }));
    candidates.sort((a, b) => (b._score || 0) - (a._score || 0) || (b.createdAt || 0) - (a.createdAt || 0));
    const takes = candidates.slice(0, 24).map((t) => ({
      id: t.id, wallet: t.wallet, direction: t.direction, text: t.text, target: t.target,
      sym: t.sym, pfp: t.pfp, displayName: t.displayName, createdAt: t.createdAt, chain: t.chain, ca: t.ca, fire: t.fire || 0,
    }));
    const payload = { takes };
    try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 60 }); } catch { /* best-effort */ }
    return json(payload, request);
  }

  if (parts[0] === "takes" && parts[1] && parts[2]) {
    const chain = String(parts[1]).toLowerCase().slice(0, 24);
    const ca = String(parts[2]).trim();
    if (!/^[a-z0-9-]{1,24}$/.test(chain) || !/^[a-zA-Z0-9]{1,64}$/.test(ca))
      return json({ error: "bad token" }, request, 400);
    const takesKey = `takes:${chain}:${ca}`;

    if (request.method === "GET" && parts.length === 3) {
      const raw = await env.LAB_STORE.get(takesKey);
      return json({ takes: raw ? JSON.parse(raw) : [] }, request);
    }

    if (request.method === "POST" && parts.length === 3) {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const claimed = typeof body.wallet === "string" ? body.wallet.toLowerCase().trim() : null;
      const text = typeof body.text === "string" ? body.text.trim().slice(0, 280) : null;
      const direction = body.direction === "BULL" || body.direction === "BEAR" ? body.direction : null;
      if (!/^0x[a-f0-9]{40}$/.test(claimed || "")) return json({ error: "bad wallet" }, request, 400);
      if (!text) return json({ error: "missing text" }, request, 400);
      if (!direction) return json({ error: "direction must be BULL or BEAR" }, request, 400);
      const who = provenWallet(claimed, body.labAuth, now());
      if (!who.ok) return unsignedSocial(request, who);
      const wallet = who.wallet;
      const targetNum = Number(body.target);
      const target = Number.isFinite(targetNum) && targetNum > 0 ? targetNum : null;
      const sym = typeof body.sym === "string" ? body.sym.replace(/[^A-Za-z0-9]/g, "").slice(0, 16) : "";
      // Stamp identity from the wallet's saved profile (pfp/displayName), best-effort.
      let pfp = null, displayName = null;
      try {
        const pRaw = await env.LAB_STORE.get(`profile:${wallet}`);
        if (pRaw) { const p = JSON.parse(pRaw); pfp = p.pfp || null; displayName = p.displayName || null; }
      } catch { /* profile optional */ }
      const raw = await env.LAB_STORE.get(takesKey);
      const list = raw ? JSON.parse(raw) : [];
      const take = { id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, wallet, direction, text, target, sym, pfp, displayName, createdAt: Date.now() };
      list.unshift(take);
      await env.LAB_STORE.put(takesKey, JSON.stringify(list.slice(0, 100)));
      return json({ ok: true, take }, request);
    }

    if (request.method === "DELETE" && parts.length === 4) {
      const takeId = parts[3];
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      if (typeof body.wallet !== "string" || !body.wallet.trim()) return json({ error: "missing wallet" }, request, 400);
      const who = provenWallet(body.wallet, body.labAuth, now());
      if (!who.ok) return unsignedSocial(request, who);
      const wallet = who.wallet;
      const raw = await env.LAB_STORE.get(takesKey);
      if (!raw) return json({ ok: true }, request);
      const list = JSON.parse(raw);
      const target = list.find((t) => t.id === takeId);
      if (!target) return json({ error: "not found" }, request, 404);
      if (target.wallet !== wallet) return json({ error: "forbidden" }, request, 403);
      await env.LAB_STORE.put(takesKey, JSON.stringify(list.filter((t) => t.id !== takeId)));
      return json({ ok: true }, request);
    }

    return json({ error: "method not allowed" }, request, 405);
  }

  return null; // a feed/comments/reactions/takes path we don't serve → fall through
}
