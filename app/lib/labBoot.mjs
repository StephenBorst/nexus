// ── GET /lab/boot: the Lab's first paint in ~2 KB (borst 2026-12-17, phone first load) ─────────────────────────────
// The Lab's page Function (functions/lab/index.js → seoGate.mjs gateLabPage) reads this before the app boots and draws
// it as a fixed layer over the boot screen (labBootSnapshot.mjs) until the Lab itself paints. Three pre-written lines,
// each picked from the board the live Lab reads, never re-derived here:
//   regime = /intel/regime `line` + `note` (the status bar's regime line; a stale snapshot is left out, not shown old)
//   story  = /signals/story `title` + `windows` (the status bar's market story: longs and shorts, this week and 30 days)
//   styles = /signals/story `families` (this week by style of bot, the Lab's second line)
// A part whose source didn't read is null and named in `unread`; never a 0 or an empty list in its place. Pure.

const TEXT_MAX = 140;

const str = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, TEXT_MAX) : null);
const ok = (status) => status >= 200 && status < 300;

/** /intel/regime → { line, note } or null (unread, off-shape or stale). */
export function pickRegime(status, body) {
  if (!ok(status) || !body || body.stale === true) return null;
  const line = str(body.line);
  if (!line) return null;
  return { line, note: str(body.note) };
}

/** /signals/story → { title, rows: [[label, longs, shorts]] } (finished strings) or null. */
export function pickStory(status, body) {
  if (!ok(status)) return null;
  const title = str(body?.title);
  const rows = (Array.isArray(body?.windows) ? body.windows : []).map((w) => [str(w?.label), str(w?.sides?.[0]?.usd), str(w?.sides?.[1]?.usd)]);
  return title && rows.length === 2 && rows.every((x) => x.every(Boolean)) ? { title, rows } : null;
}

/** /signals/story → [[style, this week's total]] (finished strings) or null. */
export function pickStyles(status, body) {
  if (!ok(status) || !Array.isArray(body?.families)) return null;
  const rows = body.families.map((f) => [str(f?.name), str(f?.d7?.usd)]);
  return rows.length && rows.every((r) => r.every(Boolean)) ? rows : null;
}

export const BOOT_SOURCES = Object.freeze({
  regime: { path: "/intel/regime", pick: pickRegime },
  story: { path: "/signals/story", pick: pickStory },
  styles: { path: "/signals/story", pick: pickStyles },
});
export const BOOT_PARTS = Object.freeze(Object.keys(BOOT_SOURCES));

/** The reply: each part's data or null, the unread ones named. */
export function labBootReply(read, now = Date.now()) {
  const out = { v: 1, builtAt: now, unread: [] };
  for (const name of BOOT_PARTS) {
    const r = read?.[name];
    out[name] = r && r.data != null ? r.data : null;
    if (out[name] == null) out.unread.push(name);
  }
  return out;
}
