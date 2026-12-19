// An X handle's record, as ONE view read by both the link card's words (xHandleMeta.mjs) and its picture
// (workers/nexus-lab-api/routes-xhandlecard.mjs, GET /og/xhandle/:handle.png) (borst 2026-12-19). One split, one place:
//   - VERIFIED: the numbers are the verified wallet's OWN calls (`rec.author`), the slice the Verified X board ranks;
//     never the community record (others' imports aren't the account's calls).
//   - UNVERIFIED: the community's imports, labelled "Unverified · Community-imported".
//   - UNREAD (the bindings couldn't be read): community counts, neither verified nor community-imported claimed.
//   - EMPTY (nothing imported, or no record at all): no numbers.
// Net R is the sum of each closed call's own R (xHandle.mjs recordStats); win % and Net R are never printed without a
// closed call. "Graded from Nexus post time": the grader's rule, never the X post's time.

import { normalizeHandle } from "./xHandle.mjs";
import { SITE } from "./callPageMeta.mjs";

export const OG_HOST = "https://og.nexustradinglabs.com";
export const CARD_FOOTER = "Graded from Nexus post time, never the X post’s time.";
export const PILL_VERIFIED = "✓ VERIFIED AUTHOR";
export const PILL_UNVERIFIED = "UNVERIFIED · COMMUNITY-IMPORTED";
export const PILL_UNREAD = "VERIFICATION UNREAD";

const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
const fin = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Counts shaped the same way whatever slice they come from. */
function slice(s) {
  const closed = num(s?.closed);
  const wins = Math.min(num(s?.wins), closed);
  return {
    total: num(s?.total), closed, wins, losses: closed - wins,
    winRate: closed ? fin(s?.winRate) : null,
    netR: closed ? fin(s?.netR) : null,
  };
}

/**
 * @param {string} handleKey  the normalized key the page / route was asked for
 * @param {object|null} rec   the /x/handle/:handle reply (handleRecord + verifiedUnread), or null on any failure
 * @returns {{ key, display, state: "verified"|"unverified"|"unread"|"empty", stats, community, importers }}
 */
export function xHandleView(handleKey, rec) {
  const h = normalizeHandle(String(handleKey ?? ""));
  const key = h ? h.key : String(handleKey ?? "").toLowerCase();
  const r = rec && typeof rec === "object" && rec.stats && typeof rec.stats === "object" ? rec : null;
  const display = r && normalizeHandle(String(r.display || ""))?.key === key ? r.display : (h?.display || key);
  const community = slice(r?.stats);
  const importers = num(r?.importers);
  if (r && r.verified && r.author && !r.verifiedUnread) return { key, display, state: "verified", stats: slice(r.author), community, importers };
  if (!r || community.total === 0) return { key, display, state: "empty", stats: slice(null), community, importers };
  return { key, display, state: r.verifiedUnread ? "unread" : "unverified", stats: community, community, importers };
}

