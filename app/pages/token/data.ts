// ── Nexus token terminal — data layer ────────────────────────────────────────
// A Definitive-style token page needs four public reads, all CLIENT-SIDE (the same
// reason NexusMarket fetches GeckoTerminal from the browser: GT/CoinGecko 403 datacenter
// IPs, so a worker proxy would be the thing that's blocked, not the browser):
//   1. DexScreener search / token → the header (price, MC/FDV, vol, liq, 24h%, buys/sells,
//      CA, socials) AND pool discovery, in ONE permissive call. This is the source of truth
//      for identity + stats.
//   2. GeckoTerminal pool OHLCV → the candles (DexScreener exposes no OHLC).
//   3. GeckoTerminal pool trades → the live tape (AMT / PRICE / ADDR / AGE).
//   4. Orderly public info → whether this symbol is a Nexus PERP, so the trade CTA can route
//      to real in-venue execution instead of only a deep-link out.
// Everything is fail-soft: a dead source renders its section empty, never blocks the page.

import { pairsForAddress, isRealMarket as isRealMarketRule, safeLogoUrl } from "@/lib/spotDiscovery.mjs";
import { sendSigned, type LabWallet } from "@/hooks/useLabAuth";
import { readLiveRows } from "@/hooks/useLivePrices";
import { FEED_FIRST_URL, FEED_URL, feedRows } from "@/lib/feedFirst.mjs";
import { PRICE_TAKER } from "@/lib/jupBuild.mjs";

const DS_BASE = "https://api.dexscreener.com/latest/dex";
const GT_BASE = "https://api.geckoterminal.com/api/v2";
const ORDERLY_INFO = "https://api-evm.orderly.org/v1/public/info";
const AGENT_API = "https://og.nexustradinglabs.com";

// ── shared: a fetch that can't hang the UI (the watchdog lesson — an unsettled promise
// never runs your .catch, so cap it with an abort) ───────────────────────────────────
async function getJson(url: string, ms = 6000): Promise<unknown | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// DexScreener chainId → GeckoTerminal network slug. Most align; these are the ones that don't.
const GT_NETWORK: Record<string, string> = {
  ethereum: "eth",
  binance: "bsc",
  bsc: "bsc",
  polygon: "polygon_pos",
  avalanche: "avax",
  arbitrum: "arbitrum",
  optimism: "optimism",
  base: "base",
  solana: "solana",
  sui: "sui",
  ton: "ton",
};
export const gtNetwork = (chainId: string): string => GT_NETWORK[chainId] || chainId;

// ── types (only the fields the terminal reads) ────────────────────────────────
export interface TokenSocial { type: string; url: string }
export interface TokenPair {
  chainId: string;
  dexId: string;
  url: string;                 // DexScreener pair page (fallback trade link)
  pairAddress: string;         // == GeckoTerminal pool address on most chains
  baseSymbol: string;
  baseName: string;
  baseAddress: string;
  quoteSymbol: string;
  priceUsd: number | null;
  priceChange24h: number | null;
  liquidityUsd: number | null;
  fdv: number | null;
  marketCap: number | null;
  volume24h: number | null;
  volume1h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  imageUrl: string | null;
  websites: string[];
  socials: TokenSocial[];
  createdAt: number | null;
}
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface Trade { ts: number; kind: "buy" | "sell"; amountUsd: number; priceUsd: number; wallet: string; tx: string }

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

// DexScreener pair — only the fields read below. Untrusted upstream: every read is guarded.
type DsPair = {
  chainId?: string | number; dexId?: string; url?: string; pairAddress?: string;
  baseToken?: { symbol?: string; name?: string; address?: string };
  quoteToken?: { symbol?: string };
  priceUsd?: unknown; fdv?: unknown; marketCap?: unknown; pairCreatedAt?: unknown;
  priceChange?: { h24?: unknown }; liquidity?: { usd?: unknown };
  volume?: { h24?: unknown; h1?: unknown }; txns?: { h24?: { buys?: unknown; sells?: unknown } };
  info?: { imageUrl?: string; websites?: { url: string }[]; socials?: { type?: string; platform?: string; url?: string; handle?: string }[] };
};

function toPair(raw: unknown): TokenPair | null {
  const p = raw as DsPair | null | undefined;
  if (!p || !p.baseToken || !p.chainId) return null;
  const info: NonNullable<DsPair["info"]> = p.info || {};
  return {
    chainId: String(p.chainId),
    dexId: String(p.dexId || ""),
    url: String(p.url || ""),
    pairAddress: String(p.pairAddress || ""),
    baseSymbol: String(p.baseToken.symbol || "").toUpperCase(),
    baseName: String(p.baseToken.name || p.baseToken.symbol || ""),
    baseAddress: String(p.baseToken.address || ""),
    quoteSymbol: String(p.quoteToken?.symbol || "USD").toUpperCase(),
    priceUsd: num(p.priceUsd),
    priceChange24h: num(p.priceChange?.h24),
    liquidityUsd: num(p.liquidity?.usd),
    fdv: num(p.fdv),
    marketCap: num(p.marketCap) ?? num(p.fdv),
    volume24h: num(p.volume?.h24),
    volume1h: num(p.volume?.h1),
    buys24h: num(p.txns?.h24?.buys),
    sells24h: num(p.txns?.h24?.sells),
    imageUrl: info.imageUrl || null,
    websites: Array.isArray(info.websites) ? info.websites.map((w: { url: string }) => w.url).filter(Boolean) : [],
    socials: Array.isArray(info.socials) ? info.socials.map((s) => ({ type: String(s.type || s.platform || "link"), url: String(s.url || s.handle || "") })).filter((s: TokenSocial) => s.url) : [],
    createdAt: num(p.pairCreatedAt),
  };
}

