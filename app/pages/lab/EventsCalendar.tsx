// CALENDAR (Lab home lens, 2026-11-15): what is scheduled to move the tape, by day, in the viewer's time zone. US macro
// releases (FRED's release calendar + BLS / BEA / FRED values, ForexFactory for forecasts and gaps) and dated world-event markets (Polymarket, via the Catalysts board) from
// GET /intel/calendar (5-min cache); rules app/lib/eventsCalendar.mjs (tested). Scheduled facts, never a direction.
// What printed (borst 2026-12-23) sits in its own right-hand slot: "actual pending" from the release's minute on the page's
// own clock, then the publisher's figure in mono ink (never green / red: a print isn't money). The board is read once, and
// again every minute only while a pending row is on screen.
import { Fragment, useEffect, useState } from "react";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { untilWords, eventParts, actualSlot, anyPending, dayLabel, CALENDAR_NOTE } from "@/lib/eventsCalendar.mjs";

const AGENT_API = "https://og.nexustradinglabs.com";
type Ev = { kind: "MACRO" | "MARKET"; at: number; title: string; impact?: string; forecast?: string | null; previous?: string | null; actual?: string; actualUnread?: boolean; yesPct?: number | null; coins?: string[] };
type Slot = { state: "read" | "pending" | "unread"; value: string } | null;
type Board = { events: Ev[]; unread: string[]; macroStale?: boolean; macroAt?: number | null };
const URL_ = `${AGENT_API}/intel/calendar`;
const UNREAD_WORDS: Record<string, string> = {
  macro: "US macro releases", markets: "world-event markets", fred: "FRED release dates", bls: "BLS previous values",
  bea: "BEA previous values", fed: "the Fed’s FOMC calendar", forexfactory: "ForexFactory forecasts",
};

export function EventsCalendar() {
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    sharedJson(URL_)
      .then((j) => { if (alive) { if (Array.isArray(j?.events)) setBoard(j as Board); else setFailed(true); } })
      .catch(() => { if (alive) setFailed(true); });
    const iv = setInterval(() => setNow(Date.now()), 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  // Re-read only while a row waits on its actual; a failed re-read keeps the board on screen and tries again next minute.
  const pending = !!board && anyPending(board.events, now);
  useEffect(() => {
    if (!pending) return;
    let alive = true;
    const iv = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      sharedJson(URL_).then((j) => { if (alive && Array.isArray(j?.events)) setBoard(j as Board); }).catch(() => {});
    }, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, [pending]);

  if (failed) return <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, padding: "8px 0" }}>The calendar is unread right now.</div>;
  if (!board) return <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted, padding: "8px 0" }}>Reading the calendar…</div>;

  const days: Array<{ label: string; rows: Ev[] }> = [];
  for (const e of board.events) {
    const label = dayLabel(e.at, now);
    const last = days[days.length - 1];
    if (last && last.label === label) last.rows.push(e); else days.push({ label, rows: [e] });
  }
  const unread = board.unread.map((u) => UNREAD_WORDS[u] ?? u);
  const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  return (
    <div>
      {(unread.length > 0 || board.macroStale) && (
        <div style={{ fontFamily: UI, fontSize: 12.5, color: SIGNAL.watch, marginBottom: 8, lineHeight: 1.5 }}>
          {unread.length ? `Unread right now: ${unread.join(", ")}. ` : ""}{board.macroStale ? `Macro times are from the last good read, ${board.macroAt ? untilWords(board.macroAt, now).replace(/^out /, "") : "earlier"}. The feed is busy; we retry hourly.` : ""}
        </div>
      )}
      {days.length === 0 && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, padding: "8px 0" }}>Nothing scheduled in the sources read.</div>}
      {days.map((d) => (
        <div key={d.label} style={{ marginBottom: 10, border: `1px solid ${C.border}`, borderRadius: 18, padding: isMobile ? "4px 12px" : "4px 16px" }}>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.muted, padding: "8px 0 4px" }}>{d.label}</div>
          {d.rows.map((e, i) => {
            const past = e.at <= now;
            const high = e.kind === "MACRO" && e.impact === "High";
            const slot = actualSlot(e, now) as Slot;
            const dim = past && slot?.state !== "read" ? 0.6 : 1; // a past row lifts once its actual lands; the slot never dims
            const parts = [...eventParts(e), ...(isMobile ? [untilWords(e.at, now)] : [])];
            return (
              <div key={`${e.at}-${i}`} style={{ display: "grid", gridTemplateColumns: isMobile ? `46px minmax(0, 1fr)${slot ? " auto" : ""}` : "64px minmax(0, 1fr) 110px", gap: isMobile ? 8 : 12, padding: "8px 0", borderTop: `1px solid ${C.border}` }}>
                <span style={{ fontFamily: MONO, fontSize: 12.5, color: C.text.fog, opacity: dim }}>{e.kind === "MARKET" ? "close" : time(e.at)}</span>
                <div style={{ minWidth: 0, opacity: dim }}>
                  <div style={{ fontFamily: UI, fontSize: 13.5, fontWeight: high ? 700 : 500, color: C.text.bright, lineHeight: 1.4 }}>
                    {e.kind === "MACRO" ? <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: high ? C.text.bright : C.text.muted, marginRight: 6 }}>US</span> : null}
                    {e.title}
                  </div>
                  <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, marginTop: 2, lineHeight: 1.45 }}>
                    {parts.map((p, k) => <Fragment key={k}><span style={{ display: "inline-block" }}>{p}{k < parts.length - 1 ? " ·" : ""}</span>{" "}</Fragment>)}
                  </div>
                </div>
                {(slot || !isMobile) && (
                  <div style={{ textAlign: "right", whiteSpace: "nowrap", lineHeight: 1.4 }}>
                    {slot && <ActualSlot actual={slot} stacked={isMobile} />}
                    {!isMobile && <div style={{ fontFamily: MONO, fontSize: 12, color: past ? C.text.muted : C.text.fog, opacity: dim }}>{untilWords(e.at, now)}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, lineHeight: 1.5, marginTop: 8 }}>{CALENDAR_NOTE}</div>
    </div>
  );
}

/** "actual 0.3%" (the figure in bright mono) or "actual pending" / "actual unread" in muted ink; two short lines on a phone. */
function ActualSlot({ actual, stacked }: { actual: NonNullable<Slot>; stacked: boolean }) {
  const read = actual.state === "read";
  return (
    <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>
      <span style={{ display: stacked ? "block" : "inline" }}>actual</span>{" "}
      <span style={read ? { fontSize: 14, fontWeight: 600, color: C.text.bright } : undefined}>{actual.value}</span>
    </div>
  );
}

export default EventsCalendar;
