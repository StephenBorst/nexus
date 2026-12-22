// Paper on one coin (borst 2026-11-29: "the card exists but sits too low. Move it up."). From the Wire's own `coins`
// (GET /intel/wire, read through the Lab feed so the strip, the card and the Wire share one request; no new source;
// Spine S2 2026-12-11: the saved Wire draws at once, nothing is read in a hidden tab, the card says its age):
//   - CoinPaperStrip: ONE line right under the price header, "PAPER · 4 reads trading ARB now →"; nothing on this coin =
//     no strip. A tap scrolls to the card (the card stays where it is).
//   - CoinPaperRuns: the card. Each read holding a paper trade on this coin now, or that closed one here in the last
//     24h, with ITS LAST TRADE ON THIS COIN (never the read's last trade elsewhere); "No active read on X." (and
//     nothing more) when neither is true; unread says so.
// The coin panel (drawer / dock) puts the strip right under its price, quiet line included (`quiet`), and the card
// under its action row only when there is something on the coin (`hideQuiet`). Each surface passes its own card id.
// Rules: coinView / coinStripLine / coinHeadline / coinEntryLine in app/lib/wirePipeline.mjs (tested). Display only.
// borst 2026-11-30 (one small display PR): TradePaperStrip (since 2026-12-06 `TradePaperSegment`, a segment of the LAB bar) = the same line on the Trade page, once under the market read
// line (MarketStripBar), opening the coin panel; CoinPaperHistory = "Paper history on ARB" in the coin panel, folded,
// every read's closed paper trades on the coin (the Wire's `coinHistory`), each with its own R, never a sum.
import { ArrowRight as LxArrowRight, ChevronDown as LxChevronDown, ChevronUp as LxChevronUp } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { useFeed, useNow, type FeedEntry } from "@/hooks/useLabFeed";
import { WIRE_URL, WIRE_COPY, wireOk } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { coinView, coinStripLine, coinStripShort, coinHeadline, coinEntryLine, PEEKS_LINE, coinHistoryTitle, historyRowLine, HISTORY_LINE } from "@/lib/wirePipeline.mjs";
import { LAB_STRIP_ROW_H } from "@/lib/labReserve.mjs";
import { marketCoin } from "@/lib/marketRead.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";

export const COIN_PAPER_ID = "coin-paper-runs";

type Entry = { axis: string; name: string; count: number | null; target: number; open: { side: string; openedAt: string | null } | null; lastHere: unknown; closedRecently: boolean };
type View = { state: "unread" | "none" | "here"; coin: string; entries: Entry[]; open: number; closed: number };

/** The Wire reply from the Lab feed, shared with every other reader of it (one request, its saved copy drawn at once,
 *  nothing read in a hidden tab); `wire` undefined while reading, null when it couldn't be read. */
function useWire(): { wire: unknown | null | undefined; entry: FeedEntry<unknown> | undefined } {
  const { data, entry } = useFeed<unknown>(WIRE_URL, { everyMs: 60_000, copyKey: WIRE_COPY, valid: wireOk });
  return { wire: data, entry: entry as FeedEntry<unknown> | undefined };
}

function goToCard(id: string) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.style.outline = `1px solid ${C.text.fog}`;
  window.setTimeout(() => { el.style.outline = "none"; }, 1400);
}

/** The one line under the price header. Renders nothing while reading or when unread; nothing on this coin = no strip,
 *  or (`quiet`, the coin panel) the quiet line "No active read on ARB." in muted ink, not a button. */
export function CoinPaperStrip({ coin, style, target = COIN_PAPER_ID, quiet = false }: { coin: string; style?: React.CSSProperties; target?: string; quiet?: boolean }) {
  const { wire } = useWire();
  if (!wire) return null;
  const v = coinView(wire, coin) as View;
  const line = coinStripLine(v);
  if (!line) {
    if (!quiet || v.state === "unread") return null;
    return (
      <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, padding: "7px 12px", border: `1px solid ${C.border}`, borderRadius: 8, ...style }}>
        PAPER · {coinHeadline(v)}
      </div>
    );
  }
  return (
    <button type="button" onClick={() => goToCard(target)} aria-controls={target}
      style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 12px", cursor: "pointer", ...style }}>
      <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.bright, flex: 1, minWidth: 0, lineHeight: 1.45 }}>{line}</span>
      <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
    </button>
  );
}

