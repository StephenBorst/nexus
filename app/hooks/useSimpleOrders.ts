// Simple Trade's hands (borst 2026-12-23): every call that changes something at Orderly from Simple is in this file. Signed
// in this browser by the account's own Orderly key through the SDK's useMutation, as Pro does. What is sent, the order of
// the steps and every word live in app/lib/simpleTicket.mjs, tested; this file only connects them.
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useRefreshOrderCaches, useSymbolLeverage } from "@orderly.network/hooks";
import { MarginMode } from "@orderly.network/types";
import { toast } from "@orderly.network/ui";
import { actionError, closeRequest, outcomeLine, runOrder } from "@/lib/simpleTicket.mjs";
import { coinLabel } from "@/lib/ticker.mjs";
import { trackFunnel } from "@/lib/funnelClient.mjs";

type Reply = { success?: boolean; message?: string; data?: unknown };
type Call = (data?: unknown, params?: Record<string, string>) => Promise<Reply>;
export type Plan = Parameters<typeof runOrder>[0];
export type Line = { tone: string; text: string };
type StopIo = { read(): Promise<Reply>; place(b: object): Promise<Reply>; edit(b: object): Promise<Reply>; cancel(id: number, symbol: string): Promise<Reply>; wait(ms: number): Promise<void> };
type Position = { symbol: string; position_qty: number; margin_mode?: string };
type Cancel = { algo: boolean; id: number | string; symbol: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** After Orderly takes a Close or Cancel, the row leaves by itself; the button comes back if it hasn't by then. */
const SENT_HOLD_MS = 8_000;

export function useSimpleOrders(symbol: string) {
  const { update } = useSymbolLeverage(symbol);
  const [placeOrder] = useMutation("/v1/order", "POST");
  const [closeOrder] = useMutation("/v1/order", "POST");
  const [placeAlgo] = useMutation("/v1/algo/order", "POST");
  const [readOrders] = useMutation("/v1/orders", "GET");
  const [readAlgo] = useMutation("/v1/algo/orders", "GET");
  const [editAlgo] = useMutation("/v1/algo/order", "PUT");
  const refreshOrders = useRefreshOrderCaches();
  const [cancelOrder] = useMutation("/v1/order", "DELETE");
  const [cancelAlgo] = useMutation("/v1/algo/order", "DELETE");

  const [placing, setPlacing] = useState(false);
  const [line, setLine] = useState<Line | null>(null);
  const [acting, setActing] = useState<Record<string, true>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, Line>>({}); // what became of a position's stop or take profit
  const busy = useRef(false);                     // refs, not state: two taps in one frame both see the old state
  const inFlight = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  /** @returns true once Orderly has the order OR may have it (the form empties: sending it again takes typing it again), false when nothing was placed */
  const place = useCallback(async (plan: Plan, tick: number | null): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setPlacing(true);
    setLine(null);
    let out: Line, clear = true;
    try {
      const r = await runOrder(plan, {
        id: `nxs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        setLeverage: (leverage: number) => update({ leverage, symbol: plan.symbol, margin_mode: MarginMode.CROSS }) as Promise<Reply>,
        placeOrder: (b: object) => (placeOrder as Call)(b),
        placeAlgo: (b: object) => (placeAlgo as Call)(b),
        readOrders: () => (readOrders as Call)(undefined, { symbol: plan.symbol, size: "25" }),
        readAlgo: () => (readAlgo as Call)(undefined, { symbol: plan.symbol, algo_type: "BRACKET", size: "25" }),
        wait: sleep,
      });
      out = outcomeLine(r, tick);
      clear = r.kind === "filled" || r.kind === "placed" || r.kind === "unknown";
      if (r.kind === "filled" || r.kind === "placed") trackFunnel("first_order_submitted", "perp");
    } catch {
      out = { tone: "alarm", text: `Something broke while the ${coinLabel(plan.symbol)} order was being sent. Check Positions and Open orders before you place it again.` };
    }
    busy.current = false;
    if (mounted.current) { setPlacing(false); setLine(out); } else if (out.tone !== "ok") toast.error(out.text, { duration: 12_000 });
    return clear;
  }, [update, placeOrder, placeAlgo, readOrders, readAlgo]);

  const act = useCallback(async (key: string, what: "close" | "cancel", coin: string, send: () => Promise<Reply>): Promise<boolean> => {
    if (inFlight.current.has(key)) return false;
    inFlight.current.add(key);
    setActing((a) => ({ ...a, [key]: true }));
    setErrors((e) => { const next = { ...e }; delete next[key]; return next; });
    let error: string | null;
    try { error = actionError({ reply: await send(), error: null }, what, coin); } catch (e) { error = actionError({ reply: null, error: e }, what, coin); }
    const free = () => { inFlight.current.delete(key); if (mounted.current) setActing((a) => { const next = { ...a }; delete next[key]; return next; }); };
    if (error === null) { setTimeout(free, SENT_HOLD_MS); return true; }
    free();
    const text = error;
    if (mounted.current) setErrors((e) => ({ ...e, [key]: text })); else toast.error(text, { duration: 12_000 });
    return false;
  }, []);

  const close = useCallback((key: string, row: Position, info?: object) => {
    const body = closeRequest(row, info);
    return body ? act(key, "close", coinLabel(row.symbol), () => (closeOrder as Call)(body)) : Promise.resolve(false);
  }, [act, closeOrder]);
  const cancel = useCallback((key: string, c: Cancel) =>
    act(key, "cancel", coinLabel(c.symbol), () => ((c.algo ? cancelAlgo : cancelOrder) as Call)(undefined, { order_id: String(c.id), symbol: c.symbol })), [act, cancelAlgo, cancelOrder]);

  const clearNote = useCallback((key: string) => setNotes((n) => { if (!n[key]) return n; const next = { ...n }; delete next[key]; return next; }), []);
  /** Sets, moves or takes off the stop or take profit on an open position, one at a time a position. `run` = the steps (simpleStopRun.mjs, loaded with the box). @returns true = it is where you asked */
  const stop = useCallback(async (key: string, symbol: string, run: (io: StopIo) => Promise<Line>, name = "stop"): Promise<boolean> => {
    const id = `${key}:stop`;
    if (inFlight.current.has(id)) return false;
    inFlight.current.add(id);
    setActing((a) => ({ ...a, [id]: true }));
    clearNote(key);
    let out: Line;
    try {
      out = await run({
        read: () => (readAlgo as Call)(undefined, { symbol, status: "INCOMPLETE", size: "100" }),
        place: (b) => (placeAlgo as Call)(b),
        edit: (b) => (editAlgo as Call)(b),
        cancel: (order_id, s) => (cancelAlgo as Call)(undefined, { order_id: String(order_id), symbol: s }),
        wait: sleep,
      });
    } catch {
      out = { tone: "alarm", text: `Something broke while the ${coinLabel(symbol)} ${name} was being sent. Check Open orders before you try again.` };
    }
    void refreshOrders().catch(() => {}); // the card and Open orders re-read now, instead of whenever the stream says so
    inFlight.current.delete(id);
    if (mounted.current) {
      setActing((a) => { const next = { ...a }; delete next[id]; return next; });
      setNotes((n) => ({ ...n, [key]: out }));
      if (out.tone === "ok") setTimeout(() => setNotes((n) => { if (n[key] !== out) return n; const next = { ...n }; delete next[key]; return next; }), SENT_HOLD_MS);
    } else if (out.tone !== "ok") toast.error(out.text, { duration: 12_000 });
    return out.tone === "ok";
  }, [readAlgo, placeAlgo, editAlgo, cancelAlgo, clearNote, refreshOrders]);

  return { stop, notes, clearNote, place, placing, line, clearLine: useCallback(() => setLine(null), []), close, cancel, acting, errors };
}
export type SimpleOrders = ReturnType<typeof useSimpleOrders>;
