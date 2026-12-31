// MACRO (borst 2026-12-31): the Lab's one board for what is scheduled and what the crowd expects. US releases (GET
// /intel/calendar) and dated world events (Polymarket, GET /intel/catalysts-board) in one list by day, in the viewer's time
// zone, an event on both feeds once; then the price bets; then one line to Q Signals. Rules app/lib/macroBoard.mjs +
// eventsCalendar.mjs (tested). Trade opens the ticket with no side picked.
// What printed (borst 2026-12-23) sits in its own right-hand slot: "actual pending" from the release's minute on the page's
// own clock, then the publisher's figure in mono ink (never green / red: a print isn't money).
import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight as LxArrowRight } from "lucide-react";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { useIsMobile } from "./useIsMobile";
import { ForecastDivergence } from "./ForecastDivergence";
import { CALENDAR_COPY, CALENDAR_URL, CATALYSTS_COPY, CATALYSTS_URL, calendarOk, catalystsOk, catalystsStamp } from "@/lib/feedSources.mjs";
import { untilWords, eventParts, actualSlot, anyPending, dayLabel, CALENDAR_NOTE } from "@/lib/eventsCalendar.mjs";
import { macroRows, macroUnread, TOUCH_NOTE } from "@/lib/macroBoard.mjs";
import { fmtUsdCompact } from "@/lib/intelTape.mjs";
import { macroTradeHref } from "@/lib/tradeHandoff.mjs";

type Row = { kind: "MACRO" | "MARKET"; at: number; title: string; impact?: string; forecast?: string | null; previous?: string | null; actual?: string; actualUnread?: boolean; yesPct?: number | null; volumeUsd?: number | null; markets?: { coin: string; symbol: string }[] };
type Slot = { state: "read" | "pending" | "unread"; value: string } | null;
type Calendar = { events: Row[]; unread?: string[]; macroStale?: boolean; macroAt?: number | null };
const UNREAD_WORDS: Record<string, string> = {
  macro: "US macro releases", markets: "world-event markets", fred: "FRED release dates", bls: "BLS previous values",
  bea: "BEA previous values", fed: "the Fed’s FOMC calendar", forexfactory: "ForexFactory forecasts",
};
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fullDate = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function MacroBoard({ onOpenQ }: { onOpenQ: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(iv); }, []);
  // Every minute only while a row waits on its actual, else every five.
  const [waiting, setWaiting] = useState(false);
  const cal = useFeed<Calendar>(CALENDAR_URL, { everyMs: waiting ? 60_000 : 300_000, copyKey: CALENDAR_COPY, valid: calendarOk }).data;
  const cat = useFeed<{ catalysts: unknown[] }>(CATALYSTS_URL, { everyMs: 300_000, copyKey: CATALYSTS_COPY, valid: catalystsOk, stamp: catalystsStamp }).data;
  const pending = anyPending(cal?.events, now);
  useEffect(() => { setWaiting(pending); }, [pending]);

  const { soon, later } = macroRows(cal, cat, now) as { soon: Row[]; later: Row[] };
  const days: { label: string; rows: Row[] }[] = [];
  for (const e of soon) {
    const label = dayLabel(e.at, now);
    const last = days[days.length - 1];
    if (last?.label === label) last.rows.push(e); else days.push({ label, rows: [e] });
  }
  if (later.length) days.push({ label: "Later", rows: later });
  const unread = macroUnread(cal, cat).map((u: string) => UNREAD_WORDS[u] ?? u);
  const reading = cal === undefined || cat === undefined;

  return (
    <div>
      {(unread.length > 0 || cal?.macroStale) && (
        <div role="status" style={{ fontFamily: UI, fontSize: 12.5, color: SIGNAL.watch, marginBottom: 8, lineHeight: 1.5 }}>
          {unread.length ? `Unread right now: ${unread.join(", ")}. ` : ""}{cal?.macroStale ? `Macro times are from the last good read, ${cal.macroAt ? untilWords(cal.macroAt, now).replace(/^out /, "") : "earlier"}. The feed is busy; we retry hourly.` : ""}
        </div>
      )}
      {days.length === 0 && (reading || unread.length === 0) && <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, padding: "8px 0" }}>{reading ? "Reading the calendar…" : "Nothing scheduled in the sources read."}</div>}
      {days.map((d) => (
        <section key={d.label} aria-label={d.label} style={{ marginBottom: 10, border: `1px solid ${C.border}`, borderRadius: 18, padding: "4px 14px" }}>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.fog, padding: "8px 0 4px" }}>{d.label}</div>
          {d.rows.map((e) => <EventRow key={`${e.at}-${e.title}`} e={e} now={now} later={d.label === "Later"} />)}
        </section>
      ))}

      <h3 style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: C.text.bright, margin: "22px 0 8px" }}>Price bets</h3>
      <ForecastDivergence now={now} />

      <button type="button" onClick={onOpenQ} className="nx-text-action"
        style={{ display: "block", width: "100%", minHeight: 44, textAlign: "left", fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog, background: "none", border: "none", padding: "10px 0", marginTop: 8, cursor: "pointer" }}>
        Q Signals: Quotient’s fair value against the market. PRO, paid per pull. <LxArrowRight size="1.05em" aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em" }} />
      </button>
      <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, lineHeight: 1.5, marginTop: 4 }}>{TOUCH_NOTE} {CALENDAR_NOTE}</div>
    </div>
  );
}

