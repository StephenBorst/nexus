// Your open positions on Simple, each with a one-tap Close: the whole position, at market, reduce only (borst 2026-12-23).
// Orderly's own position stream, in this browser only. Words and numbers: app/lib/simpleTrade.mjs. Green / red is the P&L and nothing else.
import { Fragment, Suspense, useCallback, useState } from "react";
import { useAccount, useAccountInfo, usePositionStream, useRwaSymbolsInfoStore, useSymbolsInfoStore, useWsStatus } from "@orderly.network/hooks";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { CoinLogo } from "@/components/CoinLogo";
import { Button } from "@/components/ui";
import { setTradeMode } from "@/hooks/useTradeMode";
import { useReportLines, type OnLines } from "@/hooks/useChartLines";
import { useTrailingStops } from "@/hooks/useTrailingStops";
import type { SimpleOrders } from "@/hooks/useSimpleOrders";
import type { FuturesRow } from "@/hooks/useLivePrices";
import { draftLines, positionLines } from "@/lib/chartLines.mjs";
import { liveFunding } from "@/lib/fundingLine.mjs";
import { marketFees } from "@/lib/marketFees.mjs";
import { positionCards, positionKey, positionsNote, STALE_POSITIONS } from "@/lib/simpleTrade.mjs";
import { TONE } from "./tone";
import { StopBox } from "./views";

const PILL = { borderRadius: 9999, background: undefined, border: undefined } as const;
const BOX = { sl: "stop", tp: "take profit", trail: "trailing stop" } as const;

