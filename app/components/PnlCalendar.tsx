import { useMemo, useState } from "react";
import { useAccount, usePrivateQuery } from "@orderly.network/hooks";
import { C, SIGNAL, STATUS_TINT, LINE, RADIUS, MONO, UI } from "@/config/theme";
import { Button, Pill } from "@/components/ui";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { TRADING_ENABLED } from "@/lib/bracketView.mjs";
import { errText } from "@/pages/lab/helpers";
import {
  closedTrades, monthCalendar, shiftMonth, isFutureMonth, calendarState, emptyMonthLine, capLine, shareCard,
  DAY_HEADS, WEEK_NOTE, SOURCE_LINE,
} from "@/lib/pnlCalendar.mjs";

// ── Monthly trading log calendar on /portfolio (borst 2026-12-18) ─────────────────────────────────────────────────
// The account's closed Orderly positions by local day, Sun → Sat + a WEEK rollup column. Every string, tone and cell
// comes finished from app/lib/pnlCalendar.mjs (tested); this file only lays it out. Green / red = money only, as tints
// from theme tokens. The card never scrolls the page sideways: the outer wrapper clips, the grid scrolls inside itself.

type Tone = "pos" | "neg" | "flat" | "none" | "out";
type Cell = { day: number | null; tone: Tone; isToday?: boolean; pnl?: string | null; pnlShort?: string | null; pnlBare?: string | null; tradesLabel?: string | null; tradesShort?: string };
type Week = { label: string; short: string; cells: Cell[]; tone: Tone; pnl: string | null; pnlShort: string | null; pnlBare: string | null; trades: number; tradesLabel: string; tradesShort: string };
type Kpi = { id: string; label: string; value: string; tone: Tone; title?: string };
type Cal = Omit<ReturnType<typeof monthCalendar>, "weeks" | "kpis"> & { weeks: Week[]; kpis: Kpi[] };

const TINT: Record<Tone, { bg: string; border: string; ink: string }> = {
  pos:  { bg: SIGNAL.posBg, border: LINE.pos, ink: C.pos },
  neg:  { bg: STATUS_TINT.neg.bg, border: LINE.neg, ink: C.neg },
  flat: { bg: C.surfaceAlt, border: C.borderStrong, ink: C.text.fog },
  none: { bg: C.inset, border: C.border, ink: C.text.faint },
  out:  { bg: "transparent", border: "transparent", ink: C.text.faint },
};

const eyebrow = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: C.text.muted, textTransform: "uppercase" as const };

