// Android / PWA share sheet → "Import from X" (borst 2026-12-19).
//
// The web manifest's `share_target` (tools/manifest/manifest.mjs) sends a shared post to
// /feed?share_title=…&share_text=…&share_url=…. Apps disagree on where the link goes: X's own share puts it in
// share_url, many Android paths put "Check out this post … https://x.com/a/status/1?s=46&t=…" in share_text with
// share_url empty. `?import=<link>` is our own short form (a link anyone can build). This module finds the first
// valid X status link in those params (share_url → import → share_text → share_title), canonical via parseXUrl, and
// says which params to strip so a reload doesn't re-open the dialog. Nothing valid = no dialog, params still cleaned.
// It never touches ?board= or ?x= (their own handlers).

import { parseXUrl } from "./xCallImport.mjs";

export const SHARE_PARAMS = Object.freeze(["share_url", "import", "share_text", "share_title"]);
const MAX_SCAN = 2000; // a shared text longer than this is cut before scanning

// A link-shaped token on an X / Twitter host, with or without the scheme. Stops at whitespace and quotes.
const LINK_RE = /(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^\s"'<>]+/gi;

/** The first canonical X status link in free text ("https://x.com/a/status/1"), or null. */
export function findXStatusUrl(text) {
  if (typeof text !== "string" || !text) return null;
  const s = text.slice(0, MAX_SCAN);
  for (const m of s.matchAll(LINK_RE)) {
    // Trailing sentence punctuation or a closing bracket is not part of the link.
    const raw = m[0].replace(/[).,;:!?\]}>…]+$/u, "");
    // A match glued to a longer host ("notx.com/…") isn't an X link.
    const before = m.index > 0 ? s[m.index - 1] : "";
    if (before && /[A-Za-z0-9.-]/.test(before)) continue;
    const p = parseXUrl(raw);
    if (p) return p.url;
  }
  return null;
}

/**
 * Read a /feed search string. Returns { url, present, search }:
 *  url     = the first canonical status link found (or null: open nothing),
 *  present = whether any share param was there at all (only then should the caller rewrite the URL),
 *  search  = the search string with every share param removed, every other param (board, x, …) kept as is.
 */
export function shareImportFromSearch(search) {
  const params = new URLSearchParams(typeof search === "string" ? search : "");
  let url = null, present = false;
  for (const k of SHARE_PARAMS) {
    if (!params.has(k)) continue;
    present = true;
    if (!url) url = findXStatusUrl(params.get(k) || "");
  }
  for (const k of SHARE_PARAMS) params.delete(k);
  const rest = params.toString();
  return { url, present, search: rest ? `?${rest}` : "" };
}
