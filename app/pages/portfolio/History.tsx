import { getPageMeta } from "@/utils/seo";
import { generatePageTitle } from "@/utils/utils";
import { HistoryModule } from "@orderly.network/portfolio";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function PortfolioHistory() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("History");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Portfolio · History" title="History" sub="Past trades, funding, and transfers on your connected account, newest first." backHref="/portfolio" backLabel="Portfolio" />
      <div className={"history-page"}>
        <HistoryModule.HistoryPage />
      </div>
    </>
  );
}

