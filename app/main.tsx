import React, { lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageMeta } from "./components/PageMeta";
import NotFoundPage from "./pages/notfound";
import { withBasePath } from './utils/base-path';
import { getRuntimeConfig } from './utils/runtime-config';

// Self-hosted IBM Plex Mono (bundled, no external CDN) — the app-wide terminal
// typeface. Weights match the design system (400 body, 500/600 emphasis).
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles/index.css';
import { PUSH_SW_SCOPE, listenForPushTaps } from './lib/pushTaps';
import { routeChunksFor, shareLoad } from './lib/routePreload.mjs';
import { readTradeMode } from './lib/tradeMode.mjs';
import { TRADE_VIEW_LOADERS } from './pages/perp/views';
import { installPublicTicker24h } from './lib/publicTicker24h.mjs';
import { installQuietMarkets } from './lib/quietMarkets.mjs';

// Perp header 24h% while disconnected: the hooks yarn patch calls this (app/lib/publicTicker24h.mjs).
installPublicTicker24h();
installQuietMarkets(); // a market with no trade today shows its mark, never $0.00 (quietMarkets.mjs)

// Phone first load (borst 2026-12-16, app/lib/routePreload.mjs): the routes a cold visit most often lands on share ONE
// loader between their lazy() component and the boot preload below, so their chunks start downloading beside the wallet
// connector's instead of after it, and never twice.
const ROUTE_LOADERS = {
  index: shareLoad(() => import('./pages/Index')),
  perpLayout: shareLoad(() => import('./pages/perp/Layout')),
  perpIndex: shareLoad(() => import('./pages/perp/Index')),
  perpSymbol: shareLoad(() => import('./pages/perp/Symbol')),
  ...TRADE_VIEW_LOADERS, // Simple and Pro (pages/perp/views.ts): only the one this device opens on is preloaded
  tokenLayout: shareLoad(() => import('./pages/token/Layout')),
  token: shareLoad(() => import('./pages/token/Index')),
  lab: shareLoad(() => import('./pages/lab')),
  labLayout: shareLoad(() => import('./pages/lab/Layout')),
  proof: shareLoad(() => import('./pages/proof')),
  proofLayout: shareLoad(() => import('./pages/proof/Layout')),
  paperRun: shareLoad(() => import('./pages/proof/PaperRun')),
  autopsy: shareLoad(() => import('./pages/proof/Autopsy')),
  studies: shareLoad(() => import('./pages/proof/Studies')),
};

const IndexPage = lazy(ROUTE_LOADERS.index);
const PerpLayout = lazy(ROUTE_LOADERS.perpLayout);
const PerpIndex = lazy(ROUTE_LOADERS.perpIndex);
const PerpSymbol = lazy(ROUTE_LOADERS.perpSymbol);
const PortfolioLayout = lazy(() => import('./pages/portfolio/Layout'));
const PortfolioIndex = lazy(() => import('./pages/portfolio/Index'));
const PortfolioPositions = lazy(() => import('./pages/portfolio/Positions'));
const PortfolioOrders = lazy(() => import('./pages/portfolio/Orders'));
const PortfolioAssets = lazy(() => import('./pages/portfolio/Assets'));
const PortfolioApiKey = lazy(() => import('./pages/portfolio/ApiKey'));
const PortfolioFee = lazy(() => import('./pages/portfolio/Fee'));
const PortfolioHistory = lazy(() => import('./pages/portfolio/History'));
const PortfolioSetting = lazy(() => import('./pages/portfolio/Setting'));
const MarketsLayout = lazy(() => import('./pages/markets/Layout'));
const MarketsIndex = lazy(() => import('./pages/markets/Index'));
const LeaderboardLayout = lazy(() => import('./pages/leaderboard/Layout'));
const LeaderboardIndex = lazy(() => import('./pages/leaderboard/Index'));
const RewardsLayout = lazy(() => import('./pages/rewards/Layout'));
const RewardsIndex = lazy(() => import('./pages/rewards/Index'));
const RewardsAffiliate = lazy(() => import('./pages/rewards/Affiliate'));
const VaultsLayout = lazy(() => import('./pages/vaults/Layout'));
const VaultsIndex = lazy(() => import('./pages/vaults/Index'));
const TokenLayout = lazy(ROUTE_LOADERS.tokenLayout);
const TokenIndex = lazy(ROUTE_LOADERS.token);
const PointsLayout = lazy(() => import('./pages/points/Layout'));
const PointsIndex = lazy(() => import('./pages/points/Index'));

// ✅ LAB PAGE ADDED
const TheLabPage = lazy(ROUTE_LOADERS.lab);
const LabLayout = lazy(ROUTE_LOADERS.labLayout);

// ✅ FEED PAGE
const FeedPage = lazy(() => import('./pages/feed'));
const FeedLayout = lazy(() => import('./pages/feed/Layout'));