export function CoinPaperRuns({ coin, style, id = COIN_PAPER_ID, hideQuiet = false }: { coin: string; style?: React.CSSProperties; id?: string; hideQuiet?: boolean }) {
  const { wire, entry } = useWire();
  const now = useNow(30_000); // "opened 12m ago" moves on its own, without a read
  if (wire === undefined) return null; // reading: no flash of "No active read"
  const v = coinView(wire, coin) as View;
  if (hideQuiet && v.state !== "here") return null;
  const quiet = v.state !== "here";

  return (
    <section id={id} aria-label={`Paper runs on ${v.coin}`} style={{
      background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: quiet ? "10px 14px" : 14, marginBottom: 12,
      transition: "outline-color 0.4s", ...style,
    }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, flex: 1 }}>PAPER RUNS</span>
        <FeedAgeLine entry={entry} unreadText="unread right now" style={{ fontSize: 10.5 }} />
      </div>
      <div style={{ fontFamily: UI, fontSize: 12.5, color: quiet ? C.text.muted : C.text.fog, marginTop: 4, lineHeight: 1.5 }}>{coinHeadline(v)}</div>
      {v.state === "here" && (
        <>
          {v.entries.map((e) => (
            <div key={e.axis} style={{ marginTop: 10 }}>
              <Link to={`/proof/paper/${e.axis}`} style={{ fontFamily: UI, fontSize: 14, color: C.text.bright, textDecoration: "none" }}>{e.name}</Link>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, marginTop: 2, lineHeight: 1.5 }}>{coinEntryLine(e, now)}</div>
            </div>
          ))}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 10, lineHeight: 1.5 }}>{PEEKS_LINE}</div>
        </>
      )}
    </section>
  );
}

/** The Trade page's paper line, folded into the LAB strip (borst 2026-12-06: one bar, not two). Same words as before
 *  (`coinStripLine`), now a segment at the end of the LAB bar; nothing on this coin (or unread) = nothing. A phone holds it as its
 *  own row that always says something (`coinStripShort`). A tap
 *  opens the coin panel, where the card and the history are. */
export function TradePaperSegment() {
  const { symbol } = useParams();
  const coin = marketCoin(symbol ?? "");
  const isMobile = useIsMobile();
  const { wire } = useWire();
  if (!coin) return null;
  const view = wire === undefined ? null : coinView(wire, coin) as View;
  // A phone holds the row whatever the read says, so nothing under it moves when the data lands.
  const line = isMobile ? coinStripShort(view) : view && coinStripLine(view);
  if (!line) return null;
  return (
    <button type="button" onClick={() => openMarket(coin)} title={`Open ${coin}: paper runs, history and every lens`}
      style={{ display: "flex", alignItems: "center", gap: 8, flex: isMobile ? "1 1 0" : "0 1 auto", minWidth: 0, maxWidth: isMobile ? "100%" : "55%", height: isMobile ? LAB_STRIP_ROW_H : undefined, padding: isMobile ? "0 12px" : "0 14px", background: "transparent", border: "none", borderLeft: isMobile ? "none" : `1px solid ${C.border}`, borderTop: isMobile ? `1px solid ${C.border}` : "none", cursor: "pointer", textAlign: "left" }}>
      <span className={isMobile ? "nx-noscrollbar" : undefined} style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, minWidth: 0, flex: isMobile ? 1 : undefined, lineHeight: 1.35, whiteSpace: "nowrap", overflowX: isMobile ? "auto" : "hidden", overflowY: "hidden", textOverflow: isMobile ? "clip" : "ellipsis" }}>{line}</span>
      <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 12, color: C.text.bright, flexShrink: 0 }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: isMobile ? 0 : 4, flexShrink: 0 }} /></span>
    </button>
  );
}

type HistRow = { axis: string; name: string; side: string; exit: string; r: number | null; closedAt: string; wrap?: string };

/** "Paper history on ARB · 14 closed trades across 5 reads", folded. Nothing closed on the coin = nothing rendered. */
export function CoinPaperHistory({ coin, style }: { coin: string; style?: React.CSSProperties }) {
  const { wire } = useWire();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [coin]);
  if (!wire) return null;
  const title = coinHistoryTitle(wire, coin);
  if (!title) return null;
  const c = coinView(wire, coin).coin;
  const rows: HistRow[] = ((wire as { coinHistory?: Record<string, { trades?: HistRow[]; total?: number }> }).coinHistory?.[c]?.trades) || [];
  const total = (wire as { coinHistory?: Record<string, { total?: number }> }).coinHistory?.[c]?.total || rows.length;
  return (
    <section aria-label={title} style={{ padding: "10px 0", borderBottom: `1px solid ${C.border}`, ...style }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
        <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, flex: 1, minWidth: 0, lineHeight: 1.45 }}>{title}</span>
        <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 12, color: C.text.bright, flexShrink: 0 }}>{open ? <LxChevronUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 0, flexShrink: 0 }} /> : <LxChevronDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 0, flexShrink: 0 }} />}</span>
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          {rows.map((t, i) => (
            // Name over its line (never cut: the panel is 380 px wide in the dock and narrower on a phone).
            <div key={`${t.axis}-${t.closedAt}-${i}`} style={{ padding: "6px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
              <Link to={`/proof/paper/${t.axis}`} style={{ fontFamily: UI, fontSize: 13, color: C.text.bright, textDecoration: "none", lineHeight: 1.4 }}>{t.name}</Link>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, marginTop: 2 }}>{historyRowLine(t)}</div>
              {t.wrap && <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, marginTop: 2 }}>{t.wrap}</div>}
            </div>
          ))}
          {total > rows.length && <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 6 }}>Newest {rows.length} of {total}. Every trade is on each read’s paper page.</div>}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 8, lineHeight: 1.5 }}>{HISTORY_LINE}</div>
        </div>
      )}
    </section>
  );
}

export default CoinPaperRuns;
