import { SettingModule } from "@orderly.network/portfolio";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import TradingSessionsCard from "@/components/TradingSessionsCard";

export default function PortfolioSetting() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Setting");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <div className="nx-settings">
        <SettingModule.SettingPage />
      </div>
      <TradingSessionsCard />
    </>
  );
}

