import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import NexusPageHeader from "@/components/NexusPageHeader";
import { PointSystemPage } from "@orderly.network/trading-points";
import { getSymbol } from "@/utils/storage";
import { useNavigate } from "react-router-dom";
import { RouteOption } from "@orderly.network/types";

export default function PointsIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Points");
  const navigate = useNavigate();

  const onRouteChange = (pathObject: RouteOption) => {
    const path = pathObject.href;
    if (!path) return;
    if (path === "/perp") {
      const symbol = getSymbol();
      navigate(`/perp/${symbol}`);
    } else if (path.startsWith("/")) {
      navigate(path);
    }
  };

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <NexusPageHeader eyebrow="Points · Rewards" title="Points" sub="Points you earn by trading. Your balance, rank, and earning history appear here once you connect and trade." />
      <PointSystemPage onRouteChange={onRouteChange} />
    </>
  );
}
