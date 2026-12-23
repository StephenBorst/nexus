// ── Spot discovery — pure rules for the /token landing + search (2026-10-12) ─────────────────────
// Read-only helpers: nothing here signs, quotes or moves funds. Kept out of the page so the rules
// that decide WHICH token a tap opens are tested (a recents chip or a pinned major that resolved to
// a look-alike would put a user on the wrong token).

import { callLifecycle } from "./callLifecycle.mjs";

// ── recently viewed ────────────────────────────────────────────────────────────────────────────
// The last 5 tokens this browser opened, keyed by chain + contract address (tickers collide: a
// "RAY" chip must reopen THAT RAY). Works without a wallet. A perp-only major (BTC/ETH…, no
// trusted spot token) has no CA, so it's kept as kind "perp" by its ticker. Separate from the
// wallet's bought-tokens list (holdings.ts recents), which drives balance reads.
export const VIEWED_KEY = "nx_spot_viewed_v1";
export const VIEWED_MAX = 5;

const EVM_CA = /^0x[0-9a-fA-F]{40}$/;
const SOL_CA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SYM = /^[A-Za-z0-9.$_-]{1,16}$/;
const CHAIN = /^[a-z0-9-]{2,24}$/;

/** EVM addresses compare case-insensitively; Solana mints (base58) exactly. */
export function sameAddress(a, b) {
  if (!a || !b) return false;
  const A = String(a), B = String(b);
  return EVM_CA.test(A) && EVM_CA.test(B) ? A.toLowerCase() === B.toLowerCase() : A === B;
}

const viewedKey = (v) => (v.kind === "perp" ? `perp:${v.sym.toUpperCase()}` : `${v.chain}:${EVM_CA.test(v.ca) ? v.ca.toLowerCase() : v.ca}`);

/** A stored row is shown only if every field has the shape we wrote (localStorage is user-editable). */
export function validViewed(v) {
  if (!v || typeof v !== "object" || !SYM.test(String(v.sym || ""))) return false;
  if (v.kind === "perp") return true;
  return v.kind === "spot" && CHAIN.test(String(v.chain || "")) && (EVM_CA.test(String(v.ca || "")) || SOL_CA.test(String(v.ca || "")));
}

// A stored logo URL survives only if it's still on an allowed image host (see safeLogoUrl).
function cleanViewed(v) {
  const { img, ...rest } = v;
  const safe = safeLogoUrl(img);
  return safe ? { ...rest, img: safe } : rest;
}

/** Newest first, one row per token, at most VIEWED_MAX. Returns a new list. */
export function addViewed(list, entry, now = Date.now()) {
  const row = cleanViewed({ ...entry, at: now });
  if (!validViewed(row)) return Array.isArray(list) ? list.filter(validViewed).slice(0, VIEWED_MAX) : [];
  const k = viewedKey(row);
  const prev = (Array.isArray(list) ? list : []).find((v) => validViewed(v) && viewedKey(v) === k);
  if (!row.img && prev?.img) { const kept = safeLogoUrl(prev.img); if (kept) row.img = kept; } // a re-view without a logo keeps the one we had
  const rest = (Array.isArray(list) ? list : []).filter((v) => validViewed(v) && viewedKey(v) !== k).map(cleanViewed);
  return [row, ...rest].slice(0, VIEWED_MAX);
}

