// The Feed's first page (borst 2026-12-31). /feed downloaded all 538 public calls (555 KB) to draw the newest 20, and kept
// nothing between visits. `GET /feed?page=first` is those 20, each caller's whole settled record beside them, and the total;
// the page draws it at once (from this device's last copy, then from the server) while the whole feed loads behind it.
// One rule, two users: lab-api builds it (routes-feed.mjs) and the page keeps a copy built from the whole feed. Pure, tested.
import { API } from "./feedSources.mjs";
import { feedRecords } from "./feedRecord.mjs";

/** Calls per page of the feed: what the first page carries is exactly what the page draws first. */
export const FEED_PAGE = 20;
export const FEED_URL = `${API}/feed`;
export const FEED_FIRST_URL = `${FEED_URL}?page=first`;
export const FEED_FIRST_COPY = "nx_feed_first_v1";

/**
 * @param {any[]} feed the whole public feed (calls + resolution rows, any order)
 * @param {number} now
 * @returns {{ v: 1, builtAt: number, feed: any[], records: Record<string, { graded: number, wins: number, netR: number }>, total: number }}
 */
export function firstPage(feed, now = Date.now()) {
  const calls = (feed || []).filter((t) => t && !t.resolution).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const page = calls.slice(0, FEED_PAGE);
  // the record is each caller's WHOLE record, never a count over these 20
  const all = feedRecords(calls);
  const records = {};
  for (const t of page) { const w = String(t.wallet || "").toLowerCase(); const r = all.get(w); if (r) records[w] = r; }
  return { v: 1, builtAt: now, feed: page, records, total: calls.length };
}

/** A reply this page can draw. A server without the route sends the whole feed instead: not a first page, so it is refused. */
export const firstOk = (b) => b?.v === 1 && Number.isFinite(b.builtAt) && Array.isArray(b.feed) && b.feed.length > 0 && !!b.records;

/** The whole feed's rows, or null when the reply isn't one (an error body is unread, never an empty feed). */
export const feedRows = (body) => (Array.isArray(body?.feed) ? body.feed : null);
