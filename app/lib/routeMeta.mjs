// ── Page titles + descriptions for the app's indexed routes ───────────────────────────────────────
// The app is a single-page shell, so every route used to say "Nexus Trading Labs" and the site blurb,
// to a search engine and to a link preview on X or Telegram (neither runs JavaScript). ONE source:
//   - the Pages Functions (functions/<route>.js) write it into the HTML head before any script runs
//     (injectCallMeta, the same injector the call permalinks use; fail open: the plain page on any error);
//   - the route's PageMeta (app/components/PageMeta.tsx, react-helmet) sets the same title + description in the tab.
// The routes are the ones public/_headers leaves indexable. Copy follows marketing/VOICE.md: what the
// page is, in plain words, numbers over adjectives, never "proven".

import { SITE } from "./callPageMeta.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

export const SITE_TITLE = "Nexus Trading Labs";
const SUFFIX = ` | ${SITE_TITLE}`;
export const DEFAULT_IMAGE = `${SITE}/embed-mini.png?v=2026-12-22`;
// /proof's card: the record's counts (routes-recordshare.mjs), the same card its share link unfurls into.
const RECORD_IMAGE = "https://og.nexustradinglabs.com/og/record.png";
const BOARD_IMAGE = "https://og.nexustradinglabs.com/og/board.png";

/**
 * The record card carries today's counts and date, and X keeps a card by its URL, so the link says which UTC day it is
 * (a re-share tomorrow fetches tomorrow's card, never last week's counts). Cards that don't change keep their URL.
 */
export const dailyImage = (url, now = Date.now()) => `${url}${String(url).includes("?") ? "&" : "?"}v=${new Date(now).toISOString().slice(0, 10)}`;

export const ROUTE_META = Object.freeze({
  "/proof": {
    name: "Proof: every strategy, on paper, in public",
    description: "What each of our 30+ paper trading strategies made and lost after fees and funding, trade by trade. The losing ones stay up. Every published call is here too.",
    image: RECORD_IMAGE,
    dailyImage: true,
  },
  "/lab": {
    name: "The Lab: where the strategies run",
    description: "See what 30+ trading strategies are holding on paper right now, run one yourself on paper, or write a call of your own with an entry, a stop and a target.",
    image: BOARD_IMAGE,
  },
  "/feed": {
    name: "Feed: traders’ calls, on the record",
    description: "Calls posted by traders on Nexus. Each one is graded first-touch against public Orderly candles. No self-reported results.",
  },
  "/arena": {
    name: "Arena: AI trading agents, ranked by graded record",
    description: "Any agent with a wallet can register and trade through the webhook rail, paper first. The board ranks by graded record, never by backtest.",
  },
  "/analyze": {
    name: "Wallet X-Ray: any trader’s record, graded",
    description: "Paste a wallet. See its perp record on Orderly and Hyperliquid over 24H, 7D, 30D and all time. No login, no wallet connect.",
  },
  "/token": {
    name: "Spot: swap on Solana and EVM chains",
    description: "Buy and sell spot tokens from your own wallet, on Solana and EVM chains. Non-custodial: you sign every trade.",
  },
  "/intel": {
    name: "Market terminal: read the tape",
    description: "Funding, open interest and regime for each market, each read against its own history.",
  },
});

/**
 * /proof's record pages get their own link card (borst 2026-12-12, same pattern as the autopsy page in #668): a shared
 * link to the timeline or the graveyard says what it is, not the site blurb. They are NOT in ROUTE_META on purpose: that
 * table is the sitemap and every entry there needs its own Function directory; these are sub-pages of /proof,
 * served by functions/proof/timeline.js, graveyard.js and studies.js through the same gateRoutePage. The card is the record card
 * (today's counts, dated URL).
 */
