// ── Thesis → Spot express (Flash exec lives on the Spot terminal now, not the thesis) ─────
// Two honest touches on a thesis card:
//   1. On a SHORT fade, one line — a Flash spot BUY would be wrong-way, so a short expresses
//      on the Orderly perp book. (We never mount a buy-to-short button.)
//   2. "Express on Spot →" opens /token/{SYM}?venue=spot with the side prefilled — LONG→Buy,
//      SHORT→Sell — where the Spot terminal offers spanDEX / Flash / the Uniswap deep-link.
//      The link wears the side it opens: Buy green, Sell red (it used to be green on both).
// (Kept the export name for the existing thesis-card mount; it is no longer a bracket button.)
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";

const bareOf = (s: string) => s.replace(/^PERP_/, "").replace(/_USDC$/, "").toUpperCase();

export function FlashBracketButton({ symbol, direction, stopLoss, takeProfit1 }: { symbol: string; direction: "LONG" | "SHORT"; stopLoss?: string; takeProfit1?: string }) {
  const navigate = useNavigate();
  const sym = bareOf(symbol);
  const spotSide = direction === "LONG" ? "buy" : "sell"; // never buy-to-short
  // A LONG carries its FROZEN R-dollar stop / TP1 into the Flash bracket (&sl=&tp=); a SHORT never
  // does — it expresses on the Orderly perp book, and Flash spot has no short/bracket to inherit.
  const rLevels = direction === "LONG"
    ? `${parseFloat(stopLoss || "") > 0 ? `&sl=${encodeURIComponent(stopLoss as string)}` : ""}${parseFloat(takeProfit1 || "") > 0 ? `&tp=${encodeURIComponent(takeProfit1 as string)}` : ""}`
    : "";
  const href = `/token/${encodeURIComponent(sym)}?venue=spot&side=${spotSide}${rLevels}`;
  const express = (
    <a href={href} onClick={(e) => { e.preventDefault(); navigate(href); }}
      title={`Open ${sym} on the Spot terminal with ${spotSide === "buy" ? "Buy" : "Sell"} prefilled (spanDEX / Flash / Uniswap).`}
      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, color: sideColor(spotSide), textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 36, padding: "6px 6px", whiteSpace: "nowrap" }}>
      Express on Spot <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
    </a>
  );
  if (direction !== "LONG") {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 9.5, color: "#71717a", display: "inline-flex", alignItems: "center", minHeight: 36, padding: "6px 4px", whiteSpace: "nowrap", lineHeight: 1.3 }}>
          Flash is spot-long — this fade is <SideWords text="SHORT" /> → Orderly
        </span>
        {express}
      </span>
    );
  }
  return express;
}
