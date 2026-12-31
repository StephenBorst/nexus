// Where two or more different families hold the same side now (GET /signals/story `consensus`): each card is one tap to that
// market on the Trade page. The link carries the coin and nothing else: no side, no size. One height in every state.
import { simpleHref } from "@/lib/quickTicket.mjs";
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { C, UI } from "@/config/theme";
import { useStory } from "@/components/MarketStory";
import { AGREE_H } from "@/lib/labReserve.mjs";

export function Agreements({ isMobile }: { isMobile: boolean }) {
  const { story } = useStory();
  const items = story?.consensus.items ?? [];
  return (
    <div className={items.length > 1 && isMobile ? "nx-fade-edge" : undefined} style={{ height: AGREE_H, display: "flex", gap: 8, overflowX: "auto", overflowY: "hidden", alignItems: "stretch" }}>
      {items.map((a) => (
        <Link key={a.head} to={simpleHref(`PERP_${a.coin}_USDC`)} aria-label={`${a.head}, ${a.count}. ${a.detail} Open ${a.coin} on the Trade page.`} className="nx-obsidian"
          style={{ flex: isMobile ? items.length > 1 ? "0 0 286px" : "1 1 auto" : "1 1 0", minWidth: 0, boxSizing: "border-box", padding: "9px 12px", textDecoration: "none" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, fontFamily: UI, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: C.text.bright, whiteSpace: "nowrap" }}>
            <span>{a.head}</span><span style={{ fontWeight: 400, fontSize: 12, color: C.text.fog }}>{a.count}</span>
            <span style={{ marginLeft: "auto", fontSize: 12.5 }}>Trade {a.coin} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em" }} /></span>
          </div>
          <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "17px", color: C.text.fog, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{a.detail}</div>
        </Link>
      ))}
      {!items.length && (
        <div style={{ flex: 1, display: "flex", alignItems: "center", boxSizing: "border-box", padding: "0 12px", border: `1px dashed ${C.border}`, borderRadius: 8, fontFamily: UI, fontSize: 13, color: C.text.muted }}>{story ? story.consensus.none : story === null ? "Unread right now." : "Reading…"}</div>
      )}
    </div>
  );
}
