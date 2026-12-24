// ── Crash screens, counted: the rules (pure; shared by the app and lab-api routes-crash.mjs) ─────────────────────
// When the crash screen shows (ErrorBoundary.tsx), the app sends WHERE our own code broke and nothing about the person:
// the page (from a fixed list), the kind, the error's type (from a fixed list) and the first of our built files in the
// stack with its line. No message (it can carry an address or an amount), no URL, no wallet, no id.
export const CRASH_PAGES = ["index", "lab", "perp", "token", "proof", "feed", "analyze", "arena", "intel", "portfolio", "markets", "leaderboard", "rewards", "vaults", "points", "messages", "ops", "other"];
export const CRASH_KINDS = ["render", "chunk"]; // chunk = a page file that wouldn't load, after the one automatic reload
export const CRASH_TYPES = ["Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "other"];
export const CRASH_BODY_MAX = 512;
const AT_RE = /^[\w.-]{1,80}\.js:\d{1,7}:\d{1,7}$/;

export function pageOf(pathname) {
  const seg = String(pathname || "/").split("/")[1] || "index";
  return CRASH_PAGES.includes(seg) ? seg : "other";
}

/** The first of our own built files in a stack ("vendor-a1b2.js:1:2345"), or null. Never the full URL. */
export function codeSpot(stack) {
  const m = /\/assets\/([\w.-]{1,80}\.js):(\d{1,7}):(\d{1,7})/.exec(String(stack || ""));
  return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}

export function crashOf({ pathname, chunk, name, stack }) {
  const at = codeSpot(stack);
  return { page: pageOf(pathname), kind: chunk ? "chunk" : "render", type: CRASH_TYPES.includes(name) ? name : "other", ...(at ? { at } : {}) };
}

/** Off the wire: only known values survive. null = refused. */
export function validateCrash(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { page, kind, type, at } = raw;
  if (!CRASH_PAGES.includes(page) || !CRASH_KINDS.includes(kind) || !CRASH_TYPES.includes(type)) return null;
  if (at !== undefined && (typeof at !== "string" || !AT_RE.test(at))) return null;
  return { page, kind, type, ...(at ? { at } : {}) };
}

/** One line per distinct crash, so repeats add up: "/lab · TypeError · index-a1.js:1:200". */
export const crashKey = (c) => [c.page === "index" ? "/" : `/${c.page}`, c.kind === "chunk" ? "page file didn’t load" : c.type, c.at].filter(Boolean).join(" · ");

/** The owner digest's line; null = none. `unread` = counters that failed to read, said rather than shown as zero. */
export function crashLine({ total, by, unread }) {
  if (!total) return unread ? "unread right now" : null;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${n}× ${k}`).join(" | ");
  return `${total}${unread ? "+ (some unread)" : ""}: ${top}`;
}
