// Simple | Pro (app/lib/tradeMode.mjs). The same control in the same corner of both views. Ink only.
import { C, UI } from "@/config/theme";
import { TRADE_MODES } from "@/lib/tradeMode.mjs";
import { setTradeMode, useTradeMode, type TradeMode } from "@/hooks/useTradeMode";

export function TradeModeSwitch() {
  const mode = useTradeMode();
  return (
    <div role="group" aria-label="Trade view" className="nx-mode-switch">
      {TRADE_MODES.map((m) => {
        const on = m.id === mode;
        return (
          <button key={m.id} type="button" aria-pressed={on} className="nx-hit" onClick={() => setTradeMode(m.id as TradeMode)}
            style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: on ? C.text.bright : C.text.fog }}>
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
