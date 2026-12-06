// Polymarket's gamma markets API, read page by page, with every failure COUNTED (silent-error sweep, borst 2026-12-06).
// Three boards read it: /intel/forecasts, /intel/events and the catalyst board. Each used to turn a failed page into an
// empty list (`.then(r => r.json()).catch(() => [])`) and a 429 / 5xx body into "no markets", then cached that empty
// board for up to 15 minutes, so a Polymarket outage read as a quiet market on the Forecast tab, the drawer's lens, the
// table's forecast column, the calendar and Ask Nexus. Now a page is read only when it answers 2xx with a list; anything
// else is a failed page, and the boards name it (`unread`, `error`) and don't cache it.

export const GAMMA_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

/** The rows of one gamma reply, or null when it isn't a list (an error body, a challenge page). */
export function gammaRows(body) {
  if (Array.isArray(body)) return body;
  if (body && Array.isArray(body.data)) return body.data;
  return null;
}

/**
 * Read gamma pages. Every page that throws, answers non-2xx or answers something that isn't a list is FAILED.
 * @returns {Promise<{ rows: any[], total: number, failed: number }>}
 */
export async function readGamma(urls, { fetchFn = fetch, ua = GAMMA_UA } = {}) {
  const pages = await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetchFn(u, { headers: { "User-Agent": ua, "Accept": "application/json" } });
      if (!r || !r.ok) return null;
      return gammaRows(await r.json());
    } catch { return null; }
  }));
  return { rows: pages.flatMap((p) => p || []), total: urls.length, failed: pages.filter((p) => p == null).length };
}

/** The `unread` line a board carries for failed pages, or null when every page read. */
export const gammaUnread = (g) => (g && g.failed ? `polymarket${g.total > 1 ? ` (${g.failed} of ${g.total} pages)` : ""}` : null);
