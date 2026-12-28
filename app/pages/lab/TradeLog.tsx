// Trade Log tab — the day-by-day journal + the calendar. The calendar is the ONE shared month view
// (app/components/PnlCalendar.tsx, the same one /portfolio shows: Sun → Sat + a WEEK rollup); a tapped day
// opens TradeLogView below (also /portfolio's day view). Extracted from index.tsx.
// Rules (win = P&L > 0 everywhere, the month's own numbers, prices, search, hold time, the 500 cap) live in
// app/lib/tradeLog.mjs (tested). Green/red = P&L and the side of the trade (long green, short red).
import { useState, useMemo } from "react";
import type { DayGroup } from "./types";
import { cardStyle, labelStyle, navBtnStyle, inputStyle } from "./styles";
import { formatPnl } from "./helpers";
import { EmptyState } from "./components";
import { useIsMobile } from "./useIsMobile";
import { L as C, sideColor } from "@/config/theme";
import { bareTicker } from "@/utils/utils";
import { pressKey } from "@/utils/a11y";
import { PnlCalendarView, type YearMonth, type CalendarStatus } from "@/components/PnlCalendar";
import { listSummary, dayAmount, keyTime, toneOf, money } from "@/lib/pnlCalendar.mjs";
import { dayStats, dayPasses, matchesSearch, fmtPrice, holdText, coverageLine, wonLine } from "@/lib/tradeLog.mjs";

// One colour per tone (the calendar's inks): green / red only when a day or total moved; a $0 day is flat, in fog.
const TONE_INK: Record<string, string> = { pos: C.pos, neg: C.neg, flat: C.text.fog, none: C.text.bright };

// ─── Trade Log All View ───────────────────────────────────
export type LogView = "list" | "calendar";

