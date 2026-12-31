import { OverviewModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import PortfolioCalendar from "@/components/PortfolioCalendar";
import { C, UI } from "@/config/theme";

export default function PortfolioIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Portfolio");

  return (
    <div className="oui-portfolio-page" style={{ width: "100%", overflowX: "clip", overflowWrap: "anywhere" }}>
      {renderSEOTags(pageMeta, pageTitle)}
      <div className="nx-page-head" style={{ width: "100%", overflowX: "clip", overflowWrap: "anywhere", padding: "20px 20px 12px", boxSizing: "border-box" }}>
        <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: C.text.fog, marginBottom: 6 }}>
          Portfolio · Ledger
        </div>
        <h1 style={{ margin: 0, fontFamily: UI, fontSize: "clamp(26px, 3.2vw, 36px)", fontWeight: 600, color: C.text.bright, letterSpacing: "-0.02em", lineHeight: 1.15 }}>
          Account Overview
        </h1>
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, lineHeight: 1.5, marginTop: 6 }}>
          Collateral balance, open positions, and settlement history across your connected account.
        </div>
      </div>
      <OverviewModule.OverviewPage />
      <PortfolioCalendar />
    </div>
  );
}