// The most LIQUID pair wins — that's the one a trader actually means, and the one with the
// deepest tape + chart. DexScreener returns every pair for a query; we rank by USD liquidity.
function bestPair(pairs: TokenPair[]): TokenPair | null {
  if (!pairs.length) return null;
  return [...pairs].sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0];
}

// Search by symbol, name, or contract address (Definitive's "Search CA or Token"). Returns the
// deepest pair plus the ranked alternates. A bare EVM/Solana address goes straight to the token
// endpoint for an exact hit.
//
// ⚠️ A bare TICKER is where DexScreener betrays us: it happily returns a same-symbol scam wrapper (a
// fake LP with a stolen mcap and ~$4 of real volume) — OR, for a non-DEX-native major, a bridged
// Solana/Wormhole WRAPPER that has real volume (so a floor alone can't reject it) but is NOT the asset.
// A naive highest-liquidity pick lands on those. Resolution for a bare ticker, in order:
//   0) a PERP_PREFERRED major (BTC/ETH/ZEC/POL/DOT/APT/…): the asset has no DEX-native spot we trust —
//      its only on-chain "spot" is a wrapper — so DON'T attempt spot at all; signal the terminal to
//      route to the Nexus perp page (perpBase). This is the trust boundary: we'd rather trade it on our
//      own book than ever surface a bridged look-alike.
//   1) a curated CANONICAL mint we KNOW (SOL → wrapped SOL) — resolve straight to that mint;
//   2) else the highest-liquidity EXACT-ticker pair that clears a real volume+liquidity floor — a real
//      market, not a $4 fake LP. This rescues the DEX-NATIVE alts (RAY/JUP/AAVE/CAKE/…): their genuine
//      deep pool clears the floor, the impostor is dropped (volume is harder to fake than a static LP);
//   3) else NO legit spot for this ticker → best:null so the terminal routes a perp-listed name to the
//      Nexus perp page rather than EVER showing the scam.
const CANONICAL_SPOT: Record<string, string> = {
  SOL: "So11111111111111111111111111111111111111112", // wrapped SOL (Solana)
};
// Perp-listed majors whose only on-chain "spot" is a bridged wrapper / scam look-alike (no DEX-native
// token). A bare-ticker search for these must go to the Nexus perp book, never a wrapper — this is what
// bit BTC/ETH/ZEC/POL (they landed on Solana wrappers even after the volume floor, because the wrapper
// clears it). DEX-native perps (RAY/JUP/AAVE/CAKE/LINK/UNI/WIF/BONK/PEPE/…) are deliberately NOT here —
// they resolve to their real spot pool via tier 2. Curated + extensible; a missing name just falls to
// tier 2 (still scam-filtered), a wrongly-included one just trades on the perp (safe).
const PERP_PREFERRED = new Set<string>([
  "BTC", "ETH", "ZEC", "POL", "DOT", "APT", "ADA", "XRP", "LTC", "BCH", "ATOM", "NEAR", "TON", "TRX",
  "XLM", "DOGE", "AVAX", "BNB", "ALGO", "XMR", "ETC", "FIL", "HBAR", "DASH", "XTZ", "EGLD", "FLOW", "EOS", "KAS",
]);
// A pair reads as a REAL market only above the volume + liquidity floors (a ~$4-volume wrapper never
// clears them) and when it isn't padded (liquidity ≈ market cap) or thin (almost no 24h volume vs its
// liquidity). Rules + thresholds live in spotDiscovery.mjs (tested), shared with "did you mean".
const isRealMarket = (p: TokenPair): boolean => isRealMarketRule(p);
const dedupePairs = (arr: (TokenPair | null | undefined)[]): TokenPair[] =>
  arr.filter((p): p is TokenPair => !!p).filter((p, i, a) => a.findIndex((x) => x.pairAddress === p.pairAddress) === i);

