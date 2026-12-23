// Your open positions on Simple, each with a one-tap Close: the whole position, at market, reduce only (borst 2026-12-23).
// Orderly's own position stream, in this browser only. Words and numbers: app/lib/simpleTrade.mjs. Green / red is the P&L and nothing else.
import { useAccount, usePositionStream, useSymbolsInfoStore, useWsStatus } from "@orderly.network/hooks";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { CoinLogo } from "@/components/CoinLogo";
import { Button } from "@/components/ui";
import { setTradeMode } from "@/hooks/useTradeMode";
import { useReportLines, type OnLines } from "@/hooks/useChartLines";
import type { SimpleOrders } from "@/hooks/useSimpleOrders";
import type { FuturesRow } from "@/hooks/useLivePrices";
import { positionLines } from "@/lib/chartLines.mjs";
import { liveFunding } from "@/lib/fundingLine.mjs";
import { positionCards, positionKey, positionsNote, STALE_POSITIONS } from "@/lib/simpleTrade.mjs";
import { TONE } from "./tone";

export function SimplePositions({ symbol, ticks, live, onPick, orders, onLines }: { symbol: string; ticks: Record<string, number>; live: Record<string, FuturesRow>; onPick: (symbol: string) => void; orders: SimpleOrders; onLines: OnLines }) {
  const { state } = useAccount();
  const { address, status } = state as { address?: string; status?: number };
  const [{ rows }, , { isLoading }] = usePositionStream();
  const infos = useSymbolsInfoStore();
  const ws = String(useWsStatus());
  const funding = Object.fromEntries(((rows ?? []) as Array<{ symbol: string }>).map((r) => [r.symbol, liveFunding(live[r.symbol], infos?.[r.symbol], Date.now())]));
  const cards = positionCards(rows as object[] | null, { symbol, ticks, funding });
  const close = (key: string) => {
    const row = ((rows ?? []) as unknown as Array<{ symbol: string; position_qty: number; margin_mode?: string }>).find((r) => positionKey(r) === key);
    if (row) void orders.close(key, row, infos?.[row.symbol]);
  };
  const note = positionsNote({ address, status, loading: isLoading, rows, count: cards.length });
  useReportLines(note ? [] : positionLines(rows as object[] | null, symbol), onLines);
  return (
    <section aria-label="Your positions" style={{ minHeight: 112 }}>
      <h2 style={{ margin: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>Positions{!note && cards.length > 0 ? <span style={{ color: C.text.fog, fontWeight: 500 }}> · {cards.length}</span> : null}</h2>
      {note
        ? <p role="status" style={{ margin: "8px 0 0", fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>{note}</p>
        : (
          <>
            {ws !== "connected" && <p role="status" style={{ margin: "8px 0 0", fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: SIGNAL.watch }}>{STALE_POSITIONS}</p>}
            <div className="nx-position-cards">
              {cards.map((p) => (
                <article key={p.key} aria-label={`${p.coin} ${p.side}`} className="nx-obsidian" style={{ padding: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button type="button" onClick={() => onPick(p.symbol)} aria-label={`Show the ${p.coin} chart`} className="nx-hit"
                      style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>
                      <CoinLogo coin={p.coin} size={18} />{p.coin}
                    </button>
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, whiteSpace: "nowrap" }}>{p.side} {p.terms}</span>
                    <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", color: TONE[p.pnlTone] }}>
                      {p.pnl}{p.pnlPct && <span style={{ fontSize: 12, fontWeight: 500 }}> {p.pnlPct}</span>}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                  <dl style={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, margin: 0 }}>
                    {p.facts.map((f) => (
                      <div key={f.label} style={{ minWidth: 0 }}>
                        <dt style={{ fontFamily: UI, fontSize: 11.5, color: C.text.fog }}>{f.label}</dt>
                        <dd style={{ margin: "2px 0 0", fontFamily: MONO, fontSize: 12.5, color: C.text.bright, overflowWrap: "anywhere" }}>{f.value}</dd>
                        {f.note && <dd style={{ margin: 0, fontFamily: MONO, fontSize: 10.5, color: C.text.fog, overflowWrap: "anywhere" }}>{f.note}</dd>}
                      </div>
                    ))}
                  </dl>
                  <Button size="sm" className="nx-hit" disabled={!!orders.acting[p.key]} aria-label={`Close the whole ${p.coin} ${p.side.toLowerCase()} at market`} onClick={() => close(p.key)}>
                    {orders.acting[p.key] ? "Closing…" : "Close"}
                  </Button>
                  </div>
                  <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.fog }}>{p.funding}</p>
                  {orders.errors[p.key] && <p role="alert" style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, lineHeight: 1.45, color: SIGNAL.watch }}>{orders.errors[p.key]}</p>}
                  {p.flag && <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: p.flag.level === "warn" ? C.warn : SIGNAL.watch }}>{p.flag.text}</p>}
                  {/* a stop on a position that is already open is Pro's to place: its page, on this coin */}
                  {p.noStop && (
                    <button type="button" className="nx-hit nx-ticket-link" onClick={() => { onPick(p.symbol); setTradeMode("pro", false); }}
                      style={{ marginTop: 4, padding: 0, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: C.text.bright }}>Set a stop in Pro →</button>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
    </section>
  );
}