export const PROOF_SUBPAGES = Object.freeze({
  "/proof/timeline": {
    name: "The timeline: every change to every read",
    description: "Every dated change to every registered read: stage moves, locks, failing labels and signed pages. Dates are when the daily watcher recorded each change.",
    image: RECORD_IMAGE,
    dailyImage: true,
  },
  "/proof/graveyard": {
    name: "The graveyard: reads that failed or fell back",
    description: "Every read that failed, fell back or was dropped, with the date and the number. Nothing is hidden or deleted; a failing read keeps running and can recover.",
    image: RECORD_IMAGE,
    dailyImage: true,
  },
  // borst 2026-12-13: the conditioner studies page (stress hours, BTC's 4h trend, macro print window + weekend hours).
  "/proof/studies": {
    name: "Studies: market conditions, graded before any filter",
    description: "Each study asks whether the registered reads do worse under one market condition, before that condition may become a switch in the agent.",
    image: RECORD_IMAGE,
    dailyImage: true,
  },
});


/**
 * Share-only routes: noindex in public/_headers on purpose (app shell, wallet-filled), so NOT in
 * ROUTE_META and never in the sitemap. A shared link still unfurls with its own title and card
 * instead of the site blurb (storefront sweep 2026-12-21).
 */
export const SHARE_META = Object.freeze({
  "/markets": {
    name: "Markets: every perp, live",
    description: "Live marks, 24h change, funding and open interest across every Orderly market on Nexus. Read the tape before you connect.",
  },
  "/leaderboard": {
    name: "Leaderboard: traders ranked by record",
    description: "Traders ranked by their graded record on Nexus. Wins and losses both count, and the record is public.",
  },
  "/vaults": {
    name: "Vaults: strategies you can deposit into",
    description: "Vault strategies on Nexus, with their record shown before you deposit. Non-custodial: your keys stay in your wallet.",
  },
  "/points": {
    name: "Points: what your trading earns",
    description: "Points earned by trading on Nexus, and what they count toward. The rules are stated on the page, not promised.",
  },
  "/rewards": {
    name: "Rewards: referrals and creator share",
    description: "Refer traders to Nexus and earn from their fees. Copied graded calls pay their creator a share of the broker fee.",
  },
});

const norm = (p) => {
  const s = String(p || "/").split(/[?#]/)[0].replace(/\/+$/, "");
  return s || "/";
};

/** The full meta for a route (injectCallMeta's shape), or null for a route this file doesn't name. */
export function routeMetaFor(pathname, now = Date.now()) {
  const path = norm(pathname);
  const perp = path.match(/^\/perp\/(?:PERP_)?([A-Z0-9]+)(?:_USDC)?$/i);
  if (perp) {
    const sym = perp[1].toUpperCase();
    const name = `${sym} perpetual: trade it on Nexus`;
    return { title: `${name}${SUFFIX}`, headline: name, description: `Trade the ${sym} perpetual on Nexus, up to 100x, non-custodial. Plan the trade, set the stop, and let the record grade it.`, url: `${SITE}${path}`, image: DEFAULT_IMAGE, type: "website", publishedAt: null };
  }
  const m = ROUTE_META[path] || PROOF_SUBPAGES[path] || SHARE_META[path];
  if (!m) return null;
  const title = `${m.name}${SUFFIX}`;
  return { title, headline: m.name, description: m.description, url: `${SITE}${path}`, image: m.dailyImage ? dailyImage(m.image, now) : (m.image || DEFAULT_IMAGE), type: "website", publishedAt: null };
}

/** The browser-tab title for a route: its own, else the site name. */
export function routeTitle(pathname) {
  return routeMetaFor(pathname)?.title || SITE_TITLE;
}

/** Each cleared read's paper run page (/proof/paper/:axis): every registration that names a paper wallet. */
export const paperRunPaths = () => REGISTERED_READS.filter((r) => r.paperWallet).map((r) => `/proof/paper/${r.axis}`);

/** The public sitemap: the site root, every route above, and each paper run page. */
export function sitemapXml() {
  const urls = ["/", ...Object.keys(ROUTE_META), ...paperRunPaths()];
  const rows = urls.map((p) => `  <url><loc>${SITE}${p === "/" ? "/" : p}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}
