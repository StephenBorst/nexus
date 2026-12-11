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
export const CALL_SOURCES = Object.freeze({
  "market-drawer": "Coin panel",
  "market-table": "Every market",
  "forecast-divergence": "Forecast Divergence",
  "smart-consensus": "Smart Money consensus",
  "smart-open": "Smart Money live feed",
  "crowd-smart": "Crowd vs smart money",
  "bracket-ticket": "Bracket ticket", // the one-tap house-contract ticket (bracketTicket.mjs, borst 2026-12-11)
});

/** The facts each source may carry (short keys keep the URL readable). Anything else is dropped. */
export const FACT_KEYS = Object.freeze({
  "smart-consensus": ["n", "a", "t"],          // traders on the side, on the other side, tracked
  "smart-open": ["w"],                         // the wallet, shortened
  "crowd-smart": ["f", "fade", "s", "ss"],     // funding %/yr, the fade's side, tracked wallets, their side
  "forecast-divergence": ["c", "h", "d", "k", "tg", "dir"], // crowd YES %, history %, lookback days, touch|close, target, UP|DOWN
  "market-drawer": [],
  "market-table": [],
  "bracket-ticket": [],                        // none: the ticket's numbers are on the call it posts
});

const MARKET_RE = /^PERP_([A-Za-z0-9]+)_USDC(_[A-Za-z0-9]+)?$/i;
const COIN_RE = /^[A-Za-z0-9]{1,15}$/;
const SIDE = (s) => (s === "LONG" || s === "SHORT" ? s : null);
const NUM_RE = /^-?\d{1,12}(?:\.\d{1,8})?$/;
const FACT_RE = { w: /^0x[0-9a-fA-F]{2,8}…[0-9a-fA-F]{2,8}$/, fade: /^(LONG|SHORT)$/, ss: /^(LONG|SHORT)$/, k: /^(touch|close)$/, dir: /^(UP|DOWN)$/ };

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
    default:
      return null;
  }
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
