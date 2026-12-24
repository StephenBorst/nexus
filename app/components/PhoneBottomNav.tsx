// The bottom dock on phones and tablets (borst 2026-12-21, floating mercury glass since 2026-12-22): Markets · Proof · Trade · Lab · Menu.
// Drawn wherever Orderly draws its phone header (useScreen, up to 1023.98px); at 1024+ nothing mounts. Five equal columns, every label always shown, the active one in a small frosted capsule.
// The look, the geometry and the shared bottom-offset contract live in index.css (--nx-glass*, --nx-nav-row / -float / -reserve /
// -offset); the SDK's own phone bar is hidden there.
import { useLocation, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { useScreen } from "@orderly.network/ui";
import { useOrderlyConfig } from "@/utils/config";
import { openNavDrawer } from "@/components/CustomLeftNav";
import { getSymbol } from "@/utils/storage";
import { firstDesk } from "@/hooks/useTradeDesk";
import { useBottomNavHidden } from "@/hooks/useBottomNavHidden";
import { NAV_ITEMS, activeTabFor, tradeHref } from "@/lib/bottomNavRules.mjs";

const svg = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const CUT = { stroke: "var(--nx-canvas)", strokeWidth: 2 }; // a mark cut out of a filled shape

function Glyph({ id, active }: { id: string; active: boolean }): ReactNode {
  const sw = 1.7; // one stroke for all five; active = filled
  const fill = active ? "currentColor" : "none";
  if (id === "markets") return (
    <svg {...svg} strokeWidth={sw}><rect x="4" y="11" width="4" height="9" rx="1" fill={fill} /><rect x="10" y="4" width="4" height="16" rx="1" fill={fill} /><rect x="16" y="14" width="4" height="6" rx="1" fill={fill} /></svg>
  );
  if (id === "proof") return (
    <svg {...svg} strokeWidth={sw}><path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z" fill={fill} /><path d="M9 12l2.2 2.2L15.5 10" style={active ? CUT : undefined} /></svg>
  );
  if (id === "lab") return (
    <svg {...svg} strokeWidth={sw}><path d="M9 3h6M10 3v6l-5 10a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5-10V3" fill={fill} /><path d="M7.5 15h9" style={active ? CUT : undefined} /></svg>
  );
  if (id === "trade") return (
    <svg {...svg} strokeWidth={active ? 2.4 : sw}><path d="M8 18V6m0 0L4.5 9.5M8 6l3.5 3.5M16 6v12m0 0l-3.5-3.5M16 18l3.5-3.5" /></svg>
  );
  return (
    <svg {...svg} strokeWidth={sw}><rect x="4" y="4" width="6" height="6" rx="1.5" fill={fill} /><rect x="14" y="4" width="6" height="6" rx="1.5" fill={fill} /><rect x="4" y="14" width="6" height="6" rx="1.5" fill={fill} /><rect x="14" y="14" width="6" height="6" rx="1.5" fill={fill} /></svg>
  );
}

export default function PhoneBottomNav() {
  const { isMobile: docked } = useScreen(); // the header's own switch, so the two can't disagree
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const hidden = useBottomNavHidden(docked);
  const { phoneDrawer } = useOrderlyConfig();
  if (!docked || hidden) return null;
  const active = activeTabFor(pathname);

  const tap = (id: string, href: string | null) => {
    if (id === "menu") { openNavDrawer(phoneDrawer); return; }
    if (active === id) {
      // Re-tapping the active tab scrolls to the top. The page (document) is the scroller on phones (index.css).
      const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
      return;
    }
    navigate(id === "trade" ? tradeHref(getSymbol(), firstDesk()) : (href as string));
  };

  return (<>
    <div className="nx-bottom-fade" aria-hidden="true" />
    <nav className="nx-bottom-nav" aria-label="Primary">
      <div className="nx-bottom-nav-row">
        {NAV_ITEMS.map((it) => {
          const on = active === it.id;
          return (
            <button key={it.id} type="button" className="nx-bn-item" data-active={on ? "true" : "false"}
              aria-label={it.label} aria-current={on ? "page" : undefined} aria-haspopup={it.id === "menu" ? "dialog" : undefined} onClick={() => tap(it.id, it.href)}>
              <span className="nx-bn-glyph"><Glyph id={it.id} active={on} /></span>
              <span className="nx-bn-label">{it.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  </>);
}
