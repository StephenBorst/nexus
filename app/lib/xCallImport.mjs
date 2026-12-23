// Import a call from a post on X (borst 2026-12-18, MVP). A trader pastes an X post's link (and, if we can't read it, its
// text); this reads the setup out of it, the trader confirms every field, and the call is published through the SAME path
// as a Thesis Engine call (appendToLab → PUT /lab → prepareSeal). So it is graded by the same grader, the same way.
//
// What "imported from X" does NOT mean (the honest part, said on screen):
//   • The record starts when the call is posted ON NEXUS, at the server's own clock and live mark, never at the post's time.
//     The grader can't be asked to grade a time before the call existed here: otherwise anyone could import only the posts
//     that already won. The post's own time is shown beside it as a fact, from the post's id (X ids carry their time).
//   • Nexus can't tell who wrote the post. The link is the source, not proof of authorship; the call is on the importer's
//     record either way.
//   • A call is graded on one target. A post with no target gets the house contract's 1.5R, labelled, and editable.
//
// Pure, no network. Tested in xCallImport.test.mjs. The server keeps `sourcePost` only through `cleanSourcePost`.

/** X's snowflake epoch (2010-11-04T01:42:54.657Z). An id's top bits are milliseconds since it. */
const X_EPOCH_MS = 1288834974657;
/** Ids before snowflakes started carry no time. */
const FIRST_SNOWFLAKE_MS = Date.UTC(2010, 10, 4);

export const X_SOURCE = "x-post";
/** No target in the post → this many R, the house contract's target (rContract: 1.5R). */
export const DEFAULT_TARGET_R = 1.5;

const HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const ID_RE = /^[0-9]{1,20}$/;

/** The post's time from its id (ms), or null for an id with no time in it. */
export function snowflakeTime(id) {
  // Snowflakes are 15+ digits; the old sequential ids (2006–2010) are shorter and carry no time.
  if (typeof id !== "string" || !ID_RE.test(id) || id.length < 15) return null;
  let ms;
  try { ms = Number(BigInt(id) >> 22n) + X_EPOCH_MS; } catch { return null; }
  return ms >= FIRST_SNOWFLAKE_MS && Number.isFinite(ms) ? ms : null;
}

/**
 * An X post link → { handle, id, url, postedAt } with url = the one canonical form https://x.com/<handle>/status/<id>,
 * or null. Takes x.com / twitter.com (www., mobile.), with or without https://, query and hash ignored, /photo/1 etc.
 */
export function parseXUrl(input) {
  if (typeof input !== "string") return null;
  let s = input.trim();
  if (!s || s.length > 300) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || u.port) return null;
  if (!HOSTS.has(u.hostname.toLowerCase())) return null;
  const seg = u.pathname.split("/").filter(Boolean);
  if (seg.length < 3 || !/^status(es)?$/i.test(seg[1])) return null;
  const [handle, , id] = seg;
  if (!HANDLE_RE.test(handle) || !ID_RE.test(id) || /^0+$/.test(id)) return null;
  const postedAt = snowflakeTime(id);
  if (postedAt == null) return null;
  return { handle, id, url: `https://x.com/${handle}/status/${id}`, postedAt };
}

/**
 * Pull a valid x.com/twitter.com status URL out of text (e.g. mobile share blobs)
 * and normalize it to canonical https://x.com/<handle>/status/<id>, stripping tracking params.
 * Returns the canonical URL string, or null if no valid status link is found.
 */
export function extractXStatusUrl(input) {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!s || s.length > 1000) return null;
  const direct = parseXUrl(s);
  if (direct) return direct.url;
  // Left edge: not inside another host or path (evilx.com/\u2026, evil.com/x.com/\u2026), and the id is read whole (a 21-digit id is no id).
  const match = s.match(/(?<![A-Za-z0-9_.@\/-])(?:https?:\/\/)?(?:(?:www\.|mobile\.)?(?:x\.com|twitter\.com))\/(?:#!\/)?([A-Za-z0-9_]{1,15})\/status(?:es)?\/([0-9]{1,20})(?![0-9])/i);
  if (!match) return null;
  const [, handle, id] = match;
  if (!HANDLE_RE.test(handle) || !ID_RE.test(id) || /^0+$/.test(id)) return null;
  const postedAt = snowflakeTime(id);
  if (postedAt == null) return null;
  return `https://x.com/${handle}/status/${id}`;
}

/** What the server keeps as a call's `sourcePost`: the canonical link, or null (dropped). Exact match only. */
export function cleanSourcePost(v) {
  if (typeof v !== "string") return null;
  const p = parseXUrl(v);
  return p && p.url === v ? p.url : null;
}

// ── Reading the setup out of the text ─────────────────────────────────────────────────────────────────────────────────

const LONG_WORDS = /\b(long(?:ed|ing|s)?|buy(?:ing)?|bought|bid(?:ding)?)\b/i;
const SHORT_WORDS = /\b(short(?:ed|ing|s)?(?![\s-]term)|sell(?:ing)?|sold)\b/i;
// A number as traders write it: $45,060 · 45060 · 45.06k · 0.000231 · 1.2m
const NUM = String.raw`\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s?([kKmM])?(?![A-Za-z0-9%])`;
const NUM_RE = new RegExp(NUM, "g");

/** "$45,060" / "45.5k" → 45060 / 45500, or null. */
export function readNumber(raw, suffix) {
  if (raw == null) return null;
  const n = Number(String(raw).replace(/[,$\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const mult = /k/i.test(suffix || "") ? 1e3 : /m/i.test(suffix || "") ? 1e6 : 1;
  return n * mult;
}

/** Every number after a label, up to the next label or line end: "TP 46k / 47k" → [46000, 47000]. */
function numbersAfter(text, labelRe) {
  const out = [];
  const re = new RegExp(String.raw`(?<![A-Za-z])(?:${labelRe.source})(?![A-Za-z])\s*[:=@\-–]?\s*((?:[^\n]*?))(?=\n|$|\b(?:entry|stop|stops|sl|tp\d?|targets?|tgt|pt\d?|take\s*profits?|inval(?:idation)?)\b)`, "gi");
  let m;
  while ((m = re.exec(text))) {
    const seg = m[1];
    let n;
    NUM_RE.lastIndex = 0;
    while ((n = NUM_RE.exec(seg))) { const v = readNumber(n[1], n[2]); if (v != null) out.push(v); }
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

const ENTRY_LABEL = /entry(?:\s*zone)?|entries|ep|filled(?:\s*at)?|in\s*at|here|at|@/;
const STOP_LABEL = /stop[\s-]*loss|stops?|sl|inval(?:idation)?|invalid(?:ated)?\s*(?:below|above)?/;
// "TP1 3,250" / "TP 1: 3,250", but "tp 44k" is TP then 44k (a spaced digit counts only before ":" / "=" / ")").
const TARGET_LABEL = /take[\s-]*profits?|targets?|(?:tp|tgt|tg|pt)(?:\s?\d(?=\s*[:=)])|\d(?![\d.,]))?/;

/** The coin a post names: $BTC, #ETH, BTC/USDT, SOLUSDT, ETH-PERP, or a lone ticker right next to the side word. */
export function readCoin(text) {
  const t = String(text || "");
  const tag = t.match(/[$#]([A-Za-z][A-Za-z0-9]{0,11})\b/);
  if (tag) return normCoin(tag[1]);
  const pair = t.match(/\b([A-Z][A-Z0-9]{1,11})\s?(?:\/|-)?\s?(?:USDT|USDC|USD|PERP)\b/);
  if (pair) return normCoin(pair[1]);
  const near = t.match(/\b(?:long(?:ed|ing)?|short(?:ed|ing)?|bought|sold)\s+([A-Z][A-Z0-9]{1,11})\b/i);
  if (near && /^[A-Z0-9]+$/.test(near[1])) return normCoin(near[1]);
  return null;
}

function normCoin(c) {
  const up = String(c).toUpperCase().replace(/(USDT|USDC|PERP)$/, "");
  return /^[A-Z][A-Z0-9]{0,11}$/.test(up) ? up : null;
}

/** LONG / SHORT from the post's own words, or null when it says neither, or both. */
export function readSide(text) {
  const t = String(text || "");
  const l = LONG_WORDS.test(t), s = SHORT_WORDS.test(t);
  if (l && !s) return "LONG";
  if (s && !l) return "SHORT";
  return null;
}

/**
 * Read a post's text into a draft. Never invents a side, a coin or a level: anything it can't read is null and named
 * in `missing`. An entry written as a range ("entry 45,000-45,200") becomes its middle, said in `notes`.
 * → { coin, side, entry, stop, targets: number[], notes: string[], missing: string[] }
 */
export function parseCallText(text) {
  const raw = String(text || "").slice(0, 2000);
  const notes = [];
  // Strip links so a status id or a chart URL never reads as a price.
  const t = raw.replace(/https?:\/\/\S+/g, " ").replace(/[“”]/g, '"');
  const coin = readCoin(t);
  const side = readSide(t);
  if (side == null && LONG_WORDS.test(t) && SHORT_WORDS.test(t)) notes.push("The post says both long and short: pick the side.");

  const stops = numbersAfter(t, STOP_LABEL);
  const targets = numbersAfter(t, TARGET_LABEL);
  let entries = numbersAfter(t, ENTRY_LABEL);
  // "Shorted $BTC here $45,060" / "Long ETH 3,120": the first number after the side word, when no label gave one.
  if (!entries.length) {
    const m = t.match(new RegExp(String.raw`\b(?:long(?:ed|ing)?|short(?:ed|ing)?|bought|sold|buy|sell)\b(?:[^\n\d$]|\$[A-Za-z]){1,40}?${NUM}`, "i"));
    if (m) { const v = readNumber(m[1], m[2]); if (v != null) entries = [v]; }
  }
  // A level that is also a stop or a target isn't the entry.
  entries = entries.filter((v) => !stops.includes(v) && !targets.includes(v));
  let entry = null;
  if (entries.length >= 2 && /entry\s*zone|entries|\d\s*[-–]\s*\$?\d/i.test(t)) {
    const [a, b] = entries;
    entry = (a + b) / 2;
    notes.push(`The entry was a range (${fmt(a)}–${fmt(b)}): used the middle, ${fmt(entry)}.`);
  } else if (entries.length) entry = entries[0];

  const stop = stops.length ? stops[0] : null;
  if (stops.length > 1) notes.push(`More than one stop in the post: used the first, ${fmt(stop)}.`);

  const missing = [];
  if (!coin) missing.push("coin");
  if (!side) missing.push("side");
  if (entry == null) missing.push("entry");
  if (stop == null) missing.push("stop");
  return { coin, side, entry, stop, targets, notes, missing };
}

/** A target at `r` R from entry on the call's side, or null. */
export function targetAtR(side, entry, stop, r = DEFAULT_TARGET_R) {
  const e = Number(entry), s = Number(stop);
  if (!(e > 0) || !(s > 0) || (side !== "LONG" && side !== "SHORT")) return null;
  const risk = side === "LONG" ? e - s : s - e;
  if (!(risk > 0)) return null;
  const t = side === "LONG" ? e + r * risk : e - r * risk;
  return t > 0 ? Number(t.toPrecision(8)) : null;
}

/**
 * The form's starting values from a parse: the first target the post gives on the right side of the entry, else
 * the 1.5R default (`targetDefaulted` true, said on screen). Strings, for the inputs.
 */
export function draftFromParse(p) {
  const side = p?.side ?? null;
  const entry = p?.entry ?? null, stop = p?.stop ?? null;
  const onSide = (p?.targets || []).filter((v) => side === "LONG" ? v > entry : side === "SHORT" ? v < entry : true);
  let target = entry != null && side ? onSide[0] ?? null : (p?.targets || [])[0] ?? null;
  let targetDefaulted = false;
  if (target == null) { target = targetAtR(side, entry, stop); targetDefaulted = target != null; }
  const extra = onSide.length > 1 ? onSide.length - 1 : 0;
  return {
    coin: p?.coin ?? "", side,
    entry: entry != null ? String(entry) : "", stop: stop != null ? String(stop) : "", target: target != null ? String(target) : "",
    targetDefaulted, extraTargets: extra,
  };
}

// ── Checking the confirmed fields ─────────────────────────────────────────────────────────────────────────────────────

const pos = (v) => { const n = Number(String(v ?? "").replace(/[,$\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };

/**
 * Every problem with the confirmed fields, in plain words (empty = publishable). `listed(coin)` answers whether the
 * plain market PERP_<COIN>_USDC is listed (the grader reads only those); null = the list isn't read yet.
 * @param {{ coin?: string, side?: string | null, entry?: string | number, stop?: string | number, target?: string | number }} f
 * @param {{ listed?: ((coin: string) => boolean) | null, source?: object | null }} [opts]
 * @returns {string[]}
 */
export function importProblems(f, { listed = null, source = null } = {}) {
  const out = [];
  if (!source) out.push("Paste a link to a post on x.com.");
  const coin = String(f?.coin || "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,11}$/.test(coin)) out.push("Pick the coin.");
  else if (listed && listed(coin) === false) out.push(`${coin} isn’t a market on Nexus, so it can’t be settled.`);
  if (f?.side !== "LONG" && f?.side !== "SHORT") out.push("Pick long or short.");
  const e = pos(f?.entry), s = pos(f?.stop), t = pos(f?.target);
  if (e == null) out.push("Entry must be a price above zero.");
  if (s == null) out.push("Stop must be a price above zero.");
  if (t == null) out.push("Target must be a price above zero.");
  if (e != null && s != null && (f?.side === "LONG" || f?.side === "SHORT")) {
    if (f.side === "LONG" && s >= e) out.push("On a long, the stop must be below the entry.");
    if (f.side === "SHORT" && s <= e) out.push("On a short, the stop must be above the entry.");
    if (t != null && f.side === "LONG" && t <= e) out.push("On a long, the target must be above the entry.");
    if (t != null && f.side === "SHORT" && t >= e) out.push("On a short, the target must be below the entry.");
    if (Math.abs(e - s) / e > 0.5) out.push("The stop is more than 50% from the entry. Check the numbers.");
  }
  return out;
}

/** How far the entry sits from the live price, in words, or null. The grader fills at the post only within 0.3%. */
export function entryVsMarkLine(entry, mark, atMarkPct = 0.3) {
  const e = pos(entry), m = Number(mark);
  if (e == null || !(m > 0)) return null;
  const pct = ((e - m) / m) * 100;
  if (Math.abs(pct) <= atMarkPct) return `Entry is at the live price (${fmt(m)}): the call fills when you post.`;
  return `Entry is ${Math.abs(pct).toFixed(pct > -10 && pct < 10 ? 2 : 1)}% ${pct > 0 ? "above" : "below"} the live price (${fmt(m)}). The call waits until price trades at your entry, and is settled from then.`;
}

/** The post's own time vs now, in words. */
export function postTimeLine(postedAt, now = Date.now()) {
  const p = Number(postedAt);
  if (!(p > 0)) return null;
  const when = new Date(p).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  const ageH = (now - p) / 3_600_000;
  const age = ageH < 1 ? "under an hour ago" : ageH < 48 ? `${Math.floor(ageH)}h ago` : `${Math.floor(ageH / 24)} days ago`;
  return `Posted on X ${when} UTC (${age}). The record starts when you post it here, not then.`;
}

/** The call as the Lab stores it. Published (isPublic), graded like any Thesis Engine call. */
export function importedCall(f, source, now = Date.now()) {
  const coin = String(f.coin).trim().toUpperCase();
  const t = {
    id: `xpost_${now}`, symbol: coin, direction: f.side,
    entryPrice: pos(f.entry), stopLoss: pos(f.stop), takeProfit1: pos(f.target), takeProfit2: 0,
    startedFrom: X_SOURCE, sourcePost: source.url,
    createdAt: now, isPublic: true, status: "ACTIVE", actualPnl: null,
    positionSize: 0, leverage: 0, riskReward: 0, notes: "",
  };
  const risk = Math.abs(t.entryPrice - t.stopLoss);
  t.riskReward = risk > 0 ? Math.round((Math.abs(t.takeProfit1 - t.entryPrice) / risk) * 100) / 100 : 0;
  return t;
}

/** The "From X" link on a card: the canonical link + "@handle", or null (anything else is never drawn as a link). */
export function sourcePostLink(v) {
  const url = cleanSourcePost(v);
  if (!url) return null;
  const p = parseXUrl(url);
  return { url, handle: p.handle, label: `From X · @${p.handle}` };
}

function fmt(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n);
  return v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(Number(v.toPrecision(6)));
}