// ── $NEXUS lives in a Uniswap v4 pool DexScreener doesn't index (the v4-hook gap), so a normal
// search would dead-end on our OWN token. Resolve it from GeckoTerminal (which DOES index v4) → a
// curated pair so the terminal renders its Spot page. The actual fill is Fabric if it routes the
// pool, else the honest Uniswap deep-link (like any token) — never a bounce to GeckoTerminal.
const NEXUS_CA = "0x3D958634ab725B627919EF8F2Ed59227309fDba3";
const NEXUS_POOL = "0xdc5be7d936f69eb3219ad6bd98b0be0b0c56f172a81f70eca09fd97d6bfd2009";
async function nexusCuratedPair(): Promise<TokenPair | null> {
  const j = (await getJson(`https://api.geckoterminal.com/api/v2/networks/base/pools/${NEXUS_POOL}?include=base_token`)) as { data?: { attributes?: Record<string, unknown> }; included?: { type?: string; attributes?: { image_url?: unknown } }[] } | null;
  const a = j?.data?.attributes;
  const baseImg = (j?.included || []).find((x) => x?.type === "token")?.attributes?.image_url;
  if (!a) return null;
  const pcp = (a.price_change_percentage as Record<string, unknown>) || {};
  const vol = (a.volume_usd as Record<string, unknown>) || {};
  const tx = ((a.transactions as Record<string, unknown> | undefined)?.h24 as Record<string, unknown>) || {};
  const created = typeof a.pool_created_at === "string" ? Date.parse(a.pool_created_at) : NaN;
  return {
    chainId: "base", dexId: "uniswap-v4", url: `https://www.geckoterminal.com/base/pools/${NEXUS_POOL}`,
    pairAddress: NEXUS_POOL, baseSymbol: "NEXUS", baseName: "Nexus", baseAddress: NEXUS_CA, quoteSymbol: "WETH",
    priceUsd: num(a.base_token_price_usd), priceChange24h: num(pcp.h24), liquidityUsd: num(a.reserve_in_usd),
    fdv: num(a.fdv_usd), marketCap: num(a.market_cap_usd), volume24h: num(vol.h24), volume1h: num(vol.h1),
    buys24h: num(tx.buys), sells24h: num(tx.sells), imageUrl: safeLogoUrl(baseImg), websites: [], socials: [],
    createdAt: Number.isFinite(created) ? created : null,
  };
}

export async function searchToken(query: string): Promise<{ best: TokenPair | null; alts: TokenPair[]; perpBase?: string }> {
  const q = query.trim();
  if (!q) return { best: null, alts: [] };
  // Our own token first — GeckoTerminal-curated so a v4-pool token never dead-ends in our terminal.
  if (q.toLowerCase() === NEXUS_CA.toLowerCase() || q.replace(/^\$/, "").toUpperCase() === "NEXUS") {
    const p = await nexusCuratedPair();
    if (p) return { best: p, alts: [] };
  }
  const isAddress = /^0x[a-fA-F0-9]{40}$/.test(q) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q);

  // ── Tier 0 — a perp-preferred major (bare ticker only). Skip DexScreener entirely: the asset has no
  // trusted DEX-native spot, so hand the terminal the perp base and let it route to /perp. No wrapper
  // ever enters the running. (An address query is exact and never goes through this.)
  if (!isAddress) {
    const wantSym = q.replace(/^\$/, "").toUpperCase();
    if (PERP_PREFERRED.has(wantSym)) return { best: null, alts: [], perpBase: wantSym };
  }

  const url = isAddress ? `${DS_BASE}/tokens/${encodeURIComponent(q)}` : `${DS_BASE}/search?q=${encodeURIComponent(q)}`;
  const j = (await getJson(url)) as { pairs?: unknown[] } | null;
  const allPairs = Array.isArray(j?.pairs) ? j!.pairs!.map(toPair).filter((p): p is TokenPair => !!p) : [];
  // /tokens/<address> returns every pair the address is in, as base OR quote: keep the token's own
  // pairs so a pasted CA (or a recents / pinned-major chip) opens that token, not a pool it quotes.
  const pairs: TokenPair[] = isAddress ? pairsForAddress(allPairs, q) : allPairs;
  let best = bestPair(pairs);
  let alts = pairs
    .filter((p) => p.pairAddress !== best?.pairAddress)
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))
    .slice(0, 4);

  // An address query is exact — never second-guess it. A bare ticker runs the tier-1→3 resolution.
  if (!isAddress) {
    const wantSym = q.replace(/^\$/, "").toUpperCase();
    let resolved = false;

    // ── Tier 1 — curated canonical mint. Prefer a pair whose BASE is that mint (the real SOL/USDC
    // market), search results first then the token endpoint (wSOL is usually the QUOTE elsewhere).
    const canon = CANONICAL_SPOT[wantSym];
    if (canon) {
      if (best?.baseAddress?.toLowerCase() === canon.toLowerCase()) {
        resolved = true; // already the canonical mint
      } else {
        let canonPairs = pairs.filter((p) => p.baseAddress.toLowerCase() === canon.toLowerCase());
        if (!canonPairs.length) {
          const cj = (await getJson(`${DS_BASE}/tokens/${canon}`)) as { pairs?: unknown[] } | null;
          const cp = Array.isArray(cj?.pairs) ? cj!.pairs!.map(toPair).filter((p): p is TokenPair => !!p) : [];
          canonPairs = cp.filter((p) => p.baseAddress.toLowerCase() === canon.toLowerCase());
        }
        const canonBest = bestPair(canonPairs);
        if (canonBest) {
          const prev = best;
          best = canonBest;
          resolved = true;
          alts = dedupePairs([prev, ...alts]).filter((p) => p.pairAddress !== canonBest.pairAddress).slice(0, 4);
        }
      }
    }

    // ── Tier 2 — prefer a REAL exact-ticker market over a same-ticker impostor / fake LP. ──
    if (!resolved) {
      const bestOk = !!best && best.baseSymbol === wantSym && isRealMarket(best);
      if (!bestOk) {
        const legit = pairs
          .filter((p) => p.baseSymbol === wantSym && isRealMarket(p))
          .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
        if (legit.length) {
          const prev = best;
          best = legit[0];
          // Demote the rest, but never surface a same-ticker sub-floor impostor as a "did you mean".
          alts = dedupePairs([prev, ...alts])
            .filter((p) => p.pairAddress !== best!.pairAddress && (p.baseSymbol !== wantSym || isRealMarket(p)))
            .slice(0, 4);
        } else if (best && best.baseSymbol === wantSym) {
          // ── Tier 3 — the only exact-ticker match is a sub-floor impostor and no real spot exists.
          // Drop it so the terminal routes a perp-listed name to /perp (or shows notFound) — never the
          // scam. A non-exact best (a partial name hit) is left alone; it isn't the impostor pattern.
          best = null;
          alts = alts.filter((p) => p.baseSymbol !== wantSym || isRealMarket(p)); // don't offer scams as "did you mean" either
        }
      }
    }
  }
  return { best, alts };
}