export function readViewed(storage) {
  try {
    const raw = storage?.getItem(VIEWED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(validViewed).map(cleanViewed).slice(0, VIEWED_MAX) : [];
  } catch { return []; }
}

/**
 * Did another tab change the recently-viewed list? (borst 2026-11-22: a coin opened from the Lab in one tab never showed
 * on a Spot page already open in another until a reload.) A `storage` event for our key, or a cleared storage (key null).
 */
export function viewedChanged(e) {
  return !!e && (e.key === VIEWED_KEY || e.key === null);
}

export function writeViewed(storage, list) {
  try { storage?.setItem(VIEWED_KEY, JSON.stringify(list)); } catch { /* blocked storage: nothing remembered */ }
}

/** Where a chip goes: a spot token by its address (exact), a perp-only major by its ticker. */
export function viewedHref(v) {
  return `/token/${encodeURIComponent(v.kind === "perp" ? v.sym : v.ca)}`;
}

// ── address search: the token itself, not a pair it's quoted in ──────────────────────────────────
// DexScreener's /tokens/<address> returns every pair the address is IN — as base OR quote. Ranking
// all of them by liquidity can open, say, a BONK/SOL pool for a SOL search. Keep only pairs whose
// BASE is the address when any exist.
export function pairsForAddress(pairs, address) {
  const own = (pairs || []).filter((p) => sameAddress(p?.baseAddress, address));
  return own.length ? own : (pairs || []);
}

// ── is this pool a real market? ─────────────────────────────────────────────────────────────────
// A ticker search ranks pools by liquidity, so a padded pool wins it: a fake LP that holds nearly
// the whole supply reports liquidity close to its own market cap, and almost nothing trades in it.
// A pool reads as a REAL market only when it clears the volume + liquidity floors AND is neither:
//   padded: liquidity >= 80% of market cap (a real token's float is mostly outside its pool),
//   thin:   24h volume under 0.1% of the pool's liquidity (nobody trades it).
// Unknown market cap or volume never marks a pool padded or thin on its own; the floors still apply.
export const MIN_SPOT_VOL_USD = 1000;
export const MIN_SPOT_LIQ_USD = 5000;
export const PADDED_LIQ_TO_MCAP = 0.8;
export const MIN_DAILY_TURNOVER = 0.001;
const n = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);

export function poolFlags(p) {
  const liq = n(p?.liquidityUsd), mcap = n(p?.marketCap), vol = n(p?.volume24h);
  return {
    padded: liq != null && mcap != null && mcap > 0 && liq >= PADDED_LIQ_TO_MCAP * mcap,
    thin: liq != null && liq > 0 && vol != null && vol < MIN_DAILY_TURNOVER * liq,
  };
}

export function isRealMarket(p) {
  if (!p || (n(p.volume24h) ?? 0) < MIN_SPOT_VOL_USD || (n(p.liquidityUsd) ?? 0) < MIN_SPOT_LIQ_USD) return false;
  const f = poolFlags(p);
  return !f.padded && !f.thin;
}

/** One caution line for a pool the page still shows (an address search is never second-guessed). */
export function poolCaution(p) {
  const f = poolFlags(p);
  if (f.padded) return "Pool liquidity is close to the token's whole market cap. That is the shape of a padded pool: the price may not hold for a real trade.";
  if (f.thin) return "Almost nothing traded in this pool in the last 24h. Quotes may not fill near the price shown.";
  return null;
}