export function TradeLogAllView({
  dayGroups,
  onDaySelect,
  notes,
  history,
  view,
  onViewChange,
}: {
  dayGroups: Record<string, DayGroup>;
  onDaySelect: (key: string, day: number) => void;
  notes: Record<string, string>;
  // The shared calendar's input: the same position_history rows dayGroups were built from, the read's state, and the
  // month on screen (kept by the Lab so Back from a day lands on the same month).
  history: { rows: unknown[] | undefined; status: CalendarStatus; error?: unknown; month: YearMonth; onMonthChange: (ym: YearMonth) => void };
  view: LogView;                  // kept by the Lab so Back from a day returns to the calendar, not the list
  onViewChange: (v: LogView) => void;
}) {
  const isMobile = useIsMobile();
  const [filter, setFilter] = useState<"all" | "wins" | "losses">("all");
  const [search, setSearch] = useState("");
  const setView = onViewChange;

  const sortedDays = useMemo(() =>
    Object.entries(dayGroups)
      .sort(([a], [b]) => keyTime(b) - keyTime(a)),
    [dayGroups]
  );

  // One win rule (P&L > 0): the filter used to keep a $0 day under WINS while WIN DAYS didn't count it.
  const filtered = useMemo(() => sortedDays.filter(([key, g]) => dayPasses(filter, g.pnl) && matchesSearch(key, g.tradeList, search)), [sortedDays, filter, search]);

  // The summary bar by THE shared rule (pnlCalendar.mjs daySummary): the calendar and /portfolio read the same one.
  const summary = useMemo(() => listSummary(dayGroups), [dayGroups]);
  const coverage = coverageLine(summary.totals.trades);

  const formatKey = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  };

  const viewToggle = (
   <>
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)", letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: 5 }}>Record</div>
      <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 24, fontWeight: 600, color: C.text.bright, lineHeight: 1.1, letterSpacing: "-0.02em" }}>The Trading Log</div>
    </div>
    <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
      {([
        { id: "list" as const, label: "▤ LIST" },
        { id: "calendar" as const, label: "▦ CALENDAR" },
      ]).map(({ id, label }) => (
        <button key={id} onClick={() => setView(id)} style={{
          ...navBtnStyle, fontSize: 10, padding: "5px 16px",
          color: view === id ? "#ededf0" : "#52525b",
          borderColor: view === id ? "#33333a" : "#232327",
          background: view === id ? "#181b20" : "transparent",
        }}>{label}</button>
      ))}
    </div>
   </>
  );

  if (view === "calendar") {
    return (
      <div>
        {viewToggle}
        <PnlCalendarView rows={history.rows} status={history.status} error={history.error} framed={false}
          month={history.month} onMonthChange={history.onMonthChange} onOpenDay={onDaySelect} />
      </div>
    );
  }

  if (sortedDays.length === 0) {
    return (
      <div>
        {viewToggle}
        <EmptyState message="no closed trades found" unlock="Connect the wallet you trade with. Your Orderly history loads automatically, no import step." />
      </div>
    );
  }

  return (
    <div>
      {viewToggle}
      {/* ── Summary bar ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, marginBottom: 16 }}>
        {summary.kpis.map(k => (
          <div key={k.id} style={cardStyle} title={k.title}>
            <div style={labelStyle}>{k.label.toUpperCase()}</div>
            <div style={{ fontSize: 20, fontWeight: "bold", fontFamily: "var(--nx-font-mono)", color: TONE_INK[k.tone] }}>{k.value}</div>
          </div>
        ))}
      </div>

      {coverage && <div style={{ fontSize: 11, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", marginBottom: 12, lineHeight: 1.5 }}>{coverage}</div>}

      {/* ── Filters ── */}
      <div style={{ display: "flex", gap: 8, marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
        {(["all", "wins", "losses"] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)} style={{
            ...navBtnStyle, fontSize: 10, padding: "5px 14px",
            color: filter === f ? "#ededf0" : "#52525b",
            borderColor: filter === f ? "#33333a" : "#232327",
            background: filter === f ? "#181b20" : "transparent",
          }}>{f.toUpperCase()}</button>
        ))}
        <input
          placeholder="coin, date (nov 5) or month…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ ...inputStyle, width: 220, borderRadius: 999, padding: "7px 14px", fontSize: 11 }}
        />
      </div>

      {/* ── Day rows ── */}
      {/* Desktop: one dense row. Phone: two lines, nothing off-screen (2026-11-14; the 620px row scrolled
          sideways, so the P&L and win rate sat past the right edge). */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {filtered.length === 0 && <div style={{ fontSize: 12, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", padding: "12px 2px" }}>No days match{search ? ` “${search}”` : ""}{filter !== "all" ? ` under ${filter.toUpperCase()}` : ""}.</div>}
        {filtered.map(([key, g]) => {
          const st = dayStats(g.tradeList);
          const amt = dayAmount(g);
          const [, , d] = key.split("-").map(Number);
          const syms = [...new Set(g.tradeList.map(t => bareTicker(t.symbol)))];
          if (isMobile) return (
            <div role="button" tabIndex={0}
              key={key}
              onClick={() => onDaySelect(key, d)} onKeyDown={pressKey(() => onDaySelect(key, d))}
              style={{ ...cardStyle, cursor: "pointer", padding: "12px 14px", borderColor: amt.tone === "neg" ? "#4a1e22" : "#232327" }}
            >
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
                <span style={{ fontSize: 13, color: "#fff", fontFamily: "var(--nx-font-mono)", fontWeight: "bold" }}>
                  {formatKey(key)}{notes[key] && <span style={{ fontSize: 9, color: "#71717a", fontWeight: 400, fontStyle: "italic", marginLeft: 8 }}>≡ note</span>}
                </span>
                <span style={{ fontSize: 15, fontWeight: "bold", fontFamily: "var(--nx-font-mono)", color: TONE_INK[amt.tone], flexShrink: 0 }}>{amt.text}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                <span style={{ display: "flex", gap: 4, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
                  {syms.slice(0, 4).map(s => (
                    <span key={s} style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", background: "#121417", border: "1px solid #232327", borderRadius: 999, padding: "2px 6px" }}>{s}</span>
                  ))}
                  {syms.length > 4 && <span style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)", padding: "2px 0" }}>+{syms.length - 4}</span>}
                </span>
                <span style={{ fontSize: 11, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", flexShrink: 0 }}>{wonLine(st)}</span>
                <span style={{ fontSize: 14, color: "#71717a", fontFamily: "var(--nx-font-ui)", flexShrink: 0 }}>›</span>
              </div>
            </div>
          );
          return (
            <div role="button" tabIndex={0}
              key={key}
              onClick={() => onDaySelect(key, d)} onKeyDown={pressKey(() => onDaySelect(key, d))}
              style={{
                ...cardStyle, cursor: "pointer", display: "grid",
                gridTemplateColumns: "180px 1fr repeat(3, 96px) 28px",
                alignItems: "center", gap: 12,
                borderColor: amt.tone === "neg" ? "#4a1e22" : "#232327",
                transition: "background 0.15s",
              }}
              onMouseEnter={e => (e.currentTarget.style.background = "#181b20")}
              onMouseLeave={e => (e.currentTarget.style.background = C.surfaceAlt)}
            >
              {/* date */}
              <div>
                <div style={{ fontSize: 12, color: "#fff", fontFamily: "var(--nx-font-mono)", fontWeight: "bold" }}>{formatKey(key)}</div>
                {notes[key] && <div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)", marginTop: 2, fontStyle: "italic" }}>≡ note</div>}
              </div>
              {/* symbols */}
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                {syms.map(s => (
                  <span key={s} style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", background: "#121417", border: "1px solid #232327", borderRadius: 999, padding: "2px 6px" }}>{s}</span>
                ))}
              </div>
              {/* stats */}
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>PNL</div>
                <div style={{ fontSize: 14, fontWeight: "bold", fontFamily: "var(--nx-font-mono)", color: TONE_INK[amt.tone] }}>{amt.text}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>TRADES</div>
                <div style={{ fontSize: 14, fontFamily: "var(--nx-font-mono)", color: "#a1a1aa" }}>{g.trades}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>WON</div>
                <div style={{ fontSize: 14, fontFamily: "var(--nx-font-mono)", color: "#a1a1aa" }}>{st.wins} of {st.trades}</div>
              </div>
              <div style={{ fontSize: 14, color: "#71717a", fontFamily: "var(--nx-font-ui)", textAlign: "right" }}>›</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Trade Log View ──────────────────────────────────────
export function TradeLogView({ dayKey, data, onBack, initialNote, onSaveNote }: {
  dayKey: string;
  data: DayGroup;
  onBack: () => void;
  initialNote?: string;
  onSaveNote?: (dayKey: string, note: string) => void;
}) {
  // The note lives in the connected wallet's device copy (useLabStorage via onSaveNote), never in a
  // shared key: a shared key is how one wallet's journal used to show up in another's.
  const [note, setNote] = useState(initialNote ?? "");
  const [saved, setSaved] = useState(false);
  const st = useMemo(() => dayStats(data.tradeList), [data.tradeList]);
  const trades = useMemo(() => [...data.tradeList].sort((a, b) => a.timestamp - b.timestamp), [data.tradeList]);
  const saveNote = () => {
    onSaveNote?.(dayKey, note);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, paddingBottom: 12, borderBottom: "1px solid #232327" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: "var(--nx-font-mono)" }}>
          <button onClick={onBack} style={{ ...navBtnStyle, fontSize: 12 }}>&#8592; BACK</button>
          <span style={{ fontSize: 13, color: "#ededf0" }}>Trading Log · {dayKey}</span>
        </div>
        <span style={{ fontSize: 9, color: "#a1a1aa", background: "#121417", border: "1px solid #232327", padding: "3px 8px", borderRadius: 999, fontFamily: "var(--nx-font-ui)" }}>{data.trades} {data.trades === 1 ? "TRADE" : "TRADES"}</span>
      </div>
      {/* The day in numbers: net, the count, best and worst trade, and net per coin. Orderly's realized P&L. */}
      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "baseline" }}>
          <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-mono)" }}>DAY P&L</div><div style={{ fontSize: 20, fontWeight: "bold", color: TONE_INK[toneOf(st.pnl, st.trades)], fontFamily: "var(--nx-font-mono)" }}>{money(st.pnl)}</div></div>
          <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>WON</div><div style={{ fontSize: 14, color: "#ededf0", fontFamily: "var(--nx-font-ui)" }}>{wonLine(st)}</div></div>
          {st.best && <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-mono)" }}>BEST TRADE</div><div style={{ fontSize: 14, color: "#ededf0", fontFamily: "var(--nx-font-mono)" }}>{bareTicker(st.best.symbol)} <span style={{ color: "#3ecf8e" }}>{formatPnl(st.best.pnl)}</span></div></div>}
          {st.worst && <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-mono)" }}>WORST TRADE</div><div style={{ fontSize: 14, color: "#ededf0", fontFamily: "var(--nx-font-mono)" }}>{bareTicker(st.worst.symbol)} <span style={{ color: "#f7525f" }}>{formatPnl(st.worst.pnl)}</span></div></div>}
        </div>
        {st.coins.length > 1 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
            {st.coins.map((c) => (
              <span key={c.coin} style={{ fontSize: 10, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", background: "#121417", border: "1px solid #232327", borderRadius: 999, padding: "3px 8px" }}>
                {c.coin} · {c.trades} · <span style={{ color: c.pnl > 0 ? "#3ecf8e" : c.pnl < 0 ? "#f7525f" : "#a1a1aa" }}>{formatPnl(c.pnl)}</span>
              </span>
            ))}
          </div>
        )}
        <div style={{ fontSize: 10, color: "#71717a", fontFamily: "var(--nx-font-ui)", marginTop: 10 }}>Realized P&L as Orderly reports each closed position.</div>
      </div>
      {onSaveNote && <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ fontSize: 10, color: "#71717a", letterSpacing: "0.08em", marginBottom: 8, fontFamily: "var(--nx-font-ui)" }}>NOTES</div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add notes about this trading day..."
          style={{ width: "100%", background: "#121417", border: "1px solid #232327", borderRadius: 12, color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 13, padding: "10px 12px", resize: "none", height: 80, outline: "none" }} />
        <button onClick={saveNote} style={{ ...navBtnStyle, marginTop: 8, color: saved ? "#ededf0" : "#71717a" }}>
          {saved ? "SAVED!" : "SAVE NOTE"}
        </button>
      </div>}
      {trades.map((trade, i) => (
        <div key={i} style={{ ...cardStyle, marginBottom: 8 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 16, color: "#fff", fontWeight: "bold", fontFamily: "var(--nx-font-mono)" }}>{bareTicker(trade.symbol)}</div>
              <div style={{ fontSize: 10, color: "#a1a1aa", marginTop: 3, fontFamily: "var(--nx-font-ui)" }}>
                <span style={{ color: sideColor(trade.direction) }}>{trade.direction === "SHORT" ? "↓" : "↑"} {trade.direction}</span> {trade.leverage ? `${trade.leverage}x` : ""}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 9, color: "#71717a", letterSpacing: "0.08em", fontFamily: "var(--nx-font-ui)" }}>P&L</div>
              <div style={{ fontSize: 18, fontWeight: "bold", color: TONE_INK[toneOf(trade.pnl, 1)], fontFamily: "var(--nx-font-mono)" }}>{money(trade.pnl)}</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 24, marginTop: 10, flexWrap: "wrap" }}>
            <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>ENTRY</div><div style={{ fontSize: 12, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)" }}>{fmtPrice(trade.entryPrice)}</div></div>
            <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>EXIT</div><div style={{ fontSize: 12, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)" }}>{fmtPrice(trade.price)}</div></div>
            <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>QTY</div><div style={{ fontSize: 12, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)" }}>{trade.qty}</div></div>
            {holdText(trade.openTimestamp, trade.timestamp) && <div><div style={{ fontSize: 9, color: "#71717a", fontFamily: "var(--nx-font-ui)" }}>HELD</div><div style={{ fontSize: 12, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)" }}>{holdText(trade.openTimestamp, trade.timestamp)}</div></div>}
          </div>
          <div style={{ fontSize: 9, color: "#71717a", marginTop: 8, fontFamily: "var(--nx-font-ui)" }}>Closed {new Date(trade.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
        </div>
      ))}
    </div>
  );
}
