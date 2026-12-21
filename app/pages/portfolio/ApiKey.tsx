import { APIManagerModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function PortfolioApiKey() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("API Key");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Portfolio · API Keys" title="API Keys" sub="Keys for trading your account by program. Create a key here and it appears in this list." backHref="/portfolio" backLabel="Portfolio" />
      <APIManagerModule.APIManagerPage />
    </>
  );
}