// ── "did you mean" ───────────────────────────────────────────────────────────────────────────────
// After a TICKER search, the best different token the search also found: another contract (not
// just another pool of the same token), with a real market (the same isRealMarket the resolver
// uses), the deepest first. An address search is exact, so it never gets one.
export function didYouMean(best, alts, { addressQuery = false } = {}) {
  if (addressQuery || !best || !Array.isArray(alts)) return null;
  const seen = new Set();
  const cands = alts
    .filter((p) => p && p.baseAddress && !sameAddress(p.baseAddress, best.baseAddress))
    .filter(isRealMarket)
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
    .filter((p) => { const k = `${p.chainId}:${String(p.baseAddress).toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return cands[0] || null;
}

// ── pinned majors (Spot home) ────────────────────────────────────────────────────────────────────
// Solana majors open by their mint so a guest can't land on a same-ticker copy. BTC/ETH have no
// trusted spot token (the resolver sends them to the perp book) and HYPE resolves by ticker.
// NEXUS opens by its Base contract. Mints are the tokens' canonical addresses.
export const SPOT_MAJORS = [
  { sym: "BTC" },
  { sym: "ETH" },
  { sym: "SOL", ca: "So11111111111111111111111111111111111111112", chain: "solana" },
  { sym: "HYPE" },
  { sym: "JUP", ca: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", chain: "solana" },
  { sym: "RAY", ca: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", chain: "solana" },
  { sym: "BONK", ca: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", chain: "solana" },
  { sym: "WIF", ca: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", chain: "solana" },
  { sym: "NEXUS", ca: "0x3D958634ab725B627919EF8F2Ed59227309fDba3", chain: "base" },
];
export const majorHref = (m) => `/token/${encodeURIComponent(m.ca || m.sym)}`;
/**
 * "chain · 0x3D95…Dba3": the chain and short contract address a chip prints beside its logo. A copycat token can
 * carry the same logo, so a logo never stands alone (the token header says the same). null for a perp-only chip
 * (opens by ticker, no address) or anything without a valid chain + address.
 */
export function chipIdLine(row) {
  if (!row || typeof row !== "object") return null;
  const chain = String(row.chain || "").toLowerCase();
  const ca = String(row.ca || "");
  if (!CHAIN.test(chain) || !(EVM_CA.test(ca) || SOL_CA.test(ca))) return null;
  if (row.kind === "perp") return null;
  return `${chain} · ${ca.slice(0, 4)}…${ca.slice(-4)}`;
}
/** A pinned major's logo, if this browser has opened that exact token (by address) before. */
export function majorLogo(m, viewed) {
  if (!m?.ca) return null;
  const hit = (Array.isArray(viewed) ? viewed : []).find((v) => v?.kind === "spot" && sameAddress(v.ca, m.ca));
  return hit ? safeLogoUrl(hit.img) : null;
}

// ── nothing to buy with on Solana ────────────────────────────────────────────────────────────────
// True only when BOTH balances were read and neither can pay for a buy: SOL below a small buy plus
// fees, and USDC under $1 (or no SOL to pay the fee a USDC buy needs). Unknown balances → false
// (never nag on a failed read).
export const SOL_BRIDGE_MIN_SOL = 0.02;
export const SOL_BRIDGE_MIN_USDC = 1;
export const SOL_FEE_RESERVE = 0.003;
export function needsSolanaFunds({ sol, usdc }) {
  if (typeof sol !== "number" || typeof usdc !== "number" || !Number.isFinite(sol) || !Number.isFinite(usdc)) return false;
  const canPaySol = sol >= SOL_BRIDGE_MIN_SOL;
  const canPayUsdc = usdc >= SOL_BRIDGE_MIN_USDC && sol >= SOL_FEE_RESERVE;
  return !canPaySol && !canPayUsdc;
}

// ── callers count (search hero) ──────────────────────────────────────────────────────────────────
// A plain count of OPEN PUBLIC CALLS on the coin: no long/short split, no lean (borst, 2026-10-12:
// not until the verified board has a net-positive caller). Prefers the server's `callCount`; an
// older response falls back to counting the listed callers whose stance came from a call.
export function openCallCount(data) {
  if (!data) return 0;
  if (Number.isInteger(data.callCount) && data.callCount >= 0) return data.callCount;
  return (data.callers || []).filter((c) => Array.isArray(c?.sources) && c.sources.includes("thesis")).length;
}
export function callCountLine(n, coin) {
  if (!n || n < 1) return null;
  return `${n} public call${n === 1 ? "" : "s"} open on ${coin}`;
}

// ── token logos ──────────────────────────────────────────────────────────────────────────────────
// A logo is shown only from the image hosts the token data comes from (DexScreener, GeckoTerminal,
// CoinGecko), over https. localStorage is user-editable, so a stored logo URL is checked again on
// read. A copycat token can carry the same logo, so the page always shows chain + address beside it.
const LOGO_HOSTS = ["dexscreener.com", "geckoterminal.com", "coingecko.com"];
export function safeLogoUrl(u) {
  if (typeof u !== "string" || u.length > 400) return null;
  let url;
  try { url = new URL(u); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const h = url.hostname.toLowerCase();
  return LOGO_HOSTS.some((d) => h === d || h.endsWith("." + d)) ? url.href : null;
}

// ── the one-line read brief (token page, listed markets) ─────────────────────────────────────────
// Inputs, not a verdict: who pays funding, how many public calls are open, and that the funding rule
// isn't graded (borst, 2026-10-12: "a mechanical rule, not graded."). Positive funding = longs pay.
export function fundingPayLine(annualPct) {
  if (typeof annualPct !== "number" || !Number.isFinite(annualPct)) return null;
  const v = `${annualPct >= 0 ? "+" : "−"}${Math.abs(annualPct).toFixed(1)}%/yr`;
  if (Math.abs(annualPct) < 0.05) return `Funding ${v}, flat`;
  return `Funding ${v}, ${annualPct > 0 ? "longs" : "shorts"} pay`;
}
export function readBrief({ fundingAnnualPct, callCount }) {
  const f = fundingPayLine(fundingAnnualPct);
  if (!f) return null;
  // An unread count (callers not loaded or the read failed) leaves the segment out, never "no calls".
  if (!Number.isInteger(callCount) || callCount < 0) return `${f} · a mechanical rule, not measured.`;
  const calls = callCount ? `${callCount} public call${callCount === 1 ? "" : "s"} open` : "no public calls open";
  return `${f} · ${calls} · a mechanical rule, not measured.`;
}

// ── a caller's record on the callers card ────────────────────────────────────────────────────────
// Win rate never appears without its R and sample: every graded caller is net-negative today, and
// "60%" alone would hide the "−0.3R" beside it. No record = "ungraded".
export function callerRecordLine(record) {
  const calls = Number(record?.calls), win = Number(record?.winRate), r = Number(record?.avgR);
  if (!record || !Number.isFinite(calls) || calls < 1 || !Number.isFinite(win) || !Number.isFinite(r)) return "no record";
  return `${calls} settled · ${Math.round(win)}% · ${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}R`;
}

// ── "Post a call on X" → the Lab's call draft ────────────────────────────────────────────────────
// Same draft contract every Lab board uses (localStorage nexus_thesis_draft). The entry is the Orderly
// mark read at the tap, because the grader fills a call at the post only when its entry is within 0.3%
// of the market (entryAtMark.mjs). No side and no levels: the trader picks those. No mark → no entry.
export function callDraft({ coin, mark }) {
  const sym = String(coin || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
  if (!/^[A-Z0-9]{1,16}$/.test(sym)) return null;
  const px = typeof mark === "number" && Number.isFinite(mark) && mark > 0 ? mark : null;
  const dp = px == null ? 0 : px >= 1000 ? 1 : px >= 1 ? 3 : 6;
  const draft = {
    symbol: sym,
    notes: px != null
      ? `Entry = the Orderly mark when this draft opened. An entry within 0.3% of the market fills at the post; anything else waits for price to reach it. Pick your side, stop and target.`
      : `Set the entry at the market (within 0.3%) to fill at the post. Pick your side, stop and target.`,
  };
  if (px != null) draft.entryPrice = String(Number(px.toFixed(dp)));
  return draft;
}

// ── dots on the Recent chips ─────────────────────────────────────────────────────────────────────
// A chip gets a dot when the connected wallet has an OPEN public call on that coin, or bought that
// exact token in this browser. A call matches by ticker, and only for a coin Nexus lists (the same
// gate as the callers card), so a same-ticker copy token doesn't borrow the call. A buy matches by
// chain + contract address.
export function chipMarks(viewed, { openCoins, buys, listed } = {}) {
  const out = {};
  const coins = openCoins instanceof Set ? openCoins : new Set();
  const listedSet = listed instanceof Set ? listed : new Set();
  const buyKeys = new Set((Array.isArray(buys) ? buys : []).filter((b) => b && b.ca).map((b) => `${String(b.chain || "").toLowerCase()}:${EVM_CA.test(b.ca) ? b.ca.toLowerCase() : b.ca}`));
  for (const v of Array.isArray(viewed) ? viewed : []) {
    if (!validViewed(v)) continue;
    const sym = v.sym.toUpperCase();
    const call = coins.has(sym) && (v.kind === "perp" || listedSet.has(sym));
    const buy = v.kind === "spot" && buyKeys.has(`${v.chain}:${EVM_CA.test(v.ca) ? v.ca.toLowerCase() : v.ca}`);
    if (call || buy) out[viewedKey(v)] = { call, buy };
  }
  return out;
}
export const chipKey = (v) => viewedKey(v);

// ── Solana buys for the chip dots ────────────────────────────────────────────────────────────────
// The EVM buy path remembers each confirmed buy in holdings.ts recents (EVM-only by design: they feed
// the balanceOf probe). A confirmed Solana buy recorded only its cost lot, so its chip never got a dot.
// This is the Solana side: per Solana wallet, the mints it bought here, written ONLY after an on-chain
// confirmation. Base58 is case-sensitive: wallet and mint are kept exactly as given (never lowercased).
export const SOL_BUYS_MAX = 12;
export const solBuysKey = (addr) => `nexus_spot_sol_buys_${addr}`;
const validSolBuy = (r) => !!r && typeof r === "object" && SOL_CA.test(String(r.ca || "")) && SYM.test(String(r.sym || ""));
/** The new buy first, one row per mint, capped. A malformed row (or wallet) changes nothing. */
export function addSolBuy(list, row) {
  const prev = (Array.isArray(list) ? list : []).filter(validSolBuy);
  if (!validSolBuy(row)) return prev.slice(0, SOL_BUYS_MAX);
  const next = { chain: "solana", ca: row.ca, sym: row.sym };
  return [next, ...prev.filter((r) => r.ca !== row.ca).map((r) => ({ chain: "solana", ca: r.ca, sym: r.sym }))].slice(0, SOL_BUYS_MAX);
}
/** The wallet's recorded Solana buys, shaped for `chipMarks` (`{ chain, ca }` rows). Unreadable = []. */
export function readSolBuys(storage, addr) {
  if (!SOL_CA.test(String(addr || ""))) return [];
  try {
    const raw = storage?.getItem(solBuysKey(addr));
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(validSolBuy).map((r) => ({ chain: "solana", ca: r.ca, sym: r.sym })).slice(0, SOL_BUYS_MAX) : [];
  } catch { return []; }
}
/** Record one confirmed Solana buy. Fail-soft: blocked storage or a bad wallet writes nothing. */
export function recordSolBuy(storage, addr, row) {
  if (!SOL_CA.test(String(addr || ""))) return;
  try { storage?.setItem(solBuysKey(addr), JSON.stringify(addSolBuy(readSolBuys(storage, addr), row))); } catch { /* storage blocked */ }
}

// ── public calls strip (Spot home, above Movers) ─────────────────────────────────────────────────
// One chip per coin, from the public /feed rows. No sides and no lean (borst, 2026-10-12: not until
// the verified board has a net-positive caller): a chip is a count. "Open" means what the cards mean
// by it (callLifecycle.mjs): a call whose entry hasn't traded is WORKING and is counted as awaiting
// fill, never as a position. Only coins Nexus lists (the callers-card gate), so a tap always opens a
// token page with a market behind it; an unreadable listed set shows nothing. PERP_BTC_USDC and BTC
// are one coin. No unresolved calls → the calls graded in the last 7 days, as wins and losses.
// Neither → mode "empty" (the row says so in one line). An unreadable feed or market list → mode null,
// and the row isn't drawn: "no calls" is never shown for a read that failed.
export const CALL_STRIP_MAX = 8;
export const GRADED_WINDOW_MS = 7 * 86400000;

const stripCoin = (s) => String(s || "").trim().toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** A /feed row that is a public call this strip may count (not a resolution row, a copy or holders-only). */
export function isStripCall(r) {
  return !!r && typeof r === "object" && !r.resolution && r.isPublic !== false && !r.holdersOnly && !r.duplicateOf
    && !!stripCoin(r.symbol) && Number(r.entryPrice) > 0;
}

/**
 * @param {object[] | null | undefined} rows   /feed rows (null = unreadable)
 * @param {Set<string> | null | undefined} listed  bare tickers Nexus lists (orderlyPerpSet)
 * @returns {{ mode: "open"|"graded"|"empty"|null, chips: { coin:string, calls:number, awaiting:number, wins:number, losses:number }[] }}
 */
export function callStrip(rows, listed, { now = Date.now(), max = CALL_STRIP_MAX } = {}) {
  const none = { mode: null, chips: [] };
  if (!(listed instanceof Set) || listed.size === 0 || !Array.isArray(rows)) return none;
  const seen = new Set();
  const open = new Map(), graded = new Map();
  const bump = (m, coin) => { if (!m.has(coin)) m.set(coin, { coin, calls: 0, awaiting: 0, wins: 0, losses: 0 }); return m.get(coin); };
  for (const r of rows) {
    if (!isStripCall(r)) continue;
    const coin = stripCoin(r.symbol);
    if (!listed.has(coin)) continue;
    const key = `${String(r.wallet || r.walletAddress || "").toLowerCase()}:${r.id ?? `${coin}:${r.createdAt}`}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const stage = callLifecycle(r);
    if (stage === "WORKING" || stage === "OPEN" || stage === "UNCHECKED") {
      const c = bump(open, coin);
      c.calls++;
      if (stage === "WORKING") c.awaiting++;
    } else if (r.gradedOutcome === "WIN" || r.gradedOutcome === "LOSS") {
      const at = Number(r.gradedAt);
      if (Number.isFinite(at) && at <= now && now - at <= GRADED_WINDOW_MS) {
        const c = bump(graded, coin);
        if (r.gradedOutcome === "WIN") c.wins++; else c.losses++;
      }
    }
  }
  const rank = (m, n) => [...m.values()].sort((a, b) => n(b) - n(a) || a.coin.localeCompare(b.coin)).slice(0, max);
  if (open.size) return { mode: "open", chips: rank(open, (c) => c.calls) };
  if (graded.size) return { mode: "graded", chips: rank(graded, (c) => c.wins + c.losses) };
  return { mode: "empty", chips: [] };
}

/** The one line the row shows when the feed answered and nothing is in flight or graded this week. */
export const EMPTY_STRIP_LINE = "No public calls in flight or settled this week.";

/** "3 calls · 2 awaiting fill" for an open chip. */
export function openChipLine(chip) {
  const n = Number(chip?.calls) || 0;
  if (n < 1) return null;
  const a = Number(chip?.awaiting) || 0;
  return `${n} call${n === 1 ? "" : "s"}${a > 0 ? ` · ${a === n && n > 1 ? "all" : a} awaiting fill` : ""}`;
}

// ── the folded Lab row on a phone's token page ───────────────────────────────────────────────────
// The read and the callers card fold behind one row that still says something: who pays funding and
// how many public calls are open (inputs, never a verdict). Same pieces as readBrief.
export function labRowLine({ isPerp, fundingAnnualPct, callCount, coin }) {
  if (!isPerp) return `Not a Nexus market · ask Nexus about ${coin || "this token"}`;
  const f = fundingPayLine(fundingAnnualPct);
  if (!f) return "Reading the funding tape…";
  if (!Number.isInteger(callCount) || callCount < 0) return f;
  return `${f} · ${callCount ? `${callCount} public call${callCount === 1 ? "" : "s"} open` : "no public calls open"}`;
}

// Open or folded, remembered per browser. Folded unless this browser opened it.
export const LAB_ROW_KEY = "nx_spot_lab_open_v1";
export function readLabOpen(storage) {
  try { return storage?.getItem(LAB_ROW_KEY) === "1"; } catch { return false; }
}
export function writeLabOpen(storage, open) {
  try { storage?.setItem(LAB_ROW_KEY, open ? "1" : "0"); } catch { /* private mode */ }
}
