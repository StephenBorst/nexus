// The stop box on a position card (borst 2026-12-23): one price, what it would leave, breakeven, one button. Two taps, one if
// Order confirmation is off in Pro; a tap on the card's Breakeven is the first of the two. Every number and word: app/lib/simpleStopRun.mjs.
import { useEffect, useId, useRef, useState } from "react";
import { useLocalStorage, useWsStatus } from "@orderly.network/hooks";
import { C, MONO, UI } from "@/config/theme";
import { Button } from "@/components/ui";
import type { SimpleOrders } from "@/hooks/useSimpleOrders";
import { accountFresh, feedTicks } from "@/lib/priceFeedWatch.mjs";
import { confirmStop, runStop, sameStop, stopBox, stopLine, STOP_HOW, type StopPlan } from "@/lib/simpleStopRun.mjs";
import { cleanNumber, CONFIRM_KEY, CONFIRM_TTL_MS, needsConfirm, tapResult, waitingFor } from "@/lib/simpleTicket.mjs";
import { decimalsOf } from "@/lib/tickPrice.mjs";
import { TONE } from "./tone";

const asStored = { parseJSON: (<T,>(v: string | null) => v as T) };
const quiet = { margin: 0, fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.fog } as const;

export default function StopBox({ row, id, coin, tick, takerBps, start, orders, onDraft, onDone }: {
  row: object; id: string; coin: string; tick: number | null; takerBps: number | null; start: string; orders: SimpleOrders; onDraft: (price: number | null) => void; onDone: () => void;
}) {
  const [text, setText] = useState(start);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 2_000); return () => window.clearInterval(t); }, []);
  const ws = String(useWsStatus());
  const [confirmRaw] = useLocalStorage<string>(CONFIRM_KEY, "true", asStored);
  const box = stopBox(row, {
    tick, takerBps, text,
    // the card is the position read; the mark and the account have to be live to act on it
    waiting: waitingFor({ priceAt: feedTicks.publicAt(), connected: ws === "connected", accountLive: accountFresh(now, feedTicks.privateAt()), heard: feedTicks.privateAt() > 0, holdingsRead: true, positionsRead: true, marginRead: true, now }),
  });
  const [armed, setArmed] = useState<{ plan: StopPlan; at: number } | null>(() => (start && box.plan ? { plan: box.plan, at: Date.now() } : null));
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(null), Math.max(0, armed.at + CONFIRM_TTL_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [armed]);
  const asking = armed && sameStop(armed.plan, box.plan) ? armed : null;
  const lapsed = !!armed && !asking;
  useEffect(() => { if (lapsed) setArmed(null); }, [lapsed]);
  useEffect(() => { onDraft(box.draft); }, [box.draft, onDraft]);
  useEffect(() => () => onDraft(null), [onDraft]);

  const root = useRef<HTMLDivElement>(null); // the button is the next tap: never under the fold or the bottom bar
  useEffect(() => { root.current?.querySelector(".nx-stop-cta")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  const field = useId(), busy = !!orders.acting[`${id}:stop`];
  const type = (v: string) => { setArmed(null); orders.clearNote(id); setText(v); };
  const go = async () => {
    if (!box.plan || busy) return;
    const tap = tapResult({ confirm: needsConfirm(confirmRaw), armedAt: asking?.at ?? null, now: Date.now() });
    if (tap === "ignore") return;
    if (tap === "arm") { orders.clearNote(id); setArmed({ plan: box.plan, at: Date.now() }); return; }
    const send = box.plan; // the same stop the button named, on the position as it is now
    setArmed(null);
    if (await orders.stop(id, send.symbol, async (io) => stopLine(await runStop(send, io), tick))) onDone();
  };
  return (
    <div ref={root} className="nx-stop-box">
      <div className="nx-ticket-field">
        <label htmlFor={field} style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog }}>Stop price</label>
        <span aria-hidden="true" style={{ fontFamily: MONO, fontSize: 16, color: C.text.fog }}>$</span>
        <input id={field} type="text" inputMode="decimal" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="0" value={text}
          onChange={(e) => type(cleanNumber(e.target.value, tick ? decimalsOf(tick) : 8))} style={{ fontFamily: MONO, color: C.text.bright }} />
        {box.breakeven?.text && <button type="button" className="nx-hit nx-ticket-link" onClick={() => type(box.breakeven?.text ?? "")} style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: C.text.fog }}>Breakeven</button>}
      </div>
      <p style={quiet}>
        {box.why ?? (box.preview ? <>Closes the whole position at about <span style={{ fontFamily: MONO, whiteSpace: "nowrap", color: TONE[box.preview.tone] }}>{box.preview.text}</span>{box.preview.tail}</> : STOP_HOW)}
        {box.breakeven?.note && <><br />{box.breakeven.note}</>}
      </p>
      <Button variant="primary" full className="nx-stop-cta" aria-label={`${coin}: ${asking ? confirmStop(asking.plan, tick) : box.label}`} disabled={busy || !box.ready} onClick={() => { void go(); }} style={{ minHeight: 44 }}>
        {busy ? "Sending…" : asking ? confirmStop(asking.plan, tick) : box.label}
      </Button>
    </div>
  );
}