/** "+3.40R" / "−1.00R" / "0.00R" / null. */
export const rText = (v) => (v == null ? null : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R`);
export const pctText = (v) => (v == null ? null : `${Math.round(v * 100)}%`);

export const RECORD_UNREAD_NOTE = "The record couldn’t be read right now.";

/**
 * The picture's text, top to bottom (the worker draws it, formats nothing). `recordUnread` = the Lab records couldn't
 * be read: the plain card says so, never "no imported calls".
 */
export function xHandleCardModel(view, { recordUnread = false } = {}) {
  const s = view.stats;
  const at = `@${view.display}`;
  const pill = view.state === "verified" ? PILL_VERIFIED : view.state === "unread" ? PILL_UNREAD : view.state === "unverified" ? PILL_UNVERIFIED : null;
  const note = view.state === "verified" ? `Counts only the calls ${at}’s verified wallet posted.`
    : view.state === "unverified" ? `${at} hasn’t claimed this record. Imported by ${plural(view.importers, "wallet")}.`
    : view.state === "unread" ? "Verification couldn’t be read; shown as unverified."
    : recordUnread ? RECORD_UNREAD_NOTE : "No imported calls yet.";
  return {
    handle: at,
    key: view.key,
    state: view.state,
    pill,
    stats: view.state === "empty" ? null : [
      { label: "CLOSED", value: String(s.closed), sub: `of ${plural(s.total, "call")}`, tone: null },
      { label: "WIN %", value: pctText(s.winRate) ?? "—", sub: s.closed ? `${s.wins} won · ${s.losses} lost` : "no closed call yet", tone: null },
      { label: "NET R", value: rText(s.netR) ?? "—", sub: "sum of each call’s R", tone: "money", r: s.netR },
    ],
    note,
    footer: CARD_FOOTER,
    path: `trade.nexustradinglabs.com/feed/x/${view.key}`,
  };
}

/** Changes whenever what the picture shows changes, so X fetches a new card instead of keeping an old one. */
export function xHandleCardVersion(view) {
  const s = view.stats;
  return [view.state, s.total, s.closed, s.wins, s.netR ?? "n", view.state === "unverified" ? view.importers : ""]
    .join("-").replace(/[^0-9A-Za-z._-]/g, "");
}

/** The picture's URL when the shown slice has calls; null (= the site card) for no calls or no record. */
export function xHandleImageUrl(view) {
  if (!view || view.state === "empty" || !view.key || !(view.stats?.total > 0)) return null;
  return `${OG_HOST}/og/xhandle/${encodeURIComponent(view.key)}.png?v=${xHandleCardVersion(view)}`;
}

// ── "Share on 𝕏" (borst 2026-12-19) ─────────────────────────────────────────────────────────────────────────────────────
// A tap on /feed/x/:handle opens X's composer with a post + the PAGE link; X unfurls that link into the picture above
// (gateXHandlePage → og:image). The link carries `?v=` = the card's version: X keeps a card per URL, so a record that
// moved gets a fresh unfurl instead of last week's numbers (the page and the Function ignore the param). Same split as
// the card: verified = the verified wallet's OWN calls; anything else = community imports, labelled unverified. An
// unverified post names the account WITHOUT an "@": a stranger's share must not ping an account that never joined.
// Offered only when the unfurl has a picture (`xHandleImageUrl`); always fits 280 with the link (X counts it as 23).


export const X_POST_MAX = 280;
export const X_LINK_CHARS = 23;
const SHARE_GRADED = "Graded from Nexus post time, never the X post’s time.";

const numbersLine = (s) => (s.closed
  ? `${s.closed} closed · ${pctText(s.winRate)} win · ${rText(s.netR)} Net R`
  : `${plural(s.total, "call")}, none closed yet`);

/** The page link with the card's version, or null when there's no picture to unfurl. */
export function xHandleShareLink(view) {
  if (!xHandleImageUrl(view)) return null;
  return `${SITE}/feed/x/${encodeURIComponent(view.key)}?v=${xHandleCardVersion(view)}`;
}

/** The post's words (the link rides separately). null when there's nothing to share. */
export function xHandleShareText(view) {
  if (!xHandleImageUrl(view)) return null;
  const n = numbersLine(view.stats);
  if (view.state === "verified") return `@${view.display}’s verified record on Nexus: ${n}. ${SHARE_GRADED}`;
  const label = view.state === "unread" ? "Verification couldn’t be read; shown as unverified." : "Unverified: community-imported, not claimed by the account.";
  return `Calls imported from ${view.display}’s X posts, graded on Nexus: ${n}. ${label} ${SHARE_GRADED}`;
}

/** X's composer with the post + link, or null. */
export function xHandleTweetHref(view) {
  const text = xHandleShareText(view);
  const link = xHandleShareLink(view);
  if (!text || !link) return null;
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`;
}

/** What X counts: the text, a space, the link as 23. */
export const xPostLength = (text) => [...String(text)].length + 1 + X_LINK_CHARS;

// ── The prompt right after a claim (borst 2026-12-19) ────────────────────────────────────────────────────────────────────
// The moment someone verifies their handle is when they're most likely to post it. After a successful claim the page
// re-reads the record and shows ONE of three things, from the re-read record only (never assumed from the claim reply):
//   - share:   the record now reads verified FOR THIS WALLET and its own slice has calls → "Share your verified record"
//              with the same post + versioned link as Share on 𝕏.
//   - import:  verified for this wallet but it posted no call yet (no picture to unfurl) → import the first one.
//   - pending: the re-read doesn't show this wallet as verified yet (the store can lag a moment) → check again.
export const CLAIM_SHARE_TITLE = "Share your verified record";
export const CLAIM_IMPORT_LINE = "Your verified record starts with the first call you import from your posts. Calls other wallets imported stay community-imported.";
export const CLAIM_PENDING_LINE = "Verified. The record hasn’t caught up yet; check again in a moment to share it.";

/**
 * @param {object} view    xHandleView(key, rec) of the RE-READ record
 * @param {object|null} rec the re-read /x/handle reply
 * @param {string|null} wallet the connected wallet that just claimed
 */
export function claimSharePrompt(view, rec, wallet) {
  const me = String(wallet || "").toLowerCase();
  if (!me) return null;
  const mine = view?.state === "verified" && String(rec?.verified?.wallet || "").toLowerCase() === me;
  if (!mine) return { kind: "pending", line: CLAIM_PENDING_LINE };
  const href = xHandleTweetHref(view);
  if (!href) return { kind: "import", line: CLAIM_IMPORT_LINE };
  const s = view.stats;
  return {
    kind: "share",
    title: CLAIM_SHARE_TITLE,
    line: `${numbersLine(s)}, on the calls your verified wallet posted. The post links this page; X shows the record card.`,
    href,
    link: xHandleShareLink(view),
    text: xHandleShareText(view),
  };
}