// GeckoTerminal OHLCV → candles. timeframe: day | hour | minute (+ aggregate for 5m/15m/4h).
export async function poolCandles(network: string, pool: string, timeframe = "hour", aggregate = 1, limit = 100): Promise<Candle[]> {
  if (!pool) return [];
  const url = `${GT_BASE}/networks/${gtNetwork(network)}/pools/${pool}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}`;
  const j = (await getJson(url)) as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null;
  const list = j?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  // GT returns newest-first; the chart wants oldest→newest left→right.
  return list
    .map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }))
    .filter((c) => Number.isFinite(c.o) && Number.isFinite(c.c))
    .sort((a, b) => a.t - b.t);
}

// GeckoTerminal recent trades → the live tape.
export async function poolTrades(network: string, pool: string): Promise<Trade[]> {
  if (!pool) return [];
  const url = `${GT_BASE}/networks/${gtNetwork(network)}/pools/${pool}/trades`;
  const j = (await getJson(url)) as { data?: unknown[] } | null;
  if (!Array.isArray(j?.data)) return [];
  // GeckoTerminal trade row — only the attributes read below.
  type GtTrade = { attributes?: { kind?: string; block_timestamp?: string; volume_in_usd?: unknown; price_to_in_usd?: unknown; price_from_in_usd?: unknown; tx_from_address?: string; tx_hash?: string } };
  return (j!.data as GtTrade[])
    .map((d) => {
      const a = d?.attributes || {};
      const kind = a.kind === "sell" ? "sell" : "buy";
      const ts = a.block_timestamp ? Date.parse(a.block_timestamp) : NaN;
      return {
        ts: Number.isFinite(ts) ? ts : Date.now(),
        kind: kind as "buy" | "sell",
        amountUsd: num(a.volume_in_usd) ?? 0,
        priceUsd: num(a.price_to_in_usd) ?? num(a.price_from_in_usd) ?? 0,
        wallet: String(a.tx_from_address || ""),
        tx: String(a.tx_hash || ""),
      };
    })
    .filter((t) => t.amountUsd > 0)
    .slice(0, 40);
}

// Orderly perp base symbols (BTC, ETH, …) so the CTA can route to REAL Nexus execution when
// the token is one we list. Cached module-wide — the set changes rarely and the page mounts often.
let _perpSet: Set<string> | null = null;
let _perpAt = 0;
export async function orderlyPerpSet(): Promise<Set<string>> {
  if (_perpSet && Date.now() - _perpAt < 10 * 60 * 1000) return _perpSet;
  const j = (await getJson(ORDERLY_INFO)) as { data?: { rows?: { symbol: string }[] } } | null;
  const rows = j?.data?.rows;
  const set = new Set<string>();
  if (Array.isArray(rows)) {
    for (const r of rows) {
      const m = /^PERP_([A-Z0-9]+)_USDC$/.exec(String(r.symbol || ""));
      if (m) set.add(m[1]);
    }
  }
  if (set.size) { _perpSet = set; _perpAt = Date.now(); }
  return set;
}

