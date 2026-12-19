// The Verified X board (/feed?board=x) as a link card (borst 2026-12-19). ONE view read by both the preview's words
// (xHandleMeta.mjs xBoardMeta) and its picture (workers/nexus-lab-api/routes-xboardcard.mjs, GET /og/xboard.png):
//   - the rows are GET /x/leaderboard's `ranked` (verifiedLeaderboard: claimed handles only, each on its verified
//     wallet's OWN calls, ranked from X_RANK_MIN_CLOSED closed calls, Net R first, losses included), top 5 by rank;
//   - each row's words come from xBoardRowView, the board's own (rank, @handle, closed, win %, Net R);
//   - nothing ranked, a failed / slow / odd reply = no picture (the site card); the route then draws a plain card.
// Net R is the one green / red mark (a graded R is money); every other mark ink. No verdict, no "best", no podium.

import { xBoardRowView } from "./xHandle.mjs";
import { OG_HOST } from "./xHandleCard.mjs";

export const XBOARD_TOP = 5;
export const XBOARD_FOOTER = "Verified X handles only · Graded from Nexus post time";
export const XBOARD_EMPTY_NOTE = "No verified author has enough closed calls to rank yet.";
export const XBOARD_UNREAD_NOTE = "The board couldn’t be read right now.";
export const XBOARD_PATH = "trade.nexustradinglabs.com/feed?board=x";

const fin = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);

/** The /x/leaderboard reply's ranked rows, checked, in rank order; [] for anything odd. */
export function rankedRows(reply) {
  const rows = reply && typeof reply === "object" && Array.isArray(reply.ranked) ? reply.ranked : [];
  return rows
    .filter((r) => r && typeof r.handle === "string" && r.handle && Number.isInteger(r.rank) && r.rank > 0 && Number(r.closed) > 0)
    .sort((a, b) => a.rank - b.rank);
}

/**
 * @param {object|null} reply  GET /x/leaderboard's JSON, or null when it couldn't be read
 * @returns {{ state: "ranked"|"empty"|"unread", ranked: number, rows: Array, note: string|null, footer, path }}
 */
export function xBoardCardModel(reply) {
  if (!reply || typeof reply !== "object" || !Array.isArray(reply.ranked)) {
    return { state: "unread", ranked: 0, rows: [], note: XBOARD_UNREAD_NOTE, footer: XBOARD_FOOTER, path: XBOARD_PATH };
  }
  const all = rankedRows(reply);
  const rows = all.slice(0, XBOARD_TOP).map((r) => {
    const v = xBoardRowView(r);
    return { rank: v.rank, handle: v.handle, closed: v.closed, winRate: v.winRate, netR: v.netR, r: fin(r.netR) };
  });
  return {
    state: rows.length ? "ranked" : "empty",
    ranked: all.length,
    rows,
    note: rows.length ? null : XBOARD_EMPTY_NOTE,
    footer: XBOARD_FOOTER,
    path: XBOARD_PATH,
  };
}

// FNV-1a, 32-bit: a short, pure, synchronous fingerprint (the Pages Function and the worker both compute it).
function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/** Changes whenever what the picture shows changes (the printed words of the top 5 + the ranked count). */
export function xBoardCardVersion(model) {
  return fnv1a(JSON.stringify([model.state, model.ranked, model.rows.map((r) => [r.rank, r.handle, r.closed, r.winRate, r.netR])]));
}

/** The picture's URL when at least one author ranks; null (= the site card) otherwise. */
export function xBoardImageUrl(reply) {
  const m = xBoardCardModel(reply);
  if (m.state !== "ranked") return null;
  return `${OG_HOST}/og/xboard.png?v=${xBoardCardVersion(m)}`;
}

// ── Share the board on X (borst 2026-12-19) ───────────────────────────────────────────────────────────────────────────────────────────────────
// X caches a link's card per URL, so the shared link carries the card's own version (?v=, the same fingerprint as
// /og/xboard.png?v=) while at least one author ranks: when the top 5 changes the URL changes and X reads the new card.
// The gate only looks at `board`, so the extra param changes nothing about the page. Nothing ranked = the plain link.
export const XBOARD_SHARE_TEXT = "Verified X Leaderboard on Nexus — graded from Nexus post time, never the X post’s time.";
const SHARE_ORIGIN_FALLBACK = "https://trade.nexustradinglabs.com";

/** The board's shareable link: <origin>/feed?board=x, plus &v=<card version> while someone ranks. `reply` = GET /x/leaderboard's JSON. */
export function xBoardShareUrl(origin, reply) {
  const base = (String(origin || "").trim().replace(/\/+$/, "") || SHARE_ORIGIN_FALLBACK) + "/feed?board=x";
  const m = xBoardCardModel(reply);
  return m.state === "ranked" ? base + "&v=" + xBoardCardVersion(m) : base;
}

/** The x.com compose link: the plain-English text plus the board link (both percent-encoded). */
export function xBoardShareIntent(url, text = XBOARD_SHARE_TEXT) {
  return "https://x.com/intent/tweet?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(url);
}
