import { useState, useEffect, useContext, lazy, Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { OrderlyContext } from "@orderly.network/hooks";
import OrderlyProvider from "@/components/orderlyProvider";
import { useAppResumeReconnect } from "./hooks/useAppResumeReconnect";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { PRICE_PILL_TEXT, PRICE_PILL_LABEL, PRICE_PILL_TOP } from "@/lib/pricePill.mjs";
import { C, SIGNAL, UI } from "@/config/theme";
import { HttpsRequiredWarning } from "@/components/HttpsRequiredWarning";
import BannerHeightProbe from "@/components/BannerHeightProbe";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import FunnelTracker from "@/components/FunnelTracker";
import AmbientTexture from "@/components/AmbientTexture";
import { withBasePath } from "./utils/base-path";
import { scheduleDeferredMount, catchAssistantIntents } from "@/lib/deferredMount.mjs";
import { getSEOConfig, getUserLanguage } from "./utils/seo";

// ── Guest Lab ──────────────────────────────────────────────────────────────
// The map is the product; the marketing funnel must not stand in front of it.
// `?guest=1` (a documented read-only preview flag) — or a prior visit that already
// set `ntl_onboarded` — lets an agent or a first-time visitor land straight on The
// Board: no Connect-Wallet funnel, and no Orderly service disclaimer blocking the
// read. Guest is READ-ONLY — COPY / TRADE / PUBLISH / ARM LIVE still require a wallet
// (those gates live in their own components and are untouched here).
//
// Runs at MODULE LOAD, before React renders, so the flags are set before the
// OrderlyProvider subtree — and its disclaimer dialog's mount effect — read them.
// A parent effect would fire too late (child effects run first).
const guestParam = (() => {
  try { return new URLSearchParams(window.location.search).get("guest") === "1"; }
  catch { return false; }
})();
// ── Public read surfaces ─────────────────────────────────────────────────────
// The storefront. A shared /token or /feed link IS the traffic, so the onboarding
// funnel must never stand in front of it — and requiring ?guest=1 on a link someone
// posts to X would put it right back. These routes are public BY ROUTE, the same
// suppression ?guest=1 performs, applied without needing the param. Still READ-ONLY:
// Buy / Copy / Publish / ARM LIVE gate on a wallet in their own components, untouched.
// /proof too: it's the page people link to prove the grades — on a phone the modal covered it whole.
// /analyze too: every X-Ray share link (og.…/share/xray/:a) forwards to /analyze?address=.
// Read-only pages people share or find by search open without the connect-wallet wall
// (/intel and /arena are indexed in routeMeta.mjs and shared like the rest).
const PUBLIC_ROUTES = ["/token", "/feed", "/proof", "/analyze", "/intel", "/arena", "/leaderboard", "/vaults", "/points"];
const isPublicRoute = (() => {
  try { return PUBLIC_ROUTES.some((r) => window.location.pathname.startsWith(r)); }
  catch { return false; }
})();
if (guestParam || isPublicRoute) {
  try {
    // Persist so internal SPA navs (e.g. /lab?tab=intel) that drop the param stay clean.
    localStorage.setItem("ntl_onboarded", "true");
    // Read-only preview shouldn't be blocked by the informational service disclaimer
    // either. Real (non-guest) visitors still see it once, unchanged.
    localStorage.setItem("orderly_service_disclaimer_accepted", "true");
  } catch { /* private mode / storage disabled — the modal is still one-tap skippable */ }
}
// Page weight: the copilot (~150 KB of app code plus its tool libraries) and the
// first-visit onboarding modal used to ship in the entry bundle, so every page paid for
// them before its first paint. Both now load as their own chunks.
const OnboardingModal = lazy(() => import("@/components/OnboardingModal"));
const NexusAssistant = lazy(() => import("@/components/NexusAssistant"));
// Its own chunk: the entry bundle is at its budget. The bar's room is reserved in CSS, so nothing shifts when it arrives.
const PhoneBottomNav = lazy(() => import("@/components/PhoneBottomNav"));
// One drawer for every coin, opened from any page with openMarket() (app/lib/marketDrawerEvent.mjs).
const MarketDrawer = lazy(() => import("@/components/MarketDrawer"));
// "X just opened LONG BTC" toasts: polling, never on screen at first paint.
const LiveAlerts = lazy(() => import("@/components/LiveAlerts"));

// Phone first load (borst 2026-12-16, app/lib/deferredMount.mjs): the overlays above mount once the page has LOADED and
// the browser is idle (they used to mount on a 2.5 s idle timeout, which on a slow phone fired while the route's own chunk
// was still downloading and competed with it), or at once when someone taps a coin / Bracket / Ask ◆ first. A copilot
// ask that lands before its panel exists is parked here and replayed when it mounts.
catchAssistantIntents(typeof window !== "undefined" ? window : null);

function useDeferredOverlays(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => scheduleDeferredMount(window, () => setReady(true)), []);
  return ready;
}

const isOnboarded = () => {
  try { return localStorage.getItem("ntl_onboarded") === "true"; }
  catch { return false; }
};