// ── MOVERS (Spot discovery rail) ──────────────────────────────────────────────
// Real Orderly 24h market data — top gainers / losers / most-active by 24h notional. This is a SPOT
// discovery rail, so it must list only names that map to a real spot mint/CA: we keep ONLY the clean
// crypto perps (`PERP_<BASE>_USDC`, the SAME shape orderlyPerpSet accepts) and DROP the exotic/equity
// perps that carry an extra market segment (e.g. PERP_DELL_USDC_MYTHOS, AMD, PONS) — those are
// perp-only, have no spot token to land on, and were leaking ugly compound tickers into the rail.
// Those perps stay tradeable on the book; they just don't belong in a spot rail. Cached ~60s, fail-soft.
export interface Mover { sym: string; changePct: number; price: number; volUsd: number }
// A real spot-mappable perp: PERP_<BASE>_USDC with nothing after (no _MYTHOS/equity market suffix).
const SPOT_MAPPABLE_PERP = /^PERP_[A-Z0-9]+_USDC$/i;
let _movers: { gainers: Mover[]; losers: Mover[]; active: Mover[] } | null = null;
let _moversAt = 0;
export async function fetchMovers(): Promise<{ gainers: Mover[]; losers: Mover[]; active: Mover[] }> {
  const empty = { gainers: [], losers: [], active: [] };
  if (_movers && Date.now() - _moversAt < 60 * 1000) return _movers;
  // The shared price rows, read once a minute here: the list holds still, and no 5 s poll starts for it.
  const live = await readLiveRows().catch(() => null);
  if (!live) return _movers || empty;
  const rows = Object.values(live) as unknown as Record<string, unknown>[];
  const all: Mover[] = [];
  for (const r of rows) {
    const rawSym = String(r.symbol || "");
    if (!SPOT_MAPPABLE_PERP.test(rawSym)) continue; // drop equity/exotic perps — spot rail only
    const sym = bareSym(rawSym);
    const open = Number(r["24h_open"]);
    const close = Number(r["24h_close"] ?? r.mark_price);
    const vol = Number(r["24h_amount"] ?? 0) || 0;
    if (!sym || !(open > 0) || !Number.isFinite(close)) continue;
    const changePct = ((close - open) / open) * 100;
    if (!Number.isFinite(changePct)) continue;
    all.push({ sym, changePct, price: close, volUsd: vol });
  }
  if (!all.length) return _movers || empty;
  const byChange = [...all].sort((a, b) => b.changePct - a.changePct);
  const out = {
    gainers: byChange.filter((m) => m.changePct > 0).slice(0, 8),
    losers: byChange.filter((m) => m.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 8),
    active: [...all].filter((m) => m.volUsd > 0).sort((a, b) => b.volUsd - a.volUsd).slice(0, 8),
  };
  _movers = out; _moversAt = Date.now();
  return out;
}

// ── the Nexus edge, on any token we list ──────────────────────────────────────
// The differentiator vs a plain swap terminal: next to the chart, the SAME graded funding
// verdict the Board and the ticket show. Reads the canonical /signals row (the ONE verdict
// source) — the terminal never re-derives it, so it can't disagree with the Lab. Null when the
// token isn't a listed market (we don't compute funding/OI on arbitrary memecoins — honest).
export interface NexusSignal {
  symbol: string;
  verdict: "FADE" | "WATCH" | "NONE" | null;
  fadeDir: "LONG" | "SHORT" | "NONE" | null;
  fundingAnnualPct: number | null;
  stretched: boolean | null;
}
// ── chart overlays (graded calls + estimated liq) for a LISTED perp — the same sources the Lab
// retired Quick Trade chart plotted, so the Spot chart can carry the Nexus social + liq layer too. ────────
export interface CallMark { t: number; entry: number; dir: "LONG" | "SHORT"; pfp: string | null; name: string | null; wallet: string }
export interface LiqMap { below: { price: number; mag: number }[]; above: { price: number; mag: number }[]; currentPrice: number }
const bareSym = (s: string) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
// The public /feed rows, whole (557 KB): only for the Public calls tab and the chart's long timeframes, when they are opened.
// Cached ~60s; one request in flight at a time. null = unreadable (callers show nothing for it).
let _feed: { at: number; rows: Record<string, unknown>[] } | null = null;
let _feedReq: Promise<Record<string, unknown>[] | null> | null = null;
export async function fetchPublicFeed(): Promise<Record<string, unknown>[] | null> {
  if (_feed && Date.now() - _feed.at < 60 * 1000) return _feed.rows;
  if (_feedReq) return _feedReq;
  _feedReq = (async () => {
    const list = feedRows(await getJson(FEED_URL));
    if (!list) return _feed?.rows ?? null;
    _feed = { at: Date.now(), rows: list as Record<string, unknown>[] };
    return _feed.rows;
  })().finally(() => { _feedReq = null; });
  return _feedReq;
}

// The newest public calls (28 KB, feedFirst.mjs): about the last four days, which is what the 5m and 1H charts can show.
// A whole feed already read on this page is used instead.
let _recent: { at: number; rows: Record<string, unknown>[] } | null = null;
async function fetchRecentCalls(): Promise<Record<string, unknown>[] | null> {
  if (_feed && Date.now() - _feed.at < 60 * 1000) return _feed.rows;
  if (_recent && Date.now() - _recent.at < 60 * 1000) return _recent.rows;
  const list = feedRows(await getJson(FEED_FIRST_URL));
  if (!list) return _recent?.rows ?? null;
  _recent = { at: Date.now(), rows: list as Record<string, unknown>[] };
  return _recent.rows;
}

/** Public calls on a coin, for the chart. `whole` = look past the newest calls (a 4H or 1D chart reaches weeks back). */
export async function chartCallMarks(coin: string, { whole = false }: { whole?: boolean } = {}): Promise<CallMark[]> {
  const sym = bareSym(coin);
  const rows = (await (whole ? fetchPublicFeed() : fetchRecentCalls()).catch(() => null)) ?? [];
  return rows
    .map((t) => ({
      wallet: String(t.wallet || ""), pfp: (t.pfp as string) ?? null, name: (t.displayName as string) ?? null,
      dir: (t.direction === "SHORT" ? "SHORT" : "LONG") as "LONG" | "SHORT",
      entry: Number(t.entryPrice ?? t.entry_price ?? 0),
      t: Number(t.createdAt ?? t.created_at ?? 0),
      coin: bareSym(String(t.symbol || "")),
    }))
    .filter((c) => c.coin === sym && c.entry > 0 && c.t > 0)
    .slice(0, 16)
    .map((c) => ({ wallet: c.wallet, pfp: c.pfp, name: c.name, dir: c.dir, entry: c.entry, t: c.t }));
}

/** Estimated liquidation levels on a coin, for the chart. null = none to draw. */
export async function chartLiqMap(coin: string): Promise<LiqMap | null> {
  const d = (await getJson(`${AGENT_API}/intel/liqmap/${bareSym(coin)}`)) as { available?: boolean; below?: { price: number; mag: number }[]; above?: { price: number; mag: number }[]; currentPrice?: number } | null;
  return d?.available && Number(d.currentPrice) > 0
    ? { below: d.below || [], above: d.above || [], currentPrice: Number(d.currentPrice) }
    : null;
}

// ── verified callers positioned on THIS coin — the Spot "who's on it" strip. Reads the
// worker's /theses/symbol/:coin (open positions + active public calls, merit-weighted, graded
// record per caller — recomputable from public price). Only populates for a coin that maps to a
// listed perp people have actually called; arbitrary CAs return nothing (fail-soft). Cached per
// coin ~45s so re-renders don't refetch. This is the moat FOMO can't copy: not self-reported.
export interface SymbolCaller {
  wallet: string;
  displayName: string | null;
  pfp: string | null;
  direction: "LONG" | "SHORT";
  meritRank: { tier: string; title: string; glyph: string } | null;
  record: { calls: number; winRate: number; avgR: number } | null;
  sources: string[];
}
export interface SymbolCallers {
  coin: string;
  side: "LONG" | "SHORT" | "SPLIT";
  lean: number;
  longCount: number;
  shortCount: number;
  participants: number;
  callCount?: number; // wallets on the coin through an open public call (server, 2026-10-12)
  callers: SymbolCaller[];
}
const _callersCache = new Map<string, { at: number; data: SymbolCallers }>();
export async function fetchSymbolCallers(coin: string): Promise<SymbolCallers | null> {
  const sym = bareSym(coin);
  if (!sym) return null;
  const hit = _callersCache.get(sym);
  if (hit && Date.now() - hit.at < 45000) return hit.data;
  const j = (await getJson(`${AGENT_API}/theses/symbol/${encodeURIComponent(sym)}`)) as SymbolCallers | null;
  if (!j || !Array.isArray(j.callers)) return hit?.data ?? null;
  _callersCache.set(sym, { at: Date.now(), data: j });
  return j;
}

// ── Spot TAKES — ungraded bull/bear conviction on a token, discussable (FOMO-style, but on
// verifiable wallet identity). Firewalled server-side under takes:{chain}:{ca} — never touches
// grading / the caller leaderboard / the ledger. Each take's `id` seeds a SocialBar (🔥 + comments).
export interface Take {
  id: string; wallet: string; direction: "BULL" | "BEAR"; text: string;
  target: number | null; sym?: string; pfp?: string | null; displayName?: string | null; createdAt: number;
}
export async function fetchTakes(chain: string, ca: string): Promise<Take[]> {
  const j = (await getJson(`${AGENT_API}/takes/${encodeURIComponent(chain)}/${encodeURIComponent(ca)}`)) as { takes?: Take[] } | null;
  return Array.isArray(j?.takes) ? j!.takes! : [];
}
// Posting and deleting a take are signed with the wallet's Lab signature (sendSigned).
export async function postTake(
  chain: string, ca: string,
  body: { wallet: string; direction: "BULL" | "BEAR"; text: string; target?: number | null; sym?: string },
  labWallet: LabWallet,
): Promise<Take | null> {
  try {
    const r = await sendSigned(`${AGENT_API}/takes/${encodeURIComponent(chain)}/${encodeURIComponent(ca)}`, "POST", body.wallet, labWallet, body);
    if (!r?.ok) return null;
    const j = (await r.json()) as { take?: Take };
    return j?.take ?? null;
  } catch { return null; }
}
// ── Caller merit map — a take carries its author's EARNED graded rank (the FOMO-killer: they
// show self-reported PnL, we show "this bull take is from a 55%-hit Apex caller"). Sourced from
// the SAME /theses/leaderboard the Feed ranks on, module-cached so repeated /token views share
// one call. Only RANKED callers (5+ graded calls, net-positive R) appear; everyone else = no badge.
export interface CallerMerit { tier: string; title: string; glyph: string; hitRate: number; avgR: number; calls: number }
let _meritCache: { at: number; map: Record<string, CallerMerit> } | null = null;
export async function fetchCallerMerit(): Promise<Record<string, CallerMerit>> {
  if (_meritCache && Date.now() - _meritCache.at < 120000) return _meritCache.map;
  const map: Record<string, CallerMerit> = {};
  try {
    const j = (await getJson(`${AGENT_API}/theses/leaderboard`)) as { leaderboard?: Record<string, unknown>[] } | null;
    for (const e of (Array.isArray(j?.leaderboard) ? j!.leaderboard! : [])) {
      const w = String(e.wallet || "").toLowerCase();
      const m = e.meritRank as { tier?: string; title?: string; glyph?: string } | null;
      if (!w || !m || !m.glyph) continue;
      map[w] = { tier: String(m.tier || ""), title: String(m.title || ""), glyph: String(m.glyph), hitRate: Number(e.hitRate) || 0, avgR: Number(e.avgR) || 0, calls: Number(e.calls) || 0 };
    }
    _meritCache = { at: Date.now(), map };
  } catch { /* fail-soft — no badges rather than a broken page */ }
  return map;
}

export async function deleteTake(chain: string, ca: string, id: string, wallet: string, labWallet: LabWallet): Promise<boolean> {
  try {
    const r = await sendSigned(`${AGENT_API}/takes/${encodeURIComponent(chain)}/${encodeURIComponent(ca)}/${encodeURIComponent(id)}`, "DELETE", wallet, labWallet, { wallet });
    return !!r?.ok;
  } catch { return false; }
}

export async function nexusSignal(symbol: string): Promise<NexusSignal | null> {
  const j = (await getJson(`${AGENT_API}/signals`)) as { signals?: unknown[] } | null;
  const rows = Array.isArray(j?.signals) ? j!.signals! : [];
  type SignalRow = { symbol?: string; verdict?: string; fade_dir?: string; funding_annual_pct?: unknown; stretched?: unknown };
  const r = (rows as SignalRow[]).find((x) => String(x?.symbol || "").toUpperCase() === symbol.toUpperCase());
  if (!r) return null;
  return {
    symbol: symbol.toUpperCase(),
    verdict: r.verdict === "FADE" || r.verdict === "WATCH" || r.verdict === "NONE" ? r.verdict : null,
    fadeDir: r.fade_dir === "LONG" || r.fade_dir === "SHORT" || r.fade_dir === "NONE" ? r.fade_dir : null,
    fundingAnnualPct: num(r.funding_annual_pct),
    stretched: typeof r.stretched === "boolean" ? r.stretched : null,
  };
}