// ✅ ANALYZE PAGE (public Hyperliquid wallet x-ray)
const AnalyzePage = lazy(() => import('./pages/analyze'));
const AnalyzeAddressRedirect = lazy(() => import('./pages/analyze/AddressRedirect'));
const AnalyzeLayout = lazy(() => import('./pages/analyze/Layout'));
const XrayAlias = lazy(() => import('./pages/analyze/XrayAlias'));

// ✅ ARENA PAGE (open proving ground for AI trading agents)
const ArenaPage = lazy(() => import('./pages/arena'));
const ArenaLayout = lazy(() => import('./pages/arena/Layout'));

// ✅ PROOF PAGE (unified track-records hub)
const ProofPage = lazy(ROUTE_LOADERS.proof);
const ProofLayout = lazy(ROUTE_LOADERS.proofLayout);
const PaperRunPage = lazy(ROUTE_LOADERS.paperRun);
const AutopsyPage = lazy(ROUTE_LOADERS.autopsy);
const StudiesPage = lazy(ROUTE_LOADERS.studies);
const RevenuePage = lazy(() => import('./pages/ops/revenue'));
const PreflightPage = lazy(() => import('./pages/ops/preflight'));
const OpsLayout = lazy(() => import('./pages/ops/Layout'));

// ✅ TRADER PROFILE PAGE
const TraderPage = lazy(() => import('./pages/trader'));

// ✅ THESIS PERMALINK PAGE (Ph22)
const ThesisPage = lazy(() => import('./pages/thesis'));

// ✅ X HANDLE RECORD PAGE (imported calls by @handle, app/lib/xHandle.mjs)
const XHandlePage = lazy(() => import('./pages/feed/XHandle'));

// ✅ INTEL PAGE
const IntelPage   = lazy(() => import('./pages/intel'));
const IntelLayout = lazy(() => import('./pages/intel/Layout'));

// ✅ MESSAGES PAGE (XMTP encrypted DMs)
const MessagesPage   = lazy(() => import('./pages/messages'));
const MessagesLayout = lazy(() => import('./pages/messages/Layout'));
const NotFoundLayout = lazy(() => import('./pages/notfound/Layout'));

async function loadRuntimeConfig() {
  return new Promise<void>((resolve) => {
    const script = document.createElement('script');
    script.src = withBasePath('/config.js');
    script.onload = () => {
      console.log('Runtime config loaded successfully');
      resolve();
    };
    script.onerror = () => {
      console.log('Runtime config not found, using build-time env vars');
      resolve();
    };
    document.head.appendChild(script);
  });
}

function loadAnalytics() {
  const analyticsScript = getRuntimeConfig('VITE_ANALYTICS_SCRIPT');

  if (analyticsScript) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(analyticsScript, 'text/html');
    const scripts = doc.querySelectorAll('script');
    
    scripts.forEach((originalScript) => {
      const newScript = document.createElement('script');
      
      Array.from(originalScript.attributes).forEach((attr) => {
        newScript.setAttribute(attr.name, attr.value);
      });
      
      if (originalScript.textContent) {
        newScript.textContent = originalScript.textContent;
      }
      
      document.head.appendChild(newScript);
    });
  }
}

const basePath = import.meta.env.BASE_URL || '/';

