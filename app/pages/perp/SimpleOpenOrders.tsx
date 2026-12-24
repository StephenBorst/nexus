// Your open orders on Simple, one line each with a one-tap Cancel (borst 2026-12-23, PR 2). Orderly's own order stream, in
// this browser only. Words and numbers: app/lib/openOrders.mjs.
import { useAccount, useOrderStream } from "@orderly.network/hooks";
import { OrderStatus } from "@orderly.network/types";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { Button } from "@/components/ui";
import { useReportLines, type OnLines } from "@/hooks/useChartLines";
import type { FuturesRow } from "@/hooks/useLivePrices";
import type { SimpleOrders } from "@/hooks/useSimpleOrders";
import { orderCards, orderLines, ordersNote } from "@/lib/openOrders.mjs";
import { tradingOn } from "@/lib/simpleTrade.mjs";

type Props = { symbol: string; ticks: Record<string, number>; live: Record<string, FuturesRow>; orders: SimpleOrders; onLines: OnLines };
export function SimpleOpenOrders(props: Props) {
  const { state } = useAccount();
  return tradingOn((state as { status?: number }).status) ? <List {...props} /> : null;
}

function List({ symbol, ticks, live, orders, onLines }: Props) {
  const [rows, { isLoading, error, refresh }] = useOrderStream({ status: OrderStatus.INCOMPLETE, size: 100 });
  const cards = orderCards(rows as object[] | null, { symbol, ticks, live });
  const note = ordersNote({ loading: isLoading, failed: !!error, rows, count: cards.length });
  useReportLines(note ? [] : orderLines(rows as object[] | null, symbol, live[symbol]?.mark_price), onLines);
  return (
    <section aria-label="Your open orders" style={{ marginTop: 18 }}>
      <h2 style={{ margin: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>Open orders{!note && <span style={{ color: C.text.fog, fontWeight: 500 }}> · {cards.length}</span>}</h2>
      {note
        ? <p role="status" style={{ margin: "8px 0 0", fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>{note}</p>
        : cards.map((o) => (
          <div key={o.key} className="nx-order-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}>{o.coin} <span style={{ fontWeight: 500, color: C.text.fog }}>{o.title}</span></div>
              <div style={{ marginTop: 2, fontFamily: MONO, fontSize: 12, lineHeight: 1.45, color: C.text.fog, overflowWrap: "anywhere" }}>{o.detail}</div>
              {orders.errors[o.key] && <div role="alert" style={{ marginTop: 4, fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: SIGNAL.watch }}>{orders.errors[o.key]}</div>}
            </div>
            <Button size="sm" className="nx-hit" disabled={!!orders.acting[o.key]} aria-label={`Cancel ${o.coin} ${o.title}`} onClick={() => { void orders.cancel(o.key, o.cancel).then((ok) => { if (ok) refresh(); }); }}>
              {orders.acting[o.key] ? "Cancelling…" : "Cancel"}
            </Button>
          </div>
        ))}
    </section>
  );
}