// ── in-app swap QUOTE (preview only — no signing this pass) ───────────────────
// Grok/borst rails: a router + a preview, never a Nexus book. Jupiter is the one router I can
// quote KEYLESS and CORS-open from the browser with no wallet — so Solana tokens get a real
// route check + price impact here. EVM routers (WooFi/0x) need a key or the full widget, so
// EVM stays on the honest named deep-link rather than a faked quote. Fail-soft: any error →
// null → the panel falls back to the deep-link, so a changed Jupiter endpoint never breaks the
// page, it just hides the badge. This does NOT execute anything; signing is a separate pass.
// Jupiter quote via OUR worker (og.nexustradinglabs.com/swap/jup/build, Swap API V2) so the api.jup.ag
// x-api-key stays server-side. /build needs a taker: a price read uses PRICE_TAKER (an empty key).
const JUP_BUILD = `${AGENT_API}/swap/jup/build`;
const USDC_SOL = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; // USDC mint, Solana
// USDC by DexScreener chainId → numeric chainId, for the EVM (Fabric) quote probe. Only chains
// where we know the canonical USDC; anything else simply doesn't get an EVM quote (deep-link).
// `usdc` = the chain's INPUT stablecoin for a buy. On Robinhood Chain (4663) that's USDG, not USDC
// (its native dollar; 6 decimals like USDC, so the probe's *1e6 holds). Fabric routes 4663 (Uni v4).
const EVM_USDC: Record<string, { chainId: number; usdc: string }> = {
  base:      { chainId: 8453,  usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
  ethereum:  { chainId: 1,     usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
  arbitrum:  { chainId: 42161, usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831" },
  optimism:  { chainId: 10,    usdc: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85" },
  polygon:   { chainId: 137,   usdc: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" },
  robinhood: { chainId: 4663,  usdc: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" }, // USDG
};
export interface SwapQuote { router: string; priceImpactPct: number | null; probeUsd: number }

// Preview-only quote (NO signing). Solana → keyless Jupiter, client-side. EVM → Fabric, but ONLY
// through our worker (the App ID is a server secret) — /swap/quote injects the X-App-Id header.
// Fail-soft everywhere: any miss returns null and the panel keeps the honest deep-link.
export async function swapQuote(pair: TokenPair, probeUsd = 100): Promise<SwapQuote | null> {
  if (!pair.baseAddress) return null;
  const amount = Math.round(probeUsd * 1e6); // USDC has 6 decimals on both Solana and EVM
  if (pair.chainId === "solana") {
    const url = `${JUP_BUILD}?inputMint=${USDC_SOL}&outputMint=${encodeURIComponent(pair.baseAddress)}&amount=${amount}&slippageBps=100&taker=${PRICE_TAKER}&nofee=1`;
    const j = (await getJson(url)) as { outAmount?: string; priceImpactPct?: string } | null;
    if (!j || !j.outAmount) return null;
    const impact = Number(j.priceImpactPct); // Jupiter returns a fraction (0.012 = 1.2%)
    return { router: "Jupiter", priceImpactPct: Number.isFinite(impact) ? impact * 100 : null, probeUsd };
  }
  const evm = EVM_USDC[pair.chainId];
  if (!evm) return null;
  const url = `${AGENT_API}/swap/quote?chain=${evm.chainId}&tokenIn=${evm.usdc}&tokenOut=${encodeURIComponent(pair.baseAddress)}&amount=${amount}`;
  const j = (await getJson(url)) as { ok?: boolean; router?: string; priceImpact?: unknown } | null;
  if (!j || !j.ok) return null; // no route / secret unset / unknown shape → deep-link fallback
  // null ⇒ the router didn't state an impact (spanDEX doesn't); Number(null) would print 0%.
  const impact = j.priceImpact == null ? NaN : Number(j.priceImpact);
  return { router: j.router || "spanDEX", priceImpactPct: Number.isFinite(impact) ? impact : null, probeUsd };
}

// ── formatters (compact, terminal register) ──────────────────────────────────
export function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}
// Tape AMOUNT column: ONE unit for the whole scroll — whole dollars with commas — so a
// $1 stable print and a $2,449 print read as the same kind of number (not "$1.00" mixed
// with "$2.4K"/"$1.20M", which made the column jump units row-to-row). Sub-$1 prints
// collapse to "<$1" so the column stays integer-aligned.
export function fmtTapeUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) < 1) return "<$1";
  return `$${Math.round(n).toLocaleString("en-US")}`;
}
export function fmtPrice(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(4)}`;
  // sub-cent memecoin price — ~4 significant figures, no scientific notation
  return `$${n.toPrecision(4).replace(/e[-+]?\d+$/i, "")}`;
}
export function fmtAge(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}
export const shortAddr = (a: string): string => (a && a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a || "—");

// ── a token's logo from GeckoTerminal when DexScreener has none (header + Recent chips). Read-only,
// cached per token for the session, fail-soft → null (the page shows a monogram). Only image hosts
// safeLogoUrl allows ever reach an <img>.
const _logoCache = new Map<string, string | null>();
export async function tokenLogo(chainId: string, address: string): Promise<string | null> {
  if (!chainId || !address) return null;
  const key = `${chainId}:${address}`;
  if (_logoCache.has(key)) return _logoCache.get(key) ?? null;
  const j = (await getJson(`${GT_BASE}/networks/${encodeURIComponent(gtNetwork(chainId))}/tokens/${encodeURIComponent(address)}`)) as { data?: { attributes?: { image_url?: unknown } } } | null;
  const url = safeLogoUrl(j?.data?.attributes?.image_url);
  _logoCache.set(key, url);
  return url;
}

// ── the Orderly mark for a listed perp, read when the user taps "Post a call" (the draft's entry). ──
export async function perpMark(coin: string): Promise<number | null> {
  const sym = bareSym(coin);
  if (!/^[A-Z0-9]{1,16}$/.test(sym)) return null;
  const j = (await getJson(`https://api-evm.orderly.org/v1/public/futures/PERP_${sym}_USDC`, 4000)) as { data?: { mark_price?: unknown } } | null;
  return num(j?.data?.mark_price);
}

// ── the wallet's coins with an OPEN public call (for the dots on the Recent chips). Public route,
// no key; null on a failed read (no dots rather than wrong dots). ──
export async function openCallCoins(wallet: string): Promise<Set<string> | null> {
  if (!wallet) return null;
  const j = (await getJson(`${AGENT_API}/theses/status/${encodeURIComponent(wallet)}`)) as { calls?: { symbol?: string }[] } | null;
  if (!j || !Array.isArray(j.calls)) return null;
  return new Set(j.calls.map((c) => bareSym(String(c?.symbol || ""))).filter(Boolean));
}
