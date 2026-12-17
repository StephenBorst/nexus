// ── GET /lab/boot: the Lab's first paint in ~2 KB (borst 2026-12-17, phone first load) ─────────────────────────────
// The Lab's page Function (functions/lab/index.js → seoGate.mjs gateLabPage) reads this before the app boots and draws
// it as a fixed layer over the boot screen (labBootSnapshot.mjs) until the Lab itself paints. Three pre-written lines,
// each picked from the board the live Lab reads, never re-derived here:
//   regime = /intel/regime `line` + `note` (the status bar's regime line; a stale snapshot is left out, not shown old)
//   status = /intel/wire `pipeline.line` (the status bar's "0 cleared · 4 leads · …")
//   active = /intel/table `hero.views` "active" (the Runs tab's Active view: its count, coin groups, the top few groups)
// A part whose source didn't read is null and named in `unread`; never a 0 or an empty list in its place. Pure.

export const BOOT_GROUPS_MAX = 6;
const TEXT_MAX = 140;

const str = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, TEXT_MAX) : null);
const nat = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
const ok = (status) => status >= 200 && status < 300;

/** /intel/regime → { line, note } or null (unread, off-shape or stale). */
export function pickRegime(status, body) {
  if (!ok(status) || !body || body.stale === true) return null;
  const line = str(body.line);
  if (!line) return null;
  return { line, note: str(body.note) };
}

/** /intel/wire → { line } (the board's own counts in words) or null. */
export function pickStatus(status, body) {
  if (!ok(status)) return null;
  const line = str(body?.pipeline?.line);
  return line ? { line } : null;
}

/** /intel/table → the Active view: { label, count, groupCount, empty, groups: [{ coin, reads, stage }] } or null. */
export function pickActive(status, body) {
  if (!ok(status)) return null;
  const views = body?.hero?.views;
  if (!Array.isArray(views)) return null;
  const v = views.find((x) => x && x.id === "active");
  if (!v) return null;
  const count = nat(v.count), groupCount = nat(v.groupCount);
  if (count == null || groupCount == null) return null;
  const groups = (Array.isArray(v.groups) ? v.groups : [])
    .map((g) => ({ coin: str(g?.coin), reads: str(g?.reads), stage: str(g?.stage) }))
    .filter((g) => g.coin)
    .slice(0, BOOT_GROUPS_MAX);
  return { label: str(v.label) || "Active", count, groupCount, empty: str(v.empty), groups };
}

export const BOOT_SOURCES = Object.freeze({
  regime: { path: "/intel/regime", pick: pickRegime },
  status: { path: "/intel/wire", pick: pickStatus },
  active: { path: "/intel/table", pick: pickActive },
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
