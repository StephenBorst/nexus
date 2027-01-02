// When /feed needs the WHOLE feed (2027-01-02). The first page (feedFirst.mjs, 28 KB) already draws the newest 20 calls, each
// with its caller's whole record, and the page still pulled all 557 KB behind it for every visitor. Now it is asked for only
// by something the first page can't answer. Once asked for it stays for the visit. Pure, tested.

/** A first page built longer ago than this is asked for again (labFeed's `chase`): the server hands out its stored copy and
 *  rebuilds it behind the visitor, so after a quiet hour the copy is an hour old. The whole feed used to correct it. */
export const FIRST_MAX_AGE_MS = 60_000;

/**
 * @param {{ plain: boolean, first: { data: any, failedAt: number | null, source: string | null } | undefined }} s
 *   plain = the newest-first list with no search, filter, sort or other view ("Show more" asks for the rest itself);
 *   first = the first page's entry in the Lab feed
 */
export function needsWholeFeed({ plain, first }) {
  if (!plain) return true;
  // The first page couldn't be read (or an old server has none): the whole feed is the way in, as before. A saved copy whose refresh failed counts too.
  return !!first && first.failedAt != null && first.source !== "live";
}
