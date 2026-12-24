// Perps | Spot, top right on both desks of the Trade tab (phones and tablets; app/lib/tradeDesk.mjs). At 1024px and up neither
// piece is drawn: the top bar has Trade and Spot side by side. TradeDeskFirst sets which desk the Trade tab opens on.
import { ArrowLeftRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { C, UI } from "@/config/theme";
import { getSymbol } from "@/utils/storage";
import { tradeHref } from "@/lib/bottomNavRules.mjs";
import { TRADE_DESKS, otherDesk } from "@/lib/tradeDesk.mjs";
import { setFirstDesk, useFirstDesk, type TradeDesk } from "@/hooks/useTradeDesk";

export function TradeDeskSwitch({ desk }: { desk: TradeDesk }) {
  const navigate = useNavigate();
  return (
    <div role="group" aria-label="Perps or Spot" className="nx-mode-switch nx-desk-switch">
      {TRADE_DESKS.map((d) => {
        const on = d.id === desk;
        return (
          <button key={d.id} type="button" aria-pressed={on} className="nx-hit" onClick={() => { if (!on) navigate(tradeHref(getSymbol(), d.id)); }}
            style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: on ? C.text.bright : C.text.fog }}>
            {d.label}
          </button>
        );
      })}
    </div>
  );
}

/** "Perps first" / "Spot first": one tap flips it, and it stays on this device. It never moves the page. */
export function TradeDeskFirst({ lead }: { lead?: string }) {
  const first = useFirstDesk();
  const { first: label } = TRADE_DESKS.find((d) => d.id === first)!, other = TRADE_DESKS.find((d) => d.id === otherDesk(first))!;
  return (
    <button type="button" className="nx-hit nx-desk-first" aria-label={`The Trade tab opens ${label}. Change to ${other.first}`} onClick={() => setFirstDesk(other.id as TradeDesk)}
      style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>
      {lead && <span>{lead}</span>}<span style={{ color: lead ? C.text.bright : undefined }}>{label}</span><ArrowLeftRight size={12} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
