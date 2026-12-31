// The Trade page. Simple or Pro (app/lib/tradeMode.mjs), each its own chunk; Simple is what a new visitor opens on.
import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useParams } from "react-router-dom";
import { formatSymbol, generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import { setTradeMode, useTradeMode } from "@/hooks/useTradeMode";
import { wantsSimple } from "@/lib/quickTicket.mjs";
import { ProView, SimpleView } from "./views";

export default function PerpSymbol() {
  const symbol = useParams().symbol!;
  const mode = useTradeMode();
  // A Lab Trade link opens Simple for this visit; the device keeps the view they picked.
  const { search } = useLocation();
  useLayoutEffect(() => { if (wantsSimple(search)) setTradeMode("simple", false); }, [search]);
  // A switch starts at the top: Simple's cards sit far down its page, and the same spot in Pro is the middle of another page.
  const top = useRef<HTMLDivElement | null>(null), shown = useRef(mode);
  useEffect(() => {
    if (shown.current === mode) return;
    shown.current = mode;
    top.current?.scrollIntoView({ block: "start" });
  }, [mode]);
  return (
    <>
      {renderSEOTags(getPageMeta(`/perp/${symbol}`), generatePageTitle(formatSymbol(symbol)))}
      <h1 className="nx-sr-only">Trade {formatSymbol(symbol)}</h1>
      <div ref={top} style={{ scrollMarginTop: 200 }} />
      {/* its own boundary, a screen tall: a late view never blanks the header or lets the footer jump */}
      <Suspense fallback={<div role="status" aria-label="Loading the trade page" style={{ minHeight: "100vh" }} />}>
        {mode === "simple" ? <SimpleView symbol={symbol} /> : <ProView />}
      </Suspense>
    </>
  );
}
