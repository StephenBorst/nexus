// The ONE place an X compose link is built. Every "share on X" button, in app code and in the libs the app shares, goes
// through xShareHref, so moving from /intent/tweet to /intent/post (or anywhere else) is the one constant below.
// Callers keep their own copy, link and tracking params: this only assembles and encodes the compose URL.

const X_SHARE_BASE = "https://x.com/intent/tweet";

/**
 * The X compose link for a post: the text, plus the link to attach when there is one.
 * Text and link are each percent-encoded exactly once, so a "&", "?", "#", "%" or a newline in either survives, and a
 * "&v=..." inside the link is not read as a second param. The `url` param is left out (never sent empty) when there is no link.
 * @param {string} text the post text
 * @param {string | null | undefined} [url] the link X appends and unfurls; left out of the compose link when empty or not a string
 * @returns {string} https://x.com/intent/tweet?text=...  (with &url=... when a link was given)
 */
export function xShareHref(text, url) {
  const q = "text=" + encodeURIComponent(String(text ?? ""));
  return X_SHARE_BASE + "?" + q + (typeof url === "string" && url ? "&url=" + encodeURIComponent(url) : "");
}