export function SimplePositions({ symbol, ticks, live, onPick, orders, onLines }: { symbol: string; ticks: Record<string, number>; live: Record<string, FuturesRow>; onPick: (symbol: string) => void; orders: SimpleOrders; onLines: OnLines }) {
  const { state } = useAccount();
  const { address, status } = state as { address?: string; status?: number };
  const [{ rows }, , { isLoading }] = usePositionStream();
  const infos = useSymbolsInfoStore();
  const ws = String(useWsStatus());
  const funding = Object.fromEntries(((rows ?? []) as Array<{ symbol: string }>).map((r) => [r.symbol, liveFunding(live[r.symbol], infos?.[r.symbol], Date.now())]));
  const account = useAccountInfo().data, rwaMarkets = useRwaSymbolsInfoStore();
  const takerBps = Object.fromEntries(((rows ?? []) as Array<{ symbol: string }>).map((r) => [r.symbol, marketFees(account, r.symbol, rwaMarkets).taker]));
  const trails = useTrailingStops();
  const cards = positionCards(rows as object[] | null, { symbol, ticks, funding, takerBps, orders: trails });
  const [stopOn, setStopOn] = useState<{ key: string; start: string; exit: keyof typeof BOX } | null>(null); // one box at a time
  const [draft, setDraft] = useState<number | null>(null);
  const closeStop = useCallback(() => setStopOn(null), []);
  const rowOf = (key: string) => ((rows ?? []) as unknown as Array<{ symbol: string; position_qty: number; margin_mode?: string; mark_price: number }>).find((r) => positionKey(r) === key);
  const editing = stopOn ? rowOf(stopOn.key) : undefined;
  const close = (key: string) => {
    const row = rowOf(key);
    if (row) void orders.close(key, row, infos?.[row.symbol]);
  };
  const note = positionsNote({ status, loading: isLoading, rows, count: cards.length });
  useReportLines(note ? [] : [...positionLines(rows as object[] | null, symbol), ...(editing?.symbol === symbol ? draftLines({ [stopOn?.exit ?? "sl"]: draft }, editing.mark_price) : [])], onLines);
  if (!address) return null; // the header and the ticket already ask for a wallet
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
                  <dl style={{ flex: 1, minWidth: 0, display: "grid", gridTemplateColumns: "repeat(3, minmax(min-content, 1fr))", gap: 12, margin: 0 }}>
                    {p.facts.map((f) => (
                      <div key={f.label} style={{ minWidth: 0 }}>
                        <dt style={{ fontFamily: UI, fontSize: 11.5, color: C.text.fog }}>{f.label}</dt>
                        <dd style={{ margin: "2px 0 0", fontFamily: MONO, fontSize: 12.5, color: C.text.bright, whiteSpace: "nowrap" }}>{f.value}</dd>
                        {f.note && <dd style={{ margin: 0, fontFamily: MONO, fontSize: 10.5, color: C.text.fog }}>{f.note}</dd>}
                      </div>
                    ))}
                  </dl>
                  <Button size="sm" className="nx-hit nx-pill-dark" style={{ ...PILL, border: `1px solid ${C.neg}`, color: C.neg }} disabled={!!orders.acting[p.key]} aria-label={`Close the whole ${p.coin} ${p.side.toLowerCase()} at market`} onClick={() => close(p.key)}>
                    {orders.acting[p.key] ? "Closing…" : "Close"}
                  </Button>
                  </div>
                  <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.fog }}>{p.funding}</p>
                  {orders.errors[p.key] && <p role="alert" style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, lineHeight: 1.45, color: SIGNAL.watch }}>{orders.errors[p.key]}</p>}
                  {p.flag && <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: p.flag.level === "warn" ? C.warn : SIGNAL.watch }}>{p.flag.text}</p>}
                  {[p.profit?.line, p.stop?.line, p.trail?.line].map((l, i) => l && (
                    <p key={i} style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.fog }}>
                      {l.lead}{l.pnl && <>{l.pnl.lead}<span style={{ fontFamily: MONO, whiteSpace: "nowrap", color: TONE[l.pnl.tone] }}>{l.pnl.text}</span>{l.pnl.tail}</>}
                    </p>
                  ))}
                  {orders.notes[p.key] && <p role={orders.notes[p.key].tone === "ok" ? "status" : "alert"} style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, lineHeight: 1.45, color: orders.notes[p.key].tone === "ok" ? C.text.bright : SIGNAL.watch }}>{orders.notes[p.key].text}</p>}
                  {p.stop && p.profit && p.trail && (
                    <div className="nx-stop-row">
                      {([["sl", { ...p.stop, say: p.stop.label }], ["trail", { ...p.trail, pro: null, say: p.trail.line ? "Move the trailing stop" : "Set a trailing stop" }], ["tp", { ...p.profit, say: p.profit.line ? "Move the take profit" : "Set a take profit" }]] as const).map(([exit, x]) => {
                        const open = stopOn?.key === p.key && stopOn.exit === exit;
                        if (x.pro) return <button key={exit} type="button" className="nx-hit nx-ticket-link" onClick={() => { onPick(p.symbol); setTradeMode("pro", false); }} style={{ padding: 0, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: C.text.bright }}>{x.pro}</button>;
                        return (
                          <Fragment key={exit}>
                            <Button size="sm" className="nx-hit nx-pill-dark" style={PILL} aria-expanded={open} aria-label={`${open ? `Put away the ${BOX[exit]} box` : x.say}: ${p.coin} ${p.side.toLowerCase()}`} disabled={!!orders.acting[`${p.key}:stop`]}
                              onClick={() => { orders.clearNote(p.key); setStopOn(open ? null : { key: p.key, start: "", exit }); }}>{open ? "Never mind" : x.label}</Button>
                            {exit === "sl" && p.stop?.breakeven && !open && (
                              <Button size="sm" className="nx-hit nx-pill-dark" style={PILL} aria-label={`Stop at breakeven: ${p.coin} ${p.side.toLowerCase()}`} disabled={!!orders.acting[`${p.key}:stop`]} onClick={() => { orders.clearNote(p.key); setStopOn({ key: p.key, start: p.stop?.breakeven ?? "", exit }); }}>Breakeven</Button>
                            )}
                          </Fragment>
                        );
                      })}
                    </div>
                  )}
                  {editing && stopOn?.key === p.key && !(stopOn.exit === "tp" ? p.profit : stopOn.exit === "sl" ? p.stop : null)?.pro && (
                    <Suspense fallback={null}>
                      <StopBox key={`${p.key}:${p.side}:${stopOn.exit}:${stopOn.start}`} exit={stopOn.exit} row={editing} trails={trails} id={p.key} coin={p.coin} tick={ticks[p.symbol] ?? null} takerBps={takerBps[p.symbol] ?? null} start={stopOn.start} orders={orders} onDraft={setDraft} onDone={closeStop} />
                    </Suspense>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
    </section>
  );
}
