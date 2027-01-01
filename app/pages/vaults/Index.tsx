import { VaultsPage as VaultsPageComponent } from "@orderly.network/vaults";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function VaultsIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Vaults");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <div className="nx-page">
      <NexusPageHeader eyebrow="Vaults · Strategies" title="Vaults" sub="Managed strategy vaults on Orderly. Deposit into a vault and its trades, returns, and fees show here." />
      <div className="nx-vaults-shell">
        <VaultsPageComponent />
      </div>
      </div>
    </>
  );
}

