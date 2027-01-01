import { GeneralLeaderboardWidget } from "@orderly.network/trading-leaderboard";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";

export default function LeaderboardIndex() {
  const pageMeta = getPageMeta("/leaderboard");

  return (
    <>
      {renderSEOTags(pageMeta)}
      <div className="nx-page">
      <NexusPageHeader eyebrow="Leaderboard · Traders" title="Leaderboard" sub="Top traders ranked by profit and volume. Rankings fill in from settled trades across Orderly markets." />
      <div className="nx-board-shell oui-py-6">
        <GeneralLeaderboardWidget />
      </div>
      </div>
    </>
  );
}

