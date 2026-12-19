// Link cards for X handle records (/feed/x/:handle) and the Verified X board (/feed?board=x) (borst 2026-12-19).
//
// X and Telegram don't run JavaScript, so a shared /feed/x/@kai link unfurled as the site blurb. The Pages Functions
// (functions/feed/x/[handle].js, functions/feed/index.js) write these into the HTML head before any script runs, through
// the same injector as every other card (injectCallMeta). ONE source for the words: xHandle.mjs (labels, the stats the
// record page prints). Rules:
//   - VERIFIED: the numbers are the verified wallet's OWN calls (`rec.author`), the slice the board ranks, never the
//     community record (others' imports aren't the account's calls).
//   - UNVERIFIED: labelled as such in the title AND the description; the counts are the community's imports.
//   - Bindings unread: never called verified OR unverified; said in words, community counts only.
//   - Nothing imported / a failed, slow or odd reply: the plain fallback, no numbers. The page always loads.
//   - "Graded from the moment each call was posted on Nexus": never the X post's time (the grader's rule).

import { SITE } from "./callPageMeta.mjs";
import { SITE_TITLE, DEFAULT_IMAGE } from "./routeMeta.mjs";
import { normalizeHandle } from "./xHandle.mjs";
import { xHandleView, xHandleImageUrl } from "./xHandleCard.mjs";
import { xBoardImageUrl } from "./xBoardCard.mjs";

const SUFFIX = ` | ${SITE_TITLE}`;
export const GRADED_FROM_NEXUS = "Graded from the moment each call was posted on Nexus, never from the X post’s time.";
export const FALLBACK_DESCRIPTION = `Track and grade trade calls imported from X. ${GRADED_FROM_NEXUS}`;
export const X_BOARD_TITLE = "Verified X Leaderboard · Nexus";
export const X_BOARD_DESCRIPTION = "Only X handles whose owner proved control of the account are ranked, each by the Net R of the calls its own wallet posted. Graded from the moment each call was posted on Nexus, losses included. Unverified imports never rank.";

const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : null);
const rText = (v) => (Number.isFinite(v) ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R` : null);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);

/** "12 closed · 58% win · +3.40R Net R", or "No closed calls yet" (win % / Net R never printed without a closed call). */
export function statsLine(s) {
  const closed = num(s?.closed);
  if (!closed) return "No closed calls yet";
  const parts = [`${closed} closed`];
  const w = pct(Number(s?.winRate));
  if (w) parts.push(`${w} win`);
  const r = rText(Number(s?.netR));
  if (r) parts.push(`${r} Net R`);
  return parts.join(" · ");
}

const base = (h, title, description, image = null) => ({
  title: `${title}${SUFFIX}`,
  headline: title,
  description,
  url: `${SITE}/feed/x/${encodeURIComponent(h.key)}`,
  image: image || DEFAULT_IMAGE,
  type: "website",
  publishedAt: null,
});

/**
 * The head for /feed/x/:handle. `reply` = the /x/handle/:handle JSON, or null (miss, error, timeout, non-2xx).
 * The split (verified slice / community / unread / empty) is xHandleView's, the same one the picture draws; the picture
 * (GET /og/xhandle/:handle.png) is used only when the shown slice has calls, else the site card.
 * @returns {object|null} injectCallMeta's shape; null only for a path that isn't a handle (the page is then served as is)
 */
export function xHandleMeta(handleParam, reply) {
  let raw = String(handleParam ?? "");
  try { raw = decodeURIComponent(raw); } catch { /* keep as typed */ }
  const h = normalizeHandle(raw);
  if (!h) return null;
  const v = xHandleView(h.key, reply);
  const at = `@${v.key === h.key && reply ? v.display : h.display}`;
  const img = xHandleImageUrl(v);
  if (v.state === "verified") {
    return base(h, `${at} · Verified on Nexus`,
      `${statsLine(v.stats)}, on the calls ${at}’s verified wallet posted. ${GRADED_FROM_NEXUS}`, img);
  }
  if (v.state === "empty") return base(h, `${at} on Nexus`, FALLBACK_DESCRIPTION);
  const counts = `${plural(v.community.total, "imported call")} · ${statsLine(v.community)}`;
  const by = v.importers ? ` Imported by ${plural(v.importers, "wallet")}.` : "";
  if (v.state === "unread") {
    return base(h, `${at} on Nexus`, `Verification couldn’t be read; shown as unverified. ${counts}.${by} ${GRADED_FROM_NEXUS}`, img);
  }
  return base(h, `${at} · Community-imported on Nexus`,
    `Unverified: ${at} hasn’t claimed this record. ${counts}.${by} ${GRADED_FROM_NEXUS}`, img);
}

/** True for /feed?board=x (the only search that gets the board's head). */
export function isXBoardSearch(search) {
  try { return new URLSearchParams(String(search || "")).get("board") === "x"; } catch { return false; }
}

/**
 * /feed?board=x → the Verified X board's head; any other /feed search → null (the route's own meta).
 * `reply` = GET /x/leaderboard's JSON, or null (miss, error, timeout, non-2xx): the picture is the board's own card
 * (GET /og/xboard.png, versioned) only while at least one author ranks; otherwise the site card. The words never change.
 */
export function xBoardMeta(search, reply = null) {
  if (!isXBoardSearch(search)) return null;
  let image = null;
  try { image = xBoardImageUrl(reply); } catch { image = null; }
  return {
    title: `${X_BOARD_TITLE}${SUFFIX}`,
    headline: X_BOARD_TITLE,
    description: X_BOARD_DESCRIPTION,
    url: `${SITE}/feed?board=x`,
    image: image || DEFAULT_IMAGE,
    type: "website",
    publishedAt: null,
  };
}

export const xBoardLookupUrl = (labApi) => `${labApi}/x/leaderboard`;

export const xHandleLookupUrl = (labApi, handleParam) => {
  let raw = String(handleParam ?? "");
  try { raw = decodeURIComponent(raw); } catch { /* keep */ }
  const h = normalizeHandle(raw);
  return h ? `${labApi}/x/handle/${encodeURIComponent(h.key)}` : null;
};
