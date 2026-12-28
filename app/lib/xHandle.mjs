// X handle records + verified authorship (borst 2026-12-18, building on "Import from X", xCallImport.mjs).
//
// 1. A handle's RECORD = every public call imported from that handle's posts (`sourcePost`), by any wallet, graded like
//    every call from the Nexus post (never the post's time: #766's rule). Anyone can import anyone's posts, and an
//    importer chooses WHICH posts, so a record is "Community-imported · unverified" unless said otherwise. One post
//    imported by several wallets counts once (the first Nexus post of it).
// 2. VERIFIED AUTHOR: a wallet proves it holds @handle by putting a short code in the handle's X bio or in a post from
//    it. The code is derived from (wallet, handle, issuedAt), so another wallet's code never matches; it lives
//    `CLAIM_TTL_MS` (24h) and a proof post must be posted after it was issued. The wallet signs `xClaimMessage`
//    (its own message, never the Lab or trading signature). The server reads the bio / post itself (api.fxtwitter.com,
//    the reader's IP never leaves us) and stores the binding. "Verified author" on a call = the call's wallet IS the
//    wallet bound to the handle its sourcePost names: it says who posted, not that the call was good.
//    A native call (no sourcePost) is marked the same way when its wallet holds ANY verified handle (verifiedWalletSet).
//
// Pure rules, one copy for the worker (routes-xhandle.mjs, routes-feed.mjs) and the app.

import { EXPIRE_NO_MARKET, EXPIRE_STOP_FIRST } from "./callMath.mjs";
import { parseXUrl } from "./xCallImport.mjs";

export const CLAIM_TTL_MS = 24 * 3_600_000;
export const CLAIM_SKEW_MS = 5 * 60_000; // a proof post may be stamped this much before issuedAt (clock skew)
export const XHANDLES_KEY = "xhandles:v1"; // LAB_STORE: { handles: { [key]: binding }, log: [...] }
export const XHANDLE_LOG_MAX = 200;
export const UNVERIFIED_LABEL = "Community-imported · unverified";
export const VERIFIED_LABEL = "Verified author";
/** Shown once, right after a claim succeeds (XHandle.tsx ClaimBox, mine && justVerified). */
export const BIO_CODE_REMINDER = "You can remove the verification code from your X bio now.";
export const PICKED_LINE = "Anyone can import a post, and importers choose which posts to import. Each call is settled from the moment it was posted on Nexus, never from the post’s time.";
export const VERIFY_LINE = "Verified means this wallet showed it controls the X account at the time it checked. It doesn’t mean the calls are good.";
export const XREAD_RETRY = "Couldn’t reach X right now. Nothing was changed. Try again in a minute.";

const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const EVM_RE = /^0x[0-9a-f]{40}$/;
// Paths on x.com that are not accounts (a profile link never starts with these).
const RESERVED = new Set(["home", "i", "intent", "search", "explore", "settings", "messages", "notifications", "share", "hashtag", "compose", "login", "signup", "tos", "privacy"]);

/**
 * "@Foo", "foo", "https://x.com/Foo", "x.com/foo/status/1…", "twitter.com/Foo" → { key: "foo", display: "Foo" }.
 * `key` is the lowercase form every comparison uses (X handles are case-insensitive). Anything else → null.
 * @param {unknown} input
 * @returns {{ key: string, display: string } | null}
 */
export function normalizeHandle(input) {
  if (typeof input !== "string") return null;
  let s = input.trim();
  if (!s || s.length > 200) return null;
  const post = parseXUrl(s);
  if (post) return { key: post.handle.toLowerCase(), display: post.handle };
  const m = s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/?#\s]+)\/?(?:[?#].*)?$/i);
  if (m) s = m[1];
  else if (/[/:.]/.test(s)) return null;
  s = s.replace(/^@/, "");
  if (!HANDLE_RE.test(s) || RESERVED.has(s.toLowerCase())) return null;
  return { key: s.toLowerCase(), display: s };
}

/**
 * What the Verified X board's lookup box opens (/feed/x/@<handle>), or null for "not a handle".
 * Takes everything normalizeHandle takes ("foo", "@foo", a pasted x.com/Foo/ profile or post link) plus stacked "@@";
 * keeps the typed case; a reserved path (x.com/home, x.com/i/status/…) is never a handle.
 * @param {unknown} input
 * @returns {string | null}
 */