const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    errorElement: <ErrorBoundary />,
    children: [
      { index: true, element: <><PageMeta route="/" /><IndexPage /></> },

      // ✅ LAB ROUTE ADDED
      {
        path: 'lab',
        element: <><PageMeta route="/lab" /><LabLayout /></>,
        children: [
          { index: true, element: <TheLabPage /> },
        ],
      },

      // ✅ ANALYZE ROUTE (public wallet x-ray)
      {
        path: 'analyze',
        element: <><PageMeta route="/analyze" /><AnalyzeLayout /></>,
        children: [
          { index: true, element: <AnalyzePage /> },
          { path: ':address', element: <AnalyzeAddressRedirect /> },
        ],
      },

      // /xray is the name people type for Wallet X-Ray: send it to /analyze with its query.
      { path: 'xray', element: <XrayAlias /> },
      { path: 'xray/:address', element: <AnalyzeAddressRedirect /> },

      // ✅ ARENA ROUTE (open proving ground for AI trading agents)
      {
        path: 'arena',
        element: <><PageMeta route="/arena" /><ArenaLayout /></>,
        children: [
          { index: true, element: <ArenaPage /> },
        ],
      },

      // ✅ PROOF ROUTE (unified track-records hub)
      {
        path: 'proof',
        element: <><PageMeta route="/proof" /><ProofLayout /></>,
        children: [
          { index: true, element: <ProofPage /> },
          { path: 'paper/:axis', element: <PaperRunPage /> },
          { path: 'paper/:axis/autopsy', element: <AutopsyPage /> },
          { path: 'studies', element: <StudiesPage /> },
        ],
      },

      // Owner-only revenue page (not in the nav; the worker answers only a treasury Safe owner)
      {
        path: 'ops/revenue',
        element: <><PageMeta title="Revenue" noindex /><OpsLayout /></>,
        children: [
          { index: true, element: <RevenuePage /> },
        ],
      },

      // The $10 live mechanics test, read-only (not in the nav): GET /agent/:a/preflight
      {
        path: 'ops/preflight',
        element: <><PageMeta title="Live preflight" noindex /><OpsLayout /></>,
        children: [
          { index: true, element: <PreflightPage /> },
        ],
      },

      // ✅ FEED ROUTE
      {
        path: 'feed',
        element: <><PageMeta route="/feed" /><FeedLayout /></>,
        children: [
          { index: true, element: <FeedPage /> },
          { path: 'trader/:wallet', element: <TraderPage /> },
          { path: 'thesis/:wallet/:id', element: <ThesisPage /> },
          { path: 'x/:handle', element: <XHandlePage /> },
        ],
      },

      {
        path: 'perp',
        element: <><PageMeta route="/perp" /><PerpLayout /></>,
        children: [
          { index: true, element: <PerpIndex /> },
          { path: ':symbol', element: <PerpSymbol /> },
        ],
      },
      {
        path: 'portfolio',
        element: <PortfolioLayout />,
        children: [
          { index: true, element: <PortfolioIndex /> },
          { path: 'positions', element: <PortfolioPositions /> },
          { path: 'orders', element: <PortfolioOrders /> },
          { path: 'assets', element: <PortfolioAssets /> },
          { path: 'api-key', element: <PortfolioApiKey /> },
          { path: 'fee', element: <PortfolioFee /> },
          { path: 'history', element: <PortfolioHistory /> },
          { path: 'setting', element: <PortfolioSetting /> },
        ],
      },
      {
        path: 'markets',
        element: <MarketsLayout />,
        children: [
          { index: true, element: <MarketsIndex /> },
        ],
      },
      {
        path: 'leaderboard',
        element: <><PageMeta route="/leaderboard" /><LeaderboardLayout /></>,
        children: [
          { index: true, element: <LeaderboardIndex /> },
        ],
      },
      {
        path: 'rewards',
        element: <RewardsLayout />,
        children: [
          { index: true, element: <RewardsIndex /> },
          { path: 'affiliate', element: <RewardsAffiliate /> },
        ],
      },
      {
        path: 'vaults',
        element: <VaultsLayout />,
        children: [
          { index: true, element: <VaultsIndex /> },
        ],
      },
      // Swap retired as a sibling app — /swap now lands on the Spot token terminal, so any old
      // /swap link keeps working. WooFi (if it still quotes a major) returns later as a panel on Spot.
      { path: 'swap', element: <Navigate to="/token" replace /> },
      {
        path: 'token',
        element: <><PageMeta route="/token" /><TokenLayout /></>,
        children: [
          { index: true, element: <TokenIndex /> },
          { path: ':query', element: <TokenIndex /> },
        ],
      },
      {
        path: 'points',
        element: <PointsLayout />,
        children: [
          { index: true, element: <PointsIndex /> },
        ],
      },

      // ✅ INTEL ROUTE
      {
        path: 'intel',
        element: <><PageMeta route="/intel" /><IntelLayout /></>,
        children: [
          { index: true, element: <IntelPage /> },
        ],
      },

      // ✅ MESSAGES ROUTE (XMTP encrypted wallet-to-wallet DMs)
      {
        path: 'messages',
        element: <><PageMeta title="Messages" description="Encrypted wallet-to-wallet messages over XMTP." /><MessagesLayout /></>,
        children: [
          { index: true, element: <MessagesPage /> },
        ],
      },

      // Anything else → a calm 404 inside the app shell (was: the router's crash screen).
      { path: '*', element: <NotFoundLayout />, children: [{ index: true, element: <NotFoundPage /> }] },
    ],
  },
], { basename: basePath });

loadRuntimeConfig().then(() => {
  // Start the landing route's chunks now (after config.js, so no page module evaluates before the runtime config is
  // in): they download beside the wallet connector's chunk. A failed preload is dropped; the route's lazy() retries.
  for (const key of routeChunksFor(window.location.pathname, basePath, readTradeMode())) {
    ROUTE_LOADERS[key as keyof typeof ROUTE_LOADERS]?.().catch(() => { /* the route's own lazy() load reports it */ });
  }
  loadAnalytics();
  
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <HelmetProvider>
        <RouterProvider router={router} />
      </HelmetProvider>
    </React.StrictMode>
  );
});

// The service worker is intentionally NOT registered anymore — its stale app-shell
// and out-of-sync chunk caches caused "Failed to fetch dynamically imported module"
// crashes in wallet in-app webviews (Zerion) after every deploy. HTTP caching
// (immutable /assets + no-cache HTML from _headers) covers us without it. Proactively
// unregister any worker a returning client still has installed, and clear its caches.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations()
    // …except the phone-alerts worker (public/push-sw.js): scope /push/, no fetch handler, no
    // cache, controls no page. Deleting it here would switch alerts off on every visit.
    .then((regs) => regs.forEach((r) => { if (!r.scope.endsWith(PUSH_SW_SCOPE)) r.unregister(); }))
    .catch(() => { /* ignore */ });
  listenForPushTaps();
  if (typeof caches !== 'undefined') {
    caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => { /* ignore */ });
  }
}