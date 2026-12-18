// One-tap hand-off into the Thesis Engine as a URL (borst 2026-12-05, Lab upgrade Phase 2): every board that starts a
// call writes the same link, `/lab?tab=thesis&call=<market>&side=…[&pick=1]&src=<source>&<facts>`, so a reload or the
// back button lands on the same draft. Pure, tested (callLink.test.mjs).
//   call   the EXACT listed market key (PERP_NATGAS_USDC_mythos keeps its suffix and case) or a bare coin ("ETH")
//   side   LONG / SHORT. With pick=1 the trader tapped it on the board (the drawer / table / Forecast pickers); without,
//          it is the board's lean, shown OUTLINED in the Thesis Engine and committed only by the trader's own tap
//          (borst 2026-11-21: no side until the trader picks one).
//   src    one of CALL_SOURCES. Recorded on the published call as `startedFrom` (frozen at first publish, server-checked).
//   facts  per source (FACT_KEYS), numbers only; the "Started from" line is built from them by a fixed template here,
//          never typed by a board. It is shown above the call, and goes into the trader's note only on their tap
//          ("Add to note"): our words never land in a permanent call by themselves (borst 2026-12-05).
import { coinLabel, hasSpotPair } from "./ticker.mjs";

/** Where a call can start from: id → the board's name. The server keeps `startedFrom` only when it is one of these. */
/** The market regime at the tap (GET /intel/regime): BTC 4h trend, vol rank, macro window. Short keys. */
export const REGIME_KEYS = Object.freeze(["bt", "vl", "mc"]);

export const CALL_SOURCES = Object.freeze({
  "market-drawer": "Coin panel",
  "market-table": "Every market",
  "forecast-divergence": "Forecast Divergence",
  "smart-consensus": "Smart Money consensus",
  "smart-open": "Smart Money live feed",
  "crowd-smart": "Crowd vs smart money",
  "bracket-ticket": "Bracket ticket", // the one-tap house-contract ticket (bracketTicket.mjs, borst 2026-12-11)
  "proof": "Proof",                    // a read's open paper trade on /proof's table (borst 2026-12-11, PR B)
  "x-post": "Post on X",               // imported from a post on X, link kept as `sourcePost` (xCallImport.mjs, 2026-12-18)
});

/** The facts each source may carry (short keys keep the URL readable). Anything else is dropped. */
export const FACT_KEYS = Object.freeze({
  "smart-consensus": ["n", "a", "t"],          // traders on the side, on the other side, tracked
  "smart-open": ["w"],                         // the wallet, shortened
  "crowd-smart": ["f", "fade", "s", "ss"],     // funding %/yr, the fade's side, tracked wallets, their side
  "forecast-divergence": ["c", "h", "d", "k", "tg", "dir"], // crowd YES %, history %, lookback days, touch|close, target, UP|DOWN
  // What the trader saw when they tapped (borst 2026-12-11, PR B). Shown as "Started from" only: the Thesis Engine and
  // the ticket re-read every live number on arrival, so a link reopened hours later never trades on these.
  "market-drawer": ["fy", ...REGIME_KEYS],     // funding %/yr, then the market regime at the tap
  "market-table": ["f8", "ov", ...REGIME_KEYS], // funding %/8h, open interest ÷ 24h volume, the regime
  "proof": ["g", ...REGIME_KEYS],              // the read's board group (never its name: see startedFromLine), the regime
  "bracket-ticket": [],                        // none: the ticket's numbers are on the call it posts
  "x-post": [],                                // none: the post's link rides on the call itself (`sourcePost`)
});

const MARKET_RE = /^PERP_([A-Za-z0-9]+)_USDC(_[A-Za-z0-9]+)?$/i;
const COIN_RE = /^[A-Za-z0-9]{1,15}$/;
const SIDE = (s) => (s === "LONG" || s === "SHORT" ? s : null);
const NUM_RE = /^-?\d{1,12}(?:\.\d{1,8})?$/;
const FACT_RE = {
  w: /^0x[0-9a-fA-F]{2,8}…[0-9a-fA-F]{2,8}$/, fade: /^(LONG|SHORT)$/, ss: /^(LONG|SHORT)$/, k: /^(touch|close)$/, dir: /^(UP|DOWN)$/,
  bt: /^(UP|DOWN)$/, vl: /^(LOW|NORMAL|EXTREME)$/, mc: /^(ACTIVE|CLEAR)$/, g: /^(cleared|lead|testing)$/,
};

/** A market key as the link carries it: a full listed symbol kept exactly, else an upper-case bare coin. "" when bad. */
export function linkMarket(m) {
  const s = String(m ?? "").trim();
  const m2 = MARKET_RE.exec(s);
  if (m2) return `PERP_${m2[1].toUpperCase()}_USDC${m2[2] || ""}`; // the venue suffix keeps its own case (Orderly's key)
  return COIN_RE.test(s) ? s.toUpperCase() : "";
}

/** Only the source's own facts, each a plain number or its own short pattern. */
export function cleanFacts(source, facts) {
  const keys = FACT_KEYS[source] || [];
  const out = {};
  for (const k of keys) {
    const v = facts?.[k];
    if (v == null || v === "") continue;
    const s = String(v);
    if (FACT_RE[k] ? FACT_RE[k].test(s) : NUM_RE.test(s)) out[k] = s;
  }
  return out;
}

/** The link. null for a bad market, side or source. */
export function callHref({ market, side, chosen = false, source, facts = {} }) {
  const m = linkMarket(market);
  const sd = SIDE(side);
  if (!m || !sd || !CALL_SOURCES[source]) return null;
  const p = new URLSearchParams({ tab: "thesis", call: m, side: sd });
  if (chosen) p.set("pick", "1");
  p.set("src", source);
  for (const [k, v] of Object.entries(cleanFacts(source, facts))) p.set(k, v);
  return `/lab?${p.toString()}`;
}

/**
 * The draft a link carries, or null when it isn't a call link (or a bad one). `postable` = the call grader can grade
 * that market (a plain PERP_<COIN>_USDC or a bare coin): a venue-suffixed market (Mythos) carries its key through, and
 * the Thesis Engine says why it can't be posted instead of grading the wrong market.
 */
export function parseCallLink(search) {
  const p = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));
  if (!p.has("call")) return null;
  const market = linkMarket(p.get("call"));
  const side = SIDE(p.get("side"));
  const source = p.get("src");
  if (!market || !side || !CALL_SOURCES[source]) return null;
  const facts = cleanFacts(source, Object.fromEntries(p.entries()));
  const coin = coinLabel(market);
  const postable = !market.startsWith("PERP_") || hasSpotPair(market);
  return { market, coin, side, chosen: p.get("pick") === "1", source, facts, postable, line: startedFromLine(source, coin, facts, side) };
}

const pct = (x) => `${Number(x)}%`;
const signedPct = (x) => `${Number(x) > 0 ? "+" : Number(x) < 0 ? "−" : ""}${Math.abs(Number(x))}%`;
const price = (x) => { const n = Number(x); return n >= 1000 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n}`; };

/**
 * The "Started from" line: the source's name and its numbers, by a fixed template. No verdict, no advice. null when the
 * source carries no facts (the coin panel, the table) or a fact it needs is missing.
 */
export function startedFromLine(source, coin, f = {}, side = null) {
  const c = coinLabel(coin);
  const sd = SIDE(side), other = sd === "LONG" ? "SHORT" : sd === "SHORT" ? "LONG" : null;
  switch (source) {
    case "smart-consensus":
      if (f.n == null || f.a == null || !sd) return null;
      return `Smart Money consensus on ${c}: ${f.n} tracked traders ${sd} vs ${f.a} ${other}${f.t != null ? ` (of ${f.t} tracked)` : ""}.`;
    case "smart-open":
      return f.w && sd ? `Smart Money live feed: ${f.w} opened ${sd} on ${c}.` : null;
    case "crowd-smart": {
      if (f.f == null || !f.fade) return null;
      const wallets = f.s != null && f.ss ? ` · ${f.s} tracked wallets ${f.ss}` : " · tracked wallets without a side";
      return `Crowd vs smart money on ${c}: funding ${signedPct(f.f)}/yr (the fade is ${f.fade})${wallets}.`;
    }
    case "forecast-divergence": {
      if (f.c == null || f.h == null) return null;
      const target = f.tg ? ` (${f.k === "close" ? (f.dir === "DOWN" ? "close below" : "close above") : (f.dir === "DOWN" ? "dip to" : "reach")} ${price(f.tg)})` : "";
      return `Forecast Divergence on ${c}${target}: crowd ${pct(f.c)} vs ${pct(f.h)} in ${c}’s own${f.d ? ` ${f.d}d` : ""} history.`;
    }
    case "market-table": {
      const parts = [
        f.f8 != null ? `funding ${signedPct(f.f8)}/8h` : null,
        f.ov != null ? `open interest ${Number(f.ov)}× 24h volume` : null,
        regimePart(f),
      ].filter(Boolean);
      return parts.length ? `Every market on ${c}: ${parts.join(" · ")}.` : null;
    }
    case "market-drawer": {
      const parts = [f.fy != null ? `funding ${signedPct(f.fy)}/yr` : null, regimePart(f)].filter(Boolean);
      return parts.length ? `Coin panel on ${c}: ${parts.join(" · ")}.` : null;
    }
    case "proof": {
      // Never the read's name: only a CLEARED read may be named or promoted, and a URL can't prove it cleared. The
      // group word is what the table showed; the line says it is a stage, not a result.
      const g = GROUP_WORD[f.g];
      if (!g || !sd) return null;
      const rg = regimePart(f);
      return `Proof: a read at ${g} holds a paper ${sd} on ${c}${rg ? ` · ${rg}` : ""}. A stage, not a result.`;
    }
    default:
      return null;
  }
}

const GROUP_WORD = Object.freeze({ cleared: "Cleared", lead: "Lead", testing: "Still testing" });

/** "BTC 4h DOWN · Vol NORMAL · Macro CLEAR" from the regime facts (each part only when carried), or null. */
function regimePart(f) {
  const p = [f.bt ? `BTC 4h ${f.bt}` : null, f.vl ? `Vol ${f.vl}` : null, f.mc ? `Macro ${f.mc}` : null].filter(Boolean);
  return p.length ? p.join(" · ") : null;
}

/**
 * The regime facts a board adds at the tap, from GET /intel/regime as the Lab reads it. {} when unread or stale: a stale
 * label is never carried as what the trader saw.
 * @param {any} r the regime reply (null / undefined = unread)
 * @returns {Record<string, string>}
 */
export function regimeFacts(r) {
  if (!r || r.ok === false || r.stale) return {};
  const out = {};
  if (r.trend?.state === "UP" || r.trend?.state === "DOWN") out.bt = r.trend.state;
  if (["LOW", "NORMAL", "EXTREME"].includes(r.vol?.state)) out.vl = r.vol.state;
  if (r.macro?.state === "ACTIVE" || r.macro?.state === "CLEAR") out.mc = r.macro.state;
  return out;
}

/** `startedFrom` as the server keeps it: a known source id, else nothing. */
export const cleanStartedFrom = (v) => (typeof v === "string" && Object.prototype.hasOwnProperty.call(CALL_SOURCES, v) ? v : null);

/** Whether a link's market is the coin on the form (the line and `startedFrom` drop once the trader moves off it). */
export const sameCoin = (link, formSymbol) => !!link && coinLabel(formSymbol) === link.coin;

// ── Run a read on paper, as a URL (same idea for the Agent tab): /lab?tab=agent&paper=<axis> ──
const AXIS_RE = /^[a-z0-9_]{2,48}$/;
/** The link that loads a read on paper. null for a malformed id (the caller still gates on canRunOnPaper). */
export const paperHref = (axis) => (AXIS_RE.test(String(axis || "")) ? `/lab?${new URLSearchParams({ tab: "agent", paper: axis }).toString()}` : null);
/** The read a paper link names, or null. */
export function parsePaperLink(search) {
  const p = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));
  const a = p.get("paper");
  return a && AXIS_RE.test(a) ? a : null;
}

// ── The Bracket Ticket as a URL (borst 2026-12-11, PR B): /lab?bracket=<market>&side=…[&pick=1]&src=<source>[&read=<axis>] ──
// Reload and back reopen the same ticket. The link carries only WHERE: the market, the side the trader tapped (pick=1;
// without it the ticket opens with no side, the ticket never picks one), the source and the read whose row was tapped
// (pinned in the panel; the ticket itself names a read only when it is CLEARED, bracketTicket.mjs ticketFrame). No
// number rides: the ticket re-reads mark, ATR, rules and the account, and refuses stale data.
const READ_RE = /^[a-z][a-z0-9_]{1,63}$/;

/**
 * The link that opens the ticket. null for a bad market or source.
 * @param {{ market: string, side?: string | null, chosen?: boolean, source: string, read?: string | null }} a
 * @returns {string | null}
 */
export function bracketHref({ market, side = null, chosen = false, source, read = null }) {
  const m = linkMarket(market);
  if (!m || !CALL_SOURCES[source]) return null;
  const p = new URLSearchParams({ bracket: m });
  const sd = SIDE(side);
  if (sd) p.set("side", sd);
  if (sd && chosen) p.set("pick", "1");
  p.set("src", source);
  if (typeof read === "string" && READ_RE.test(read)) p.set("read", read);
  return `/lab?${p.toString()}`;
}

/**
 * What a bracket link asks for, or null. `side` is set only when the trader tapped it (pick=1): a lean is never
 * committed. `postable` as parseCallLink (a venue market can't be graded, the ticket blocks it itself).
 */
export function parseBracketLink(search) {
  const p = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));
  if (!p.has("bracket")) return null;
  const market = linkMarket(p.get("bracket"));
  const source = p.get("src");
  if (!market || !CALL_SOURCES[source]) return null;
  const side = p.get("pick") === "1" ? SIDE(p.get("side")) : null;
  const read = READ_RE.test(p.get("read") || "") ? p.get("read") : null;
  return { market, coin: coinLabel(market), side, source, read };
}