export function parseHandleLookup(input) {
  if (typeof input !== "string") return null;
  const h = normalizeHandle(input.trim().replace(/^@+/, ""));
  return h && !RESERVED.has(h.key) ? h.display : null;
}

/** The handle a call's sourcePost names, or null. */
export function handleOfCall(t) {
  const p = parseXUrl(typeof t?.sourcePost === "string" ? t.sourcePost : "");
  return p ? { key: p.handle.toLowerCase(), display: p.handle, id: p.id, url: p.url } : null;
}

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
async function sha256Hex(text) {
  return hex(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/**
 * The code a wallet puts in the bio / a post: "nexus-" + 10 hex of sha256("nexus/xclaim/v1|wallet|handle|issuedAt").
 * Deterministic, so the server recomputes it from the signed fields and nothing is stored before the check.
 * @returns {Promise<string|null>}
 */
export async function claimCode(wallet, handle, issuedAt) {
  const w = String(wallet || "").toLowerCase();
  const h = normalizeHandle(String(handle || ""));
  const t = Number(issuedAt);
  if (!EVM_RE.test(w) || !h || !Number.isSafeInteger(t) || t <= 0) return null;
  return "nexus-" + (await sha256Hex(`nexus/xclaim/v1|${w}|${h.key}|${t}`)).slice(0, 10);
}

/** What the wallet signs to bind a handle. Its own message: it moves no money and touches no Lab record. */
export function xClaimMessage(handle, wallet, code, issuedAt) {
  return "Nexus Trading Labs: verify X handle\n"
    + `Handle: @${String(handle).toLowerCase()}\nWallet: ${String(wallet).toLowerCase()}\nCode: ${code}\nIssued: ${Number(issuedAt)}\n`
    + "This links the X account to this wallet on Nexus. It moves no funds.";
}

/** Is the code in the text as its own word? Case-insensitive; "xnexus-ab12…" or "nexus-ab12…9" never count. */
export function codeInText(text, code) {
  if (typeof text !== "string" || typeof code !== "string" || !/^nexus-[0-9a-f]{10}$/.test(code)) return false;
  return new RegExp(`(?<![A-Za-z0-9_-])${code}(?![A-Za-z0-9_-])`, "i").test(text);
}

/** Is issuedAt inside the code's life at `now`? */
export const claimFresh = (issuedAt, now) => Number.isSafeInteger(Number(issuedAt)) && Number(issuedAt) <= now + CLAIM_SKEW_MS && now - Number(issuedAt) <= CLAIM_TTL_MS;

/**
 * Judge a proof the server read. `proof` = { via: "bio", handle, text, userId? } (the account's bio) or
 * { via: "post", handle, text, postedAt, url } (one post). Pure: the caller does the reading and the signature.
 * @returns {{ ok: true } | { ok: false, error: string, hint: string }}
 */
export function judgeProof({ handleKey, code, issuedAt, proof, now }) {
  if (!proof || typeof proof !== "object") return { ok: false, error: "unread", hint: XREAD_RETRY };
  if (String(proof.handle || "").toLowerCase() !== handleKey) {
    return { ok: false, error: "wrong_author", hint: `That ${proof.via === "post" ? "post" : "account"} isn’t @${handleKey}. The code has to come from the account you’re claiming.` };
  }
  if (proof.via === "post") {
    if (!Number.isFinite(proof.postedAt) || proof.postedAt < Number(issuedAt) - CLAIM_SKEW_MS) {
      return { ok: false, error: "post_too_old", hint: "That post is older than your code. Post the code in a new post or reply." };
    }
    if (proof.postedAt > now + CLAIM_SKEW_MS) return { ok: false, error: "post_too_old", hint: "That post’s time doesn’t read right. Post the code again." };
  }
  if (!codeInText(proof.text, code)) {
    return { ok: false, error: "code_not_found", hint: proof.via === "post" ? `The code ${code} isn’t in that post.` : `The code ${code} isn’t in @${handleKey}’s bio yet. X can take a minute to update.` };
  }
  return { ok: true };
}

const isClosed = (t) => t?.gradedOutcome === "WIN" || t?.gradedOutcome === "LOSS";
const isExpired = (t) => t?.fillState === "EXPIRED" || t?.status === "EXPIRED";
const rNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/**
 * Every public imported call → one row per post. Input = { wallet, ...thesis } rows (the /feed shape); output keeps
 * only what a record needs. A post imported by several wallets counts ONCE: the first Nexus post of it (by the server's
 * publishedAt, else createdAt; ties by wallet), so a later importer can't re-time it.
 */
export function importedCalls(rows) {
  const byPost = new Map();
  for (const t of Array.isArray(rows) ? rows : []) {
    if (!t || t.isPublic !== true || t.duplicateOf || t.holdersOnly === true || t.resolution || t.agent) continue;
    const h = handleOfCall(t);
    if (!h || typeof t.wallet !== "string") continue;
    const at = Number(t.publishedAt) || Number(t.createdAt) || 0;
    const row = {
      handle: h.key, display: h.display, postId: h.id, sourcePost: h.url,
      wallet: t.wallet.toLowerCase(), id: String(t.id ?? ""), symbol: String(t.symbol || ""), direction: t.direction === "SHORT" ? "SHORT" : "LONG",
      entry: rNum(t.entryPrice), stop: rNum(t.stopLoss), target: rNum(t.takeProfit), publishedAt: at || null,
      outcome: isClosed(t) ? t.gradedOutcome : isExpired(t) ? "EXPIRED" : "OPEN",
      r: isClosed(t) ? rNum(t.gradedR) : null, exitReason: typeof t.exitReason === "string" ? t.exitReason : null,
      expiredReason: isExpired(t) && typeof t.expiredReason === "string" ? t.expiredReason : null,
    };
    const prev = byPost.get(h.id);
    if (!prev || (row.publishedAt || Infinity) < (prev.publishedAt || Infinity) || (row.publishedAt === prev.publishedAt && row.wallet < prev.wallet)) byPost.set(h.id, row);
  }
  return [...byPost.values()].sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
}

const VOID_WORDS = { [EXPIRE_NO_MARKET]: "Void · market removed", [EXPIRE_STOP_FIRST]: "Void · stop reached before the entry" };
const isVoid = (r) => r?.outcome === "EXPIRED" && Object.hasOwn(VOID_WORDS, r.expiredReason ?? "");

/** One row's result in words: a void call says why, never "Expired unfilled". */
export function outcomeWords(row) {
  if (isVoid(row)) return VOID_WORDS[row.expiredReason];
  return { WIN: "Win", LOSS: "Loss", OPEN: "Open", EXPIRED: "Expired unfilled" }[row?.outcome] ?? "Open";
}

/** Counts for a set of rows. winRate / netR null with nothing closed; netR = the sum of each closed call's own R. */
export function recordStats(rows) {
  const closed = rows.filter((r) => r.outcome === "WIN" || r.outcome === "LOSS");
  const wins = closed.filter((r) => r.outcome === "WIN").length;
  const withR = closed.filter((r) => r.r != null);
  return {
    total: rows.length,
    closed: closed.length,
    wins,
    losses: closed.length - wins,
    open: rows.filter((r) => r.outcome === "OPEN").length,
    expired: rows.filter((r) => r.outcome === "EXPIRED" && !isVoid(r)).length,
    // Void (the market was removed, or the stop traded before the entry): counted apart, only when there is one.
    ...(rows.some(isVoid) ? { voided: rows.filter(isVoid).length } : {}),
    winRate: closed.length ? wins / closed.length : null,
    netR: withR.length ? Math.round(withR.reduce((s, r) => s + r.r, 0) * 100) / 100 : null,
  };
}

/**
 * One handle's record. `binding` = the stored verified binding or null. `author` = the same counts over the calls the
 * VERIFIED wallet imported itself (null when unverified): the part of the record the account holder posted.
 */
export function handleRecord(index, handleKey, binding = null) {
  const rows = index.filter((r) => r.handle === handleKey);
  const verifiedWallet = binding && binding.handle === handleKey && EVM_RE.test(binding.wallet || "") ? binding.wallet : null;
  const calls = rows.map((r) => ({ ...r, byAuthor: !!verifiedWallet && r.wallet === verifiedWallet }));
  return {
    handle: handleKey,
    display: rows[0]?.display || handleKey,
    stats: recordStats(rows),
    author: verifiedWallet ? recordStats(calls.filter((c) => c.byAuthor)) : null,
    importers: new Set(rows.map((r) => r.wallet)).size,
    verified: verifiedWallet ? { wallet: verifiedWallet, at: binding.at ?? null, via: binding.via ?? null } : null,
    label: verifiedWallet ? VERIFIED_LABEL : UNVERIFIED_LABEL,
    calls,
  };
}

/** Is this call by the verified holder of the handle its sourcePost names? Unread bindings = false. */
export function isVerifiedAuthor(t, handles) {
  const h = handleOfCall(t);
  const b = h && handles && typeof handles === "object" ? handles[h.key] : null;
  return !!b && typeof t?.wallet === "string" && b.wallet === t.wallet.toLowerCase();
}

/**
 * The wallets that currently hold a verified X handle, from the stored bindings ({ [handleKey]: binding }).
 * /feed builds this ONCE per page from the document it already reads for the imported-call mark, so marking a native
 * call is a Set lookup, never a store read per card. A handle that moved to another wallet no longer counts for the old
 * one. An unread or malformed store gives an empty set (no mark on anything).
 * @param {Record<string, { handle?: string, wallet?: string } | null> | null | undefined} handles
 * @returns {Set<string>} lowercase 0x addresses
 */
export function verifiedWalletSet(handles) {
  const out = new Set();
  if (!handles || typeof handles !== "object") return out;
  for (const [key, binding] of Object.entries(handles)) {
    const v = verifiedOf(binding, key);
    if (v) out.add(v.wallet.toLowerCase());
  }
  return out;
}

/** Bind a handle in the stored doc (pure; returns a new doc). A later valid claim by another wallet moves it, logged. */
export function bindHandle(doc, { handleKey, display, wallet, via, proofUrl = null, userId = null, now }) {
  const handles = { ...(doc?.handles || {}) };
  const log = Array.isArray(doc?.log) ? [...doc.log] : [];
  const prev = handles[handleKey];
  handles[handleKey] = { handle: handleKey, display, wallet, via, proofUrl, userId, at: now };
  log.push({ handle: handleKey, wallet, via, at: now, ...(prev && prev.wallet !== wallet ? { from: prev.wallet } : {}) });
  return { handles, log: log.slice(-XHANDLE_LOG_MAX) };
}

/** "Community-imported · unverified" / "Verified author · 0x12…cd" and the words under a record's numbers. */
export function recordLines(rec) {
  const s = rec.stats;
  const parts = [`${s.total} imported call${s.total === 1 ? "" : "s"}`, `${s.closed} closed`];
  if (s.open) parts.push(`${s.open} open`);
  if (s.expired) parts.push(`${s.expired} expired unfilled`);
  if (s.voided) parts.push(`${s.voided} void`);
  const who = rec.importers === 1 ? "1 wallet" : `${rec.importers} wallets`;
  return {
    label: rec.verified ? `${VERIFIED_LABEL} · ${rec.verified.wallet.slice(0, 6)}…${rec.verified.wallet.slice(-4)}` : UNVERIFIED_LABEL,
    counts: parts.join(" · "),
    importers: `Imported by ${who}.`,
    winRate: s.winRate == null ? "—" : `${Math.round(s.winRate * 100)}%`,
    netR: s.netR == null ? "—" : `${s.netR > 0 ? "+" : ""}${s.netR.toFixed(2)}R`,
  };
}

const toHexBytes = (s) => "0x" + Array.from(new TextEncoder().encode(s), (x) => x.toString(16).padStart(2, "0")).join("");

/**
 * Sign the claim with the CONNECTED wallet (EIP-1193 personal_sign), as the Holders Room does. Throws a readable Error.
 * @returns {Promise<string>} the signature
 */
export async function signXClaim(handle, address, wallet, code, issuedAt) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(address || ""))) throw new Error("Claiming a handle needs an EVM wallet for now.");
  const provider = wallet?.provider;
  if (!provider || typeof provider.request !== "function") throw new Error("Connect your wallet to claim this handle.");
  const lower = address.toLowerCase();
  const accounts = (await provider.request({ method: "eth_accounts" }).catch(() => [])) || [];
  const account = accounts.find((a) => typeof a === "string" && a.toLowerCase() === lower)
    || (typeof wallet?.address === "string" && wallet.address.toLowerCase() === lower ? wallet.address : null);
  if (!account) throw new Error(`Switch your wallet to ${address.slice(0, 6)}…${address.slice(-4)} to claim.`);
  const sig = await provider.request({ method: "personal_sign", params: [toHexBytes(xClaimMessage(handle, lower, code, issuedAt)), account] });
  if (typeof sig !== "string" || !/^0x[0-9a-fA-F]+$/.test(sig)) throw new Error("The wallet returned no signature.");
  return sig;
}

/** The device keeps the issue time per wallet + handle, so a reload shows the same code until it expires. */
export const claimStoreKey = (wallet, handle) => `nx_xclaim_v1:${String(wallet).toLowerCase()}:${String(handle).toLowerCase()}`;

// ── Share card (borst 2026-12-18): a PNG drawn in the browser from the record this page already read ────────────────
export const CARD_GRADED_LINE = "Settled from the moment each call was posted on Nexus, never from the X post’s time.";
export const CARD_PICKED_LINE = "Importers choose which posts to import.";
export const CARD_VERIFY_LINE = "Verified = the wallet showed it controls this X account. Not that the calls are good.";
export const CARD_UNREAD_LABEL = "Verification unread · shown as unverified";

const pct = (v) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const rText = (v) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R`);
const statsRow = (s) => [["Imported", String(s.total)], ["Closed", String(s.closed)], ["Win %", pct(s.winRate)], ["Net R", rText(s.netR)]];
const toneR = (v) => (v == null || v === 0 ? "none" : v > 0 ? "pos" : "neg");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * The card's text, top to bottom, or null when nothing was imported (nothing to share).
 * VERIFIED: the stats row is the verified wallet's OWN calls (what the account holder posted), badge "Verified author";
 * the whole community record rides one line under it, named as such. UNVERIFIED (or the binding couldn't be read):
 * the whole record under "Community-imported · unverified", never a claim the account made these calls.
 * No closed call yet: Win % and Net R print "—" and the status line says so. Never "onchain" (anchoring is off).
 * @param {object} rec  the /x/handle/:handle reply (handleRecord + verifiedUnread)
 * @param {{ now?: number }} [opts]
 */
export function handleShareCard(rec, { now = Date.now() } = {}) {
  if (!rec || !rec.stats || !(rec.stats.total > 0)) return null;
  const display = String(rec.display || rec.handle || "");
  const verified = !!rec.verified && !rec.verifiedUnread && !!rec.author;
  const s = verified ? rec.author : rec.stats;
  const status = s.closed === 0
    ? (s.total === 0 ? "No calls posted by the verified wallet yet" : `No closed calls yet · ${s.open} open${s.expired ? ` · ${s.expired} expired unfilled` : ""}${s.voided ? ` · ${s.voided} void` : ""}`)
    : `${s.wins} won · ${s.losses} lost${s.open ? ` · ${s.open} open` : ""}`;
  const whole = rec.stats;
  return {
    brand: "NEXUS TRADING LABS",
    handle: `@${display}`,
    verified,
    badge: verified ? "Verified author" : rec.verifiedUnread ? CARD_UNREAD_LABEL : UNVERIFIED_LABEL,
    slice: verified ? "POSTED BY THE VERIFIED WALLET" : `IMPORTED BY ${plural(rec.importers || 0, "WALLET").toUpperCase()}`,
    stats: statsRow(s),
    netTone: toneR(s.netR),
    status,
    whole: verified
      ? `Whole record, community imports included: ${whole.total} imported · ${whole.closed} closed · ${pct(whole.winRate)} won · ${rText(whole.netR)}`
      : null,
    footer: [CARD_GRADED_LINE, verified ? CARD_VERIFY_LINE : CARD_PICKED_LINE],
    asOf: new Date(now).toISOString().slice(0, 10),
    fileName: `nexus-x-${String(rec.handle || display).toLowerCase()}-record.png`,
  };
}

// ── Verified X authors leaderboard (borst 2026-12-18) ─────────────────────────────────────────────────────────────────
// Ranks ONLY claimed handles, and only on the VERIFIED WALLET'S OWN slice (`handleRecord(...).author`, the same function
// /feed/x/:handle prints), so the board and the handle page can't disagree. Community imports never count here.
// A handle ranks from `X_RANK_MIN_CLOSED` closed calls (the same floor as the callers board, /theses/leaderboard: 5
// graded); below it, it's listed unranked with what it still needs. Order: Net R, then more closed calls, then win
// rate, then the handle (a stable tie-break). Losses included: no net-positive filter, it's a record, not a podium.
export const X_RANK_MIN_CLOSED = 5;
export const X_BOARD_LINE = "Verified authors only, ranked on the calls their own verified wallet posted. Each call is settled from the moment it was posted on Nexus, never from the X post’s time. Community-imported calls are never ranked.";

/** "Needs 3 more closed calls to rank." */
export const needsLine = (closed, min = X_RANK_MIN_CLOSED) => {
  const n = Math.max(0, min - (Number(closed) || 0));
  return `Needs ${n} more closed call${n === 1 ? "" : "s"} to rank.`;
};

const byRank = (a, b) => ((b.netR ?? -Infinity) - (a.netR ?? -Infinity))
  || (b.closed - a.closed) || ((b.winRate ?? -1) - (a.winRate ?? -1)) || (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0);
const byProgress = (a, b) => (b.closed - a.closed) || (b.total - a.total) || (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0);

/**
 * @param {Array} index    importedCalls(...) rows (the shared, cached index)
 * @param {object} handles the stored bindings ({ [key]: binding })
 * @param {{ min?: number }} [opts]
 * @returns {{ ranked: Array, unranked: Array, min: number }}
 */
export function verifiedLeaderboard(index, handles, { min = X_RANK_MIN_CLOSED } = {}) {
  const rows = [];
  for (const [key, b] of Object.entries(handles && typeof handles === "object" ? handles : {})) {
    if (!b || b.handle !== key || !EVM_RE.test(b.wallet || "")) continue;
    const rec = handleRecord(index, key, b);
    if (!rec.verified || !rec.author) continue;
    const a = rec.author;
    rows.push({
      handle: key, display: b.display || rec.display || key, wallet: rec.verified.wallet,
      total: a.total, closed: a.closed, wins: a.wins, losses: a.losses, open: a.open, winRate: a.winRate, netR: a.netR,
    });
  }
  const ranked = rows.filter((r) => r.closed >= min).sort(byRank).map((r, i) => ({ ...r, rank: i + 1 }));
  const unranked = rows.filter((r) => r.closed < min).sort(byProgress).map((r) => ({ ...r, rank: null, needs: min - r.closed, needsLine: needsLine(r.closed, min) }));
  return { ranked, unranked, min };
}

/** One board row in finished words (the component formats nothing). */
export function xBoardRowView(r) {
  return {
    key: r.handle,
    rank: r.rank != null ? `#${r.rank}` : "—",
    handle: `@${r.display || r.handle}`,
    href: `/feed/x/${encodeURIComponent(r.display || r.handle)}`,
    closed: String(r.closed),
    winRate: r.winRate == null ? "—" : `${Math.round(r.winRate * 100)}%`,
    netR: rText(r.netR),
    netTone: toneR(r.netR),
    note: r.rank != null ? null : (r.needsLine || needsLine(r.closed)),
  };
}

