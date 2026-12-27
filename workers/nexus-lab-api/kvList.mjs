// ── Every key under a prefix (2026-11-27) ──
// One KV list() call returns at most 1000 keys; anything after that needs the cursor. Callers that read
// `list({ prefix }).keys` once silently stop at record 1000 (found in the Holders Room audit: the room, the
// public feed, the grader and the boards all did it). This pages to the end. Past `maxPages` it THROWS (2026-12-27): it used
// to return the first 100 pages as if they were all of them, so the newest records were skipped with nobody told.
/** @returns {Promise<{ name: string, metadata?: any }[]>} */
export async function listAllKeys(kv, prefix, { maxPages = 500 } = {}) {
  const out = [];
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    const page = await kv.list(cursor ? { prefix, cursor } : { prefix });
    out.push(...(page?.keys || []));
    if (!page || page.list_complete === true || !page.cursor) return out;
    cursor = page.cursor;
  }
  throw new Error(`more than ${maxPages} pages of keys under ${prefix}: the list was not read to its end`);
}