export default function PnlCalendar() {
  const isMobile = useIsMobile();
  const { state } = useAccount();
  const canTrade = Number((state as { status?: number })?.status) >= TRADING_ENABLED;
  const { data, error, isLoading } = usePrivateQuery(canTrade ? "/v1/position_history?limit=500" : (null as unknown as string));
  const rows = (data as { rows?: unknown[] } | unknown[] | undefined);
  const list = Array.isArray(rows) ? rows : (rows as { rows?: unknown[] } | undefined)?.rows;

  const now = new Date();
  const [ym, setYm] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const trades = useMemo(() => closedTrades(list), [list]);
  const cal = useMemo(() => monthCalendar(trades, ym.year, ym.month) as unknown as Cal, [trades, ym]);
  const st = calendarState({ status: canTrade ? (isLoading ? "loading" : "ready") : "connect", error, rows: list });
  const nextOff = isFutureMonth(shiftMonth(ym.year, ym.month, 1).year, shiftMonth(ym.year, ym.month, 1).month);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const card = st.kind === "ready" ? shareCard(cal) : null;
  const onShare = async () => {
    if (!card) return;
    setShareMsg(null);
    try { setShareMsg(await shareCardImage(card)); } catch (e) { setShareMsg(`Couldn’t make the card: ${errText(e)}`); }
  };

  const gap = isMobile ? 3 : 6;
  const cols = `repeat(7, minmax(0, 1fr)) minmax(0, ${isMobile ? "1.15fr" : "1.3fr"})`;

  return (
    <section aria-label="Monthly trading log" style={{ width: "100%", maxWidth: "100%", overflowX: "clip", boxSizing: "border-box", padding: isMobile ? "12px 8px" : "16px 0" }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: isMobile ? 10 : 16, minWidth: 0 }}>
        {/* Header: month switcher left, KPI strip right */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <Button size="sm" variant="ghost" aria-label="Previous month" onClick={() => setYm(shiftMonth(ym.year, ym.month, -1))}>‹</Button>
            <span style={{ fontFamily: UI, fontSize: isMobile ? 14 : 16, fontWeight: 700, color: C.text.bright, whiteSpace: "nowrap" }}>{cal.title}</span>
            <Button size="sm" variant="ghost" aria-label="Next month" disabled={nextOff} onClick={() => setYm(shiftMonth(ym.year, ym.month, 1))}>›</Button>
            {!cal.isThisMonth && (
              <Pill size="sm" onClick={() => setYm({ year: now.getFullYear(), month: now.getMonth() })}>This month</Pill>
            )}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: isMobile ? 12 : 18, minWidth: 0 }}>
            {cal.kpis.map((k) => (
              <div key={k.id} title={k.title} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span style={eyebrow}>{k.label}</span>
                <span style={{ fontFamily: UI, fontSize: isMobile ? 13 : 15, fontWeight: 600, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", color: k.tone === "pos" || k.tone === "neg" ? TINT[k.tone].ink : C.text.bright }}>
                  {st.kind === "ready" ? k.value : "—"}
                </span>
              </div>
            ))}
            <Button size="sm" onClick={onShare} disabled={!card} title={card ? "Make an image of this month" : "Nothing to share this month"}>Share card</Button>
          </div>
        </div>
        {shareMsg && <div role="status" style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, marginBottom: 8 }}>{shareMsg}</div>}

        {st.kind !== "ready" ? (
          <div style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, padding: "28px 8px", textAlign: "center", border: `1px dashed ${C.border}`, borderRadius: RADIUS.md }}>
            {st.line}
          </div>
        ) : (
          <>
            {/* The grid scrolls inside the card if a screen is ever narrower than it; the page never does. */}
            <div style={{ overflowX: "auto", maxWidth: "100%" }}>
              <div style={{ display: "grid", gridTemplateColumns: cols, gap, minWidth: isMobile ? 300 : 560 }}>
                {DAY_HEADS.map((d) => <div key={d} style={{ ...eyebrow, fontSize: isMobile ? 9 : 10, textAlign: "center", padding: "2px 0" }}>{isMobile ? d.slice(0, 1) : d}</div>)}
                <div style={{ ...eyebrow, fontSize: isMobile ? 9 : 10, textAlign: "center", padding: "2px 0", color: C.text.fog }}>{isMobile ? "WK" : "WEEK"}</div>
                {cal.weeks.map((w) => [
                  ...w.cells.map((c, i) => <DayCell key={`${w.label}-${i}`} c={c} mobile={isMobile} />),
                  <WeekCell key={w.label} w={w} mobile={isMobile} />,
                ])}
              </div>
            </div>

            {/* Legend + the source in words */}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14, marginTop: 12 }}>
              <Swatch tone="pos" label="Profitable" />
              <Swatch tone="neg" label="Loss" />
              {cal.hasFlat && <Swatch tone="flat" label="Flat ($0)" />}
              <Swatch tone="none" label="No trades" />
            </div>
            <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 8, lineHeight: 1.5 }}>
              {[emptyMonthLine(cal), SOURCE_LINE, WEEK_NOTE, capLine(list?.length ?? 0)].filter(Boolean).join(" ")}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function DayCell({ c, mobile }: { c: Cell; mobile: boolean }) {
  const t = TINT[c.tone];
  const h = mobile ? 52 : 76;
  if (c.day == null) return <div aria-hidden style={{ height: h }} />;
  const traded = c.tone !== "none";
  return (
    <div title={traded ? `${c.pnl} · ${c.tradesLabel}` : "No trades"}
      style={{ height: h, minWidth: 0, overflow: "hidden", boxSizing: "border-box", padding: mobile ? "3px 3px" : "6px 8px",
        background: t.bg, border: `1px solid ${c.isToday ? C.accent : t.border}`, borderRadius: RADIUS.md,
        display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <span style={{ fontFamily: MONO, fontSize: mobile ? 9.5 : 11, color: traded ? C.text.fog : C.text.faint }}>{c.day}</span>
      {traded && (
        <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
          <span style={{ fontFamily: UI, fontSize: mobile ? 10 : 13, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: t.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "clip" }}>
            {mobile ? c.pnlBare : c.pnlShort}
          </span>
          <span style={{ fontFamily: MONO, fontSize: mobile ? 8.5 : 10, color: C.text.muted, whiteSpace: "nowrap" }}>{mobile ? c.tradesShort : c.tradesLabel}</span>
        </div>
      )}
    </div>
  );
}

function WeekCell({ w, mobile }: { w: Week; mobile: boolean }) {
  const t = TINT[w.tone === "none" ? "none" : w.tone];
  const traded = w.trades > 0;
  return (
    <div title={traded ? `${w.label}: ${w.pnl} · ${w.tradesLabel}` : `${w.label}: no trades`}
      style={{ height: mobile ? 52 : 76, minWidth: 0, overflow: "hidden", boxSizing: "border-box", padding: mobile ? "3px 3px" : "6px 8px",
        background: C.surfaceAlt, border: `1px solid ${traded ? t.border : C.border}`, borderRadius: RADIUS.md,
        display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
      <span style={{ ...eyebrow, fontSize: mobile ? 8.5 : 9.5, color: C.text.fog }}>{mobile ? w.short : w.label}</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
        <span style={{ fontFamily: UI, fontSize: mobile ? 10 : 13, fontWeight: 700, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", color: traded ? t.ink : C.text.faint }}>
          {traded ? (mobile ? w.pnlBare : w.pnlShort) : "—"}
        </span>
        <span style={{ fontFamily: MONO, fontSize: mobile ? 8.5 : 10, color: C.text.muted, whiteSpace: "nowrap" }}>{mobile ? w.tradesShort : w.tradesLabel}</span>
      </div>
    </div>
  );
}

function Swatch({ tone, label }: { tone: Tone; label: string }) {
  const t = TINT[tone];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12, color: C.text.fog }}>
      <span aria-hidden style={{ width: 12, height: 12, borderRadius: 3, background: t.bg, border: `1px solid ${t.border}` }} />
      {label}
    </span>
  );
}

// ── Share card: drawn in the browser (the server can't verify private account P&L, so no public URL claims it) ─────
type ShareCard = NonNullable<ReturnType<typeof shareCard>>;
async function shareCardImage(card: ShareCard): Promise<string> {
  const W = 1200, H = 630;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  if (!g) throw new Error("canvas unavailable");
  const mono = "\"IBM Plex Mono\", ui-monospace, monospace";
  g.fillStyle = C.canvas; g.fillRect(0, 0, W, H);
  g.fillStyle = C.accent; g.fillRect(0, 0, W, 4);
  g.fillStyle = C.text.fog; g.font = `600 22px ${mono}`; g.fillText(card.brand, 64, 84);
  g.fillStyle = C.text.bright; g.font = `600 38px ${mono}`; g.fillText(card.title, 64, 150);
  g.fillStyle = card.tone === "pos" ? C.pos : card.tone === "neg" ? C.neg : C.text.bright;
  g.font = `700 96px ${mono}`; g.fillText(card.pnl, 64, 270);
  g.fillStyle = C.text.muted; g.font = `500 20px ${mono}`; g.fillText("MONTH P&L · REALIZED", 64, 306);
  card.stats.forEach(([k, v], i) => {
    const x = 64 + i * 270;
    g.fillStyle = C.text.bright; g.font = `600 40px ${mono}`; g.fillText(v, x, 400);
    g.fillStyle = C.text.muted; g.font = `500 18px ${mono}`; g.fillText(k.toUpperCase(), x, 430);
  });
  const sq = 26, sgap = 6;
  card.strip.forEach((tone: string, i: number) => {
    const t = TINT[tone as Tone] || TINT.none;
    g.fillStyle = t.bg; g.fillRect(64 + i * (sq + sgap), 480, sq, sq);
    g.strokeStyle = t.border; g.lineWidth = 1; g.strokeRect(64.5 + i * (sq + sgap), 480.5, sq - 1, sq - 1);
  });
  g.fillStyle = C.text.muted; g.font = `500 18px ${mono}`; g.fillText(card.note, 64, 572);

  const blob: Blob | null = await new Promise((res) => cv.toBlob(res, "image/png"));
  if (!blob) throw new Error("image not made");
  const file = new File([blob], card.fileName, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try { await nav.share({ files: [file], title: card.title }); return "Shared."; }
    catch (e) { if ((e as { name?: string })?.name === "AbortError") return "Share cancelled."; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = card.fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "Card saved as an image.";
}