// ── Import from X: the verified badge before submit (borst 2026-12-19) ──
// The dialog asks GET /x/verified/:handle (one KV read) while the trader checks the fields. A slow or failed answer
// is ignored silently: no badge, nothing blocked (fail open). "Verified author" keeps its one meaning (the call's
// wallet IS the bound wallet): only the bound wallet importing its own post wears it. Anyone else importing a claimed
// handle's post sees that the handle is verified on Nexus and that their import counts as a community import.

export const VERIFY_LOOKUP_MS = 2500;
export const IMPORT_VERIFIED_ON = "Verified on Nexus";
export const SHARE_TIP = "Tip: on Android, share any X post to Nexus.";

/** A stored binding → { wallet, at } when it really binds this handle to an EVM wallet, else null. Pure. */
export function verifiedOf(binding, handleKey) {
  if (!binding || binding.handle !== handleKey || !EVM_RE.test(binding.wallet || "")) return null;
  return { wallet: binding.wallet, at: binding.at ?? null };
}

/**
 * Ask the server who holds a handle. Never throws, never waits past `timeoutMs`.
 * @param {string} handle
 * @param {{ api: string, fetchImpl?: typeof fetch, timeoutMs?: number }} [opts]
 * @returns {Promise<{ state: "verified", handle: string, wallet: string } | { state: "unclaimed", handle: string } | { state: "unread", handle: string }>}
 */