// ── WS resume / reconnect (Android TWA) ─────────────────────────────────────
// useAppResumeReconnect() calls Orderly's useWS(), which reads configStore from
// OrderlyContext and throws if it is missing. App() renders <OrderlyProvider>, so a hook
// called in App's own body runs ABOVE the provider on every route (this crashed /lab).
// Gate at the COMPONENT level instead: the gate always runs the same single hook
// (useContext), and only mounts the inner component — the one that calls useWS() — once
// configStore is present. The hook order never changes within either component, even if
// configStore hydrates after the first render. Must be rendered inside <OrderlyProvider>.
function AppResumeReconnectPill() {
  // The LIVE PRICE socket, never the wallet (app/lib/pricePill.mjs): centred under the header so it never covers the
  // bell or Connect; a tap reconnects now; after PRICE_PILL_MAX_MS it becomes the header's amber dot (PriceFeedDot.tsx)
  // until prices flow again.
  const { isReconnecting, retry } = useAppResumeReconnect();
  // On a phone (borst 2026-12-11) the pill is IN FLOW at the top of the page, so it pushes the content down while it shows
  // and never floats over the Lab's Tools sub-tabs; on desktop it stays the centred fixed pill under the header.
  const inFlow = useIsMobile();
  if (!isReconnecting) return null;
  const button = (
    <button
      type="button"
      className="nx-tap"
      aria-label={PRICE_PILL_LABEL}
      onClick={retry}
      style={{
        ...(inFlow
          ? { position: "relative" as const }
          : { position: "fixed" as const, top: PRICE_PILL_TOP, left: "50%", transform: "translateX(-50%)", zIndex: 99999 }),
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        minHeight: 36,
        maxWidth: "calc(100vw - 32px)",
        padding: "6px 14px",
        borderRadius: 20,
        background: "rgba(20, 20, 20, 0.92)",
        border: "1px solid rgba(255, 255, 255, 0.15)",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        cursor: "pointer",
        whiteSpace: "nowrap",
      }}
    >
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: SIGNAL.watch, flexShrink: 0, animation: "nx-pulse 1.5s ease-in-out infinite" }} />
      <span style={{ fontFamily: UI, fontSize: 12, color: C.text.bright }}>{PRICE_PILL_TEXT}</span>
    </button>
  );
  return inFlow ? <div style={{ display: "flex", justifyContent: "center", padding: "8px 16px" }}>{button}</div> : button;
}

interface OrderlyContextShape {
  configStore?: { get?: unknown };
}

function AppResumeReconnect() {
  const ctx = useContext(OrderlyContext) as OrderlyContextShape | undefined;
  if (typeof ctx?.configStore?.get !== "function") return null;
  return <AppResumeReconnectPill />;
}

export default function App() {
  const seoConfig = getSEOConfig();
  const defaultLanguage = getUserLanguage();
  // Honor the guest/onboarded flags BEFORE the onboarding modal mounts.
  const [showOnboarding, setShowOnboarding] = useState(() => !(guestParam || isPublicRoute || isOnboarded()));
  useEffect(() => {
    if (isOnboarded()) setShowOnboarding(false);
  }, []);

  // Reset scroll to the top on every route change. SPA navigations otherwise carry
  // the previous page's scroll onto the new route — clicking a trader from a
  // scrolled-down feed dropped you into the MIDDLE of the profile instead of its top.
  const { pathname } = useLocation();
  const overlays = useDeferredOverlays();
  useOverlayLock(showOnboarding);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <>
      <Helmet>
        <html lang={seoConfig.language || defaultLanguage} />
        <meta charSet="utf-8" />
        {/* Must keep viewport-fit=cover — Helmet was overriding index.html's and dropping it,
            so wallet in-app browsers reserved safe-area margins → app-wide dead space.
            Landing keeps cover and is clean; this restores parity. */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        {/* Same set as index.html: Helmet adds to <head> after load, so a second webp icon here would compete with the black-square set. */}
        <link rel="icon" href={withBasePath("/favicon.ico")} sizes="any" />
        <link rel="icon" type="image/png" sizes="48x48" href={withBasePath("/favicon-48x48.png")} />
        <link rel="icon" type="image/png" sizes="192x192" href={withBasePath("/favicon-192x192.png")} />
        <link rel="apple-touch-icon" sizes="180x180" href={withBasePath("/apple-touch-icon.png")} />
      </Helmet>
      {/* Signature ambient terminal texture — now DATA-REACTIVE: the market pulse
          modulates its intensity, and it hosts the cursor-spotlight tracker. Fixed
          behind all content, reduced-motion honored (see .nx-ambient in index.css). */}
      <AmbientTexture />
      <HttpsRequiredWarning />
      {showOnboarding && (
        <Suspense fallback={null}>
        <OnboardingModal
          onComplete={() => {
            localStorage.setItem('ntl_onboarded', 'true');
            setShowOnboarding(false);
          }}
          onSkip={() => {
            // Skip must PERSIST — this only set state before, so the wallet modal
            // returned on every page load for anyone who skipped it (hit on prod).
            localStorage.setItem('ntl_onboarded', 'true');
            setShowOnboarding(false);
          }}
        />
        </Suspense>
      )}
      <OrderlyProvider>
        <AppResumeReconnect />
        <FunnelTracker />
        <Outlet />
        <Suspense fallback={null}><PhoneBottomNav /></Suspense>
        {overlays && <Suspense fallback={null}><NexusAssistant /></Suspense>}
        {overlays && <Suspense fallback={null}><MarketDrawer /></Suspense>}
        <BannerHeightProbe />
        {overlays && <Suspense fallback={null}><LiveAlerts /></Suspense>}
      </OrderlyProvider>
    </>
  );
}
