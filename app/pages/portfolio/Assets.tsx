import { AssetsModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function PortfolioAssets() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Assets");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Portfolio · Assets" title="Assets" sub="Balances held on your connected account. Deposits and settlement proceeds show here." backHref="/portfolio" backLabel="Portfolio" />
      <AssetsModule.AssetsPage />
    </>
  );
}

