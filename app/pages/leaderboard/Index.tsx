import { GeneralLeaderboardWidget } from "@orderly.network/trading-leaderboard";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function LeaderboardIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Leaderboard");

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Leaderboard · Traders" title="Leaderboard" sub="Top traders ranked by profit and volume. Rankings fill in from settled trades across Orderly markets." />
      <div className="oui-py-6 oui-px-4 lg:oui-px-6 xl:oui-pl-4 lx:oui-pr-6">
        <GeneralLeaderboardWidget />
      </div>
    </>
  );
}

