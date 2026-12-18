import { OverviewModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import PortfolioCalendar from "@/components/PortfolioCalendar";

export default function PortfolioIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Portfolio");

  return (
    <div className="oui-portfolio-page" style={{ width: "100%", overflowX: "clip" }}>
      {renderSEOTags(pageMeta, pageTitle)}
      <OverviewModule.OverviewPage />
      <PortfolioCalendar />
    </div>
  );
}

