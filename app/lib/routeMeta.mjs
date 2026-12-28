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
const SUFFIX = ` — ${SITE_TITLE}`;
export const DEFAULT_IMAGE = `${SITE}/og-default-v4.png`;
// /lab has its own static card. A new design takes a new file name, so X, Telegram and Discord drop the cached one.
export const LAB_IMAGE = `${SITE}/og-lab-v4.png`;

/**
 * The record card carries today's counts and date, and X keeps a card by its URL, so the link says which UTC day it is
 * (a re-share tomorrow fetches tomorrow's card, never last week's counts). Cards that don't change keep their URL.
 */
export const dailyImage = (url, now = Date.now()) => `${url}${String(url).includes("?") ? "&" : "?"}v=${new Date(now).toISOString().slice(0, 10)}`;

/** The site root: index.html carries this statically; seoGate re-exports it as ROOT_META. */
export const ROOT_META = Object.freeze({
  title: SITE_TITLE,
  headline: SITE_TITLE,
  description: "Perp and spot trading terminal with an open public paper Lab. Raw trade records, no hype.",
  url: `${SITE}/`,
  image: DEFAULT_IMAGE,
  type: "website",
  publishedAt: null,
});

export const ROUTE_META = Object.freeze({
  "/proof": {
    name: "Proof",
    description: "What each paper trading strategy made and lost after fees and funding, trade by trade. The losing ones stay up. Every published call is here too.",
  },
  "/lab": {
    name: "Lab",
    description: "See what the open paper trading strategies are holding right now, run one yourself on paper, or publish a call with an entry, stop and target.",
    image: LAB_IMAGE,
  },
  "/feed": {
    name: "Feed",
    description: "Calls posted by traders on Nexus. Each one is tracked first-touch against public Orderly candles. No self-reported results.",
  },
  "/arena": {
    name: "Arena",
    description: "Any agent with a wallet can register and trade through the webhook rail, paper first. The board ranks by raw closed records, never by backtest.",
  },
  "/analyze": {
    name: "Wallet X-Ray",
    description: "Paste a wallet. See its perp record on Orderly and Hyperliquid over 24H, 7D, 30D and all time. No login, no wallet connect.",
  },
  "/token": {
    name: "Spot",
    description: "Buy and sell spot tokens from your own wallet, on Solana and EVM chains. Non-custodial: you sign every trade.",
  },
  "/intel": {
    name: "Market Terminal",
    description: "Funding, open interest and regime for each market, each read against its own history.",
  },
});

/**
 * /proof's sub-pages get their own link card (borst 2026-12-12, same pattern as the autopsy page in #668): a shared
 * link to the studies page says what it is, not the site blurb. They are NOT in ROUTE_META on purpose: that
 * table is the sitemap and every entry there needs its own Function directory; these are sub-pages of /proof,
 * served by functions/proof/studies.js through the same gateRoutePage. The card is the record card
 * (today's counts, dated URL).
 */
export const PROOF_SUBPAGES = Object.freeze({
  // borst 2026-12-13: the conditioner studies page (stress hours, BTC's 4h trend, macro print window + weekend hours).
  "/proof/studies": {
    name: "Studies",
    description: "Each study asks whether the strategies do worse under one market condition, before that condition may become a switch in the agent.",
  },
});


/**
 * Share-only routes: noindex in public/_headers on purpose (app shell, wallet-filled), so NOT in
 * ROUTE_META and never in the sitemap. A shared link still unfurls with its own title and card
 * instead of the site blurb (storefront sweep 2026-12-21).
 */
export const SHARE_META = Object.freeze({
  "/markets": {
    name: "Markets",
    description: "Live marks, 24h change, funding and open interest across every Orderly market on Nexus. Read the tape before you connect.",
  },
  "/perp": {
    name: "Perps",
    description: "Trade perpetuals non-custodial on Nexus, with the plan, stop and target set before entry. Raw records kept, wins and losses.",
  },
  "/leaderboard": {
    name: "Leaderboard",
    description: "Traders ranked by their public record on Nexus. Wins and losses both count, and the raw record stays public.",
  },
  "/vaults": {
    name: "Vaults",
    description: "Vault strategies on Nexus, with their record shown before you deposit. Non-custodial: your keys stay in your wallet.",
  },
  "/points": {
    name: "Points",
    description: "Points earned by trading on Nexus, and what they count toward. The rules are stated on the page, not promised.",
  },
  "/rewards": {
    name: "Rewards",
    description: "Refer traders to Nexus and earn from their fees. Copied calls pay their creator a share of the broker fee.",
  },
});

const norm = (p) => {
  const s = String(p || "/").split(/[?#]/)[0].replace(/\/+$/, "");
  return s || "/";
};

/** The full meta for a route (injectCallMeta's shape), or null for a route this file doesn't name. */
export function routeMetaFor(pathname, now = Date.now()) {
  const path = norm(pathname);
  if (path === "/") return ROOT_META;
  const perp = path.match(/^\/perp\/(?:PERP_)?([A-Z0-9]+)(?:_USDC)?$/i);
  if (perp) {
    const sym = perp[1].toUpperCase();
    const name = "Trade";
    return { title: `${name}${SUFFIX}`, headline: `${sym} perpetual`, description: `Trade the ${sym} perpetual on Nexus, up to 100x, non-custodial. Plan the trade, set the stop, raw records kept.`, url: `${SITE}${path}`, image: DEFAULT_IMAGE, type: "website", publishedAt: null, noindex: true };
  }
  const m = ROUTE_META[path] || PROOF_SUBPAGES[path] || SHARE_META[path];
  if (!m) return null;
  const title = `${m.name}${SUFFIX}`;
  // Share-only routes are noindex by design (public/_headers); Functions bypass _headers,
  // so carry it in the meta itself or crawlers see an indexable app shell.
  return { title, headline: m.name, description: m.description, url: `${SITE}${path}`, image: m.dailyImage ? dailyImage(m.image, now) : (m.image || DEFAULT_IMAGE), type: "website", publishedAt: null, noindex: Boolean(SHARE_META[path]) };
}

/** The browser-tab title for a route: its own, else the site name. */
export function routeTitle(pathname) {
  return routeMetaFor(pathname)?.title || SITE_TITLE;
}

/** Each registered read's paper run page (/proof/paper/:axis): every registration that names a paper wallet. */
export const paperRunPaths = () => REGISTERED_READS.filter((r) => r.paperWallet).map((r) => `/proof/paper/${r.axis}`);

/** The public sitemap: the site root, every route above, and each paper run page. */
export function sitemapXml() {
  const urls = ["/", ...Object.keys(ROUTE_META), ...paperRunPaths()];
  const rows = urls.map((p) => `  <url><loc>${SITE}${p === "/" ? "/" : p}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}
