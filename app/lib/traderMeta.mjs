// Link card for a trader profile (/feed/trader/:wallet). Crawlers don't run JS, so a shared
// profile link unfurled as the generic site card; the Pages Function
// (functions/feed/trader/[wallet].js) writes this into the head via gateTraderPage (seoGate.mjs).
// No stats are printed here: the graded record lives on the page and on the identity card image
// itself (og/identity, the same card the profile's own share button uses), so nothing here can
// go stale or claim a number that wasn't read.
import { SITE } from "./callPageMeta.mjs";
import { SITE_TITLE, DEFAULT_IMAGE } from "./routeMeta.mjs";

const EVM = /^0x[0-9a-fA-F]{40}$/;
const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Short display form, same slice the profile page prints (0x1234…abcd). */
export const shortWallet = (w) => `${w.slice(0, 6)}…${w.slice(-4)}`;

/**
 * The head for /feed/trader/:wallet, or null for a param that isn't a wallet
 * (the page is then served as it came). EVM wallets get their identity card;
 * Solana wallets get the site card (the identity endpoint is EVM-keyed).
 */
export function traderMeta(walletParam) {
  let w = String(walletParam ?? "").trim();
  try { w = decodeURIComponent(w); } catch { /* keep as typed */ }
  const evm = EVM.test(w);
  if (!evm && !SOLANA.test(w)) return null;
  const name = shortWallet(w);
  return {
    title: `${name} on Nexus | ${SITE_TITLE}`,
    headline: `${name} on Nexus`,
    description: "Every public call graded from public price, wins and losses included. Plan it. Run it. Prove it.",
    url: `${SITE}/feed/trader/${w}`,
    image: evm ? `https://og.nexustradinglabs.com/og/identity/${w.toLowerCase()}.png` : DEFAULT_IMAGE,
    type: "website",
    publishedAt: null,
  };
}
