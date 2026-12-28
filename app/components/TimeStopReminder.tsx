// THE 168h TIME-STOP REMINDER (borst 2026-12-11, proposal #4; PR 4 of 4). Orderly has no time-based close: a bracket's
// call is graded at hour 168's close and the position stays open until the trader closes it. This strip says so from
// 24h before, on the Lab and the Trade page, only for a call that started on the Bracket Ticket AND an open Orderly
// position that is that call's (same market, side and entry), both read. Rules + words: app/lib/timeStopReminder.mjs
// (tested); this file formats nothing. A source that can't be read is one plain line, never a reminder. The close is
// the trader's own two taps: a reduce-only market order for exactly the open size (bracketExec closeOrder), or the
// market's Trade page. "Hide for 12 hours" is per device. Ink only (no green / red / amber: nothing here is P&L).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useMutation, usePositionStream, useWsStatus } from "@orderly.network/hooks";
import { C, UI, RADIUS } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { statusUrl, statusOk } from "@/lib/feedSources.mjs";
import { timeStopReminders, hideUntil, HIDE_KEY } from "@/lib/timeStopReminder.mjs";
import { closeOrder, closeResult } from "@/lib/bracketExec.mjs";
import { tradingOn } from "@/lib/simpleTrade.mjs";
import { SideWords } from "@/components/SideWords";

type Reply = { success?: boolean; message?: string };
type Reminder = { id: string; coin: string; side: string; symbol: string; phase: string; title: string; lines: string[]; qty: number; closeLabel: string; confirmLabel: string; tradeHref: string };
const EVERY_MS = 5 * 60_000;
const CLOCK_MS = 60_000;

function readHidden(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(HIDE_KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

export function TimeStopReminder() {
  const { state } = useAccount();
  const wallet = (state as { address?: string })?.address ?? null;
  const canTrade = tradingOn((state as { status?: number })?.status);
  const status = useFeed<unknown>(statusUrl(wallet), { everyMs: EVERY_MS, valid: statusOk }).data;
  const [{ rows }, , { isLoading }] = usePositionStream();
  const ws = String(useWsStatus());
  const [now, setNow] = useState(() => Date.now());
  const [hidden, setHidden] = useState<Record<string, number>>(readHidden);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [placeOrder] = useMutation("/v1/order", "POST");
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), CLOCK_MS); return () => window.clearInterval(id); }, []);
  useEffect(() => {
    if (!armed) return;
    const id = window.setTimeout(() => setArmed(null), 8000);
    return () => window.clearTimeout(id);
  }, [armed]);

  if (!wallet) return null;
  // positions count as read only while the account can trade AND Orderly's live connection is up (else they may be old)
  const positions = !canTrade || ws !== "connected" ? null : isLoading ? undefined : Array.isArray(rows) ? (rows as object[]) : null;
  const { reminders, notes } = timeStopReminders({ status, positions, now, hidden }) as { reminders: Reminder[]; notes: string[] };
  if (!reminders.length && !notes.length) return null;

  const hide = (id: string) => {
    const next = hideUntil(hidden, id, Date.now()) as Record<string, number>;
    setHidden(next);
    try { localStorage.setItem(HIDE_KEY, JSON.stringify(next)); } catch { /* private mode: hidden for this page only */ }
  };
  async function close(r: Reminder) {
    if (armed !== r.id) { setArmed(r.id); return; } // the first tap only arms it
    if (busy) return;
    setArmed(null);
    setBusy(r.id);
    let reply: Reply | null = null, error: unknown = null;
    try { reply = (await (placeOrder as (d: unknown) => Promise<Reply>)(closeOrder({ symbol: r.symbol, side: r.side === "long" ? "LONG" : "SHORT", qty: r.qty }))); } catch (e) { error = e; }
    setDone((d) => ({ ...d, [r.id]: closeResult(reply, error, { coin: r.coin, qty: r.qty }) as string }));
    setBusy(null);
  }

  const btn = (strong: boolean): React.CSSProperties => ({
    minHeight: 40, padding: "8px 12px", borderRadius: RADIUS.md, fontFamily: UI, fontSize: 13, fontWeight: strong ? 700 : 600, cursor: "pointer",
    background: strong ? C.accent : "transparent", color: strong ? C.canvas : C.text.bright, border: `1px solid ${strong ? C.accent : C.borderStrong}`,
  });

  return (
    <section aria-label="Time-stop reminders" style={{ padding: "8px 14px", display: "grid", gap: 8 }}>
      {reminders.map((r) => (
        <div key={r.id} role={r.phase === "due" ? "alert" : "status"}
          style={{ padding: "10px 12px", borderRadius: RADIUS.md, background: C.inset, border: r.phase === "due" ? `2px solid ${C.text.bright}` : `1px solid ${C.borderStrong}` }}>
          <div style={{ fontFamily: UI, fontSize: 14, fontWeight: 800, lineHeight: 1.4, color: C.text.bright }}><SideWords text={r.title} /></div>
          {r.lines.map((l) => <div key={l} style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog, marginTop: 4 }}><SideWords text={l} /></div>)}
          {done[r.id] ? (
            <div role="status" style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, lineHeight: 1.5, color: C.text.bright, marginTop: 8 }}>{done[r.id]}</div>
          ) : (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <button type="button" onClick={() => close(r)} disabled={busy === r.id} style={{ ...btn(true), flex: "1 1 180px" }}>
                <SideWords text={busy === r.id ? "Closing…" : armed === r.id ? r.confirmLabel : r.closeLabel} />
              </button>
              <Link to={r.tradeHref} style={{ ...btn(false), flex: "1 1 120px", textAlign: "center", textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                Open {r.coin} on Trade
              </Link>
              <button type="button" onClick={() => hide(r.id)} style={{ ...btn(false), color: C.text.muted }}>Hide for 12 hours</button>
            </div>
          )}
        </div>
      ))}
      {notes.map((n) => (
        <div key={n} role="status" style={{ padding: "8px 12px", borderRadius: RADIUS.md, border: `1px solid ${C.border}`, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog }}><SideWords text={n} /></div>
      ))}
    </section>
  );
}

export default TimeStopReminder;
