// Simple Trade's market list: a sheet on a phone, a panel on a desktop. Loads on the first tap. Rows and order come from
// app/lib/simpleTrade.mjs (marketRows: Orderly's live rows, busiest first).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { C, MONO, UI } from "@/config/theme";
import { CoinLogo } from "@/components/CoinLogo";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useEscapeKey } from "@/utils/a11y";
import { marketRows } from "@/lib/simpleTrade.mjs";
import { TONE } from "./tone";

export default function MarketPicker({ symbol, ticks, onPick, onClose }: { symbol: string; ticks: Record<string, number>; onPick: (symbol: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const live = useLiveRows();
  const rows = marketRows(live, { query, ticks });
  const reading = Object.keys(live).length === 0;
  useEscapeKey(onClose);
  // focus goes to the sheet (not the search box: that would raise a phone's keyboard over the list) and back again
  const sheet = useRef<HTMLDivElement | null>(null);
  useEffect(() => { const back = document.activeElement as HTMLElement | null; sheet.current?.focus(); return () => back?.focus?.(); }, []);
  // <body>: a fixed box inside a transformed parent is pinned to that parent
  return createPortal(
    <>
      <div role="presentation" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.6)" }} />
      <div ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Pick a market" data-state="open" className="nx-obsidian nx-market-sheet" style={{ outline: "none" }}>
        <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: `1px solid ${C.border}` }}>
          <input aria-label="Search markets" placeholder="Search markets" value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && query.trim() && rows[0]) onPick(rows[0].symbol); }}
            autoComplete="off" autoCorrect="off" spellCheck={false}
            style={{ flex: 1, minWidth: 0, height: 44, padding: "0 12px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.inset, color: C.text.bright, fontFamily: UI, fontSize: 16 }} />
          <button type="button" onClick={onClose} style={{ minHeight: 44, padding: "0 10px", background: "none", border: "none", color: C.text.fog, fontFamily: UI, fontSize: 14, cursor: "pointer" }}>Close</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain" }}>
          {rows.map((r) => (
            <button key={r.symbol} type="button" onClick={() => onPick(r.symbol)} aria-current={r.symbol === symbol ? "true" : undefined} className="nx-market-row">
              <CoinLogo coin={r.coin} size={22} />
              <span style={{ flex: 1, minWidth: 0, textAlign: "left", fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.coin}</span>
              <span style={{ fontFamily: MONO, fontSize: 13, color: C.text.bright }}>{r.price}</span>
              <span style={{ width: 68, textAlign: "right", fontFamily: MONO, fontSize: 12, color: TONE[r.change.tone] }}>{r.change.text}</span>
            </button>
          ))}
          {!rows.length && <div role="status" style={{ padding: 20, fontFamily: UI, fontSize: 13, color: C.text.fog }}>{reading ? "Reading markets…" : "No market by that name."}</div>}
        </div>
      </div>
    </>, document.body);
}
