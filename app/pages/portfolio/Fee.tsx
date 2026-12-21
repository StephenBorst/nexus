import { FeeTierModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function PortfolioFee() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Fee");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Portfolio · Fees" title="Fees" sub="Your fee tier and rates. Rates depend on your account volume and show once your account is read." backHref="/portfolio" backLabel="Portfolio" />
      <FeeTierModule.FeeTierPage dataAdapter={() => ({
        columns: [],
        dataSource: [],
      })} />
    </>
  );
}