function EventRow({ e, now, later }: { e: Row; now: number; later: boolean }) {
  const isMobile = useIsMobile();
  const macro = e.kind === "MACRO";
  const high = macro && e.impact === "High";
  const slot = actualSlot(e, now) as Slot;
  const dim = e.at <= now && slot?.state !== "read" ? 0.6 : 1; // a past row lifts once its actual lands; the slot never dims
  const parts: string[] = macro ? eventParts(e)
    : [`closes ${later ? fullDate(e.at) : time(e.at)}`, ...(e.volumeUsd ? [`${fmtUsdCompact(e.volumeUsd)} traded`] : [])];
  if (!later) parts.push(untilWords(e.at, now));
  return (
    <div style={{ display: "grid", gridTemplateColumns: `${macro ? (isMobile ? "46px " : "56px ") : ""}minmax(0, 1fr) auto`, gap: isMobile ? 8 : 12, padding: "10px 0", borderTop: `1px solid ${C.border}` }}>
      {macro && <span style={{ fontFamily: MONO, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog, opacity: dim }}>{time(e.at)}</span>}
      <div style={{ minWidth: 0, opacity: dim }}>
        <div style={{ fontFamily: UI, fontSize: 13.5, fontWeight: high ? 700 : 500, color: C.text.bright, lineHeight: 1.4 }}>
          {macro ? <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: high ? C.text.bright : C.text.fog, marginRight: 6 }}>US</span> : null}
          {e.title}
        </div>
        <div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, marginTop: 2, lineHeight: 1.45 }}>
          {parts.map((p, k) => <Fragment key={p}><span style={{ display: "inline-block" }}>{p}{k < parts.length - 1 ? " ·" : ""}</span>{" "}</Fragment>)}
        </div>
      </div>
      <div style={{ textAlign: "right", whiteSpace: "nowrap", lineHeight: 1.4 }}>
        {slot && <ActualSlot actual={slot} stacked={isMobile} />}
        {!macro && e.yesPct != null && (
          <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}><span style={{ fontSize: 14, fontWeight: 600, color: C.text.bright }}>{e.yesPct}%</span> yes</div>
        )}
      </div>
      {!macro && !!e.markets?.length && (
        <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>Trade</span>
          {e.markets.map((m) => (
            <Link key={m.symbol} to={macroTradeHref(m.symbol)} aria-label={`Trade ${m.coin}`} className="nx-pill-dark nx-hit"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 10px", borderRadius: 999, fontFamily: UI, fontSize: 12, fontWeight: 600, color: C.text.bright, textDecoration: "none", whiteSpace: "nowrap" }}>
              {m.coin} <LxArrowRight size="1.05em" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** "actual 0.3%" (the figure in bright mono) or "actual pending" / "actual unread" in muted ink; two short lines on a phone. */
function ActualSlot({ actual, stacked }: { actual: NonNullable<Slot>; stacked: boolean }) {
  const read = actual.state === "read";
  return (
    <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>
      <span style={{ display: stacked ? "block" : "inline" }}>actual</span>{" "}
      <span style={read ? { fontSize: 14, fontWeight: 600, color: C.text.bright } : undefined}>{actual.value}</span>
    </div>
  );
}

export default MacroBoard;
