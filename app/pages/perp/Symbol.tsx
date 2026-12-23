// The Trade page. Simple or Pro (app/lib/tradeMode.mjs), each its own chunk; Pro is what a new visitor opens on.
import { Suspense } from "react";
import { useParams } from "react-router-dom";
import { formatSymbol, generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import { useTradeMode } from "@/hooks/useTradeMode";
import { ProView, SimpleView } from "./views";

export default function PerpSymbol() {
  const symbol = useParams().symbol!;
  const mode = useTradeMode();
  return (
    <>
      {renderSEOTags(getPageMeta(), generatePageTitle(formatSymbol(symbol)))}
      {/* its own boundary, a screen tall: a late view never blanks the header or lets the footer jump */}
      <Suspense fallback={<div role="status" aria-label="Loading the trade page" style={{ minHeight: "100vh" }} />}>
        {mode === "simple" ? <SimpleView symbol={symbol} /> : <ProView />}
      </Suspense>
    </>
  );
}