export async function lookupVerified(handle, { api, fetchImpl = fetch, timeoutMs = VERIFY_LOOKUP_MS } = {}) {
  const h = normalizeHandle(handle);
  if (!h) return { state: "unread", handle: String(handle ?? "") };
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => { ctrl?.abort(); resolve(null); }, timeoutMs); });
  try {
    const read = (async () => {
      const res = await fetchImpl(`${api}/x/verified/${encodeURIComponent(h.key)}`, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) return null;
      return await res.json();
    })().catch(() => null);
    const body = await Promise.race([read, timeout]);
    if (!body || body.handle !== h.key || !("verified" in body)) return { state: "unread", handle: h.key };
    const v = body.verified;
    if (v == null) return { state: "unclaimed", handle: h.key };
    if (typeof v.wallet !== "string" || !EVM_RE.test(v.wallet)) return { state: "unread", handle: h.key };
    return { state: "verified", handle: h.key, wallet: v.wallet };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What the dialog shows next to the post's handle. null = nothing (unclaimed, unread, timed out, another post).
 * @param {{ state: string, handle: string, wallet?: string } | null} lookup
 * @param {string} handleKey  the handle of the post on screen now (a lookup for an older link never shows)
 * @param {string | null} wallet  the connected wallet
 * @returns {{ badge: string, line: string } | null}
 */
export function importBadge(lookup, handleKey, wallet) {
  if (!lookup || lookup.state !== "verified" || !handleKey || lookup.handle !== String(handleKey).toLowerCase()) return null;
  const mine = typeof wallet === "string" && wallet.toLowerCase() === lookup.wallet;
  return mine
    ? { badge: VERIFIED_LABEL, line: "Your wallet is verified for this handle. The call counts on its verified record." }
    : { badge: IMPORT_VERIFIED_ON, line: "Verified to another wallet. Imported from yours, it posts as a community import." };
}

// ── After a claim + after an import (borst 2026-12-19) ─────────────────────────────────────────────────────────────────
// The claim box nudges a newly verified holder to log a call at once; the label says "first" only when the verified
// wallet has none yet (`rec.author.total`, unread = "first" is never claimed: "Import an X post").
/** @param {number | null | undefined} authorTotal */
export function claimNudgeLabel(authorTotal) {
  if (authorTotal === 0) return "Import your first X post";
  if (typeof authorTotal === "number" && authorTotal > 0) return "Import another X post";
  return "Import an X post";
}

/**
 * The posted confirmation's record line, from the SAME lookup the badge used. Verified AND the connected wallet is the
 * bound one = "Counts on @handle’s verified record."; verified to another wallet or unclaimed = a community import, said
 * plainly; unread / a lookup for another handle = null (the server works it out on read, we never guess).
 * @param {{ state: string, handle?: string, wallet?: string } | null} lookup @param {string} handle @param {string | null} wallet
 */
export function postedRecordLine(lookup, handle, wallet) {
  const shown = typeof handle === "string" ? handle.replace(/^@/, "") : "";
  const key = shown.toLowerCase();
  if (!lookup || !key || lookup.handle !== key) return null;
  if (lookup.state === "verified") {
    const mine = typeof wallet === "string" && wallet.toLowerCase() === lookup.wallet;
    return mine
      ? { verified: true, line: `Counts on @${shown}’s verified record.` }
      : { verified: false, line: `Community import: it counts on your record. @${shown} is verified to another wallet.` };
  }
  if (lookup.state === "unclaimed") return { verified: false, line: `Community import: it counts on your record, not as @${shown}’s own.` };
  return null;
}

/**
 * Right after a claim: the calls this wallet ALREADY imported from the handle's posts now count as verified (worked out
 * on read, nothing rewritten). `authorTotal` = the refreshed record's `author.total`; 0 / unread = no line.
 * @param {number | null | undefined} authorTotal @param {string} handle
 */
export function earlierImportsLine(authorTotal, handle) {
  if (typeof authorTotal !== "number" || !(authorTotal > 0) || !handle) return null;
  const n = Math.floor(authorTotal);
  return n === 1
    ? `Your 1 earlier import from @${handle} now counts as verified.`
    : `Your ${n} earlier imports from @${handle} now count as verified.`;
}
