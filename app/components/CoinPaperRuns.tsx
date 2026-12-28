// Paper on one coin (borst 2026-11-29: "the card exists but sits too low. Move it up."). From the Wire's own `coins`
// (GET /intel/wire, read through the Lab feed so the strip, the card and the Wire share one request; no new source;
// Spine S2 2026-12-11: the saved Wire draws at once, nothing is read in a hidden tab, the card says its age):
//   - CoinPaperStrip: ONE line right under the price header, "PAPER · 4 strategies trading ARB now →"; nothing on this coin =
//     no strip. A tap scrolls to the card (the card stays where it is).
//   - CoinPaperRuns: the card. Each read holding a paper trade on this coin now, or that closed one here in the last
//     24h, with ITS LAST TRADE ON THIS COIN (never the read's last trade elsewhere); "No active strategy on X." (and
//     nothing more) when neither is true; unread says so.
// The coin panel (drawer / dock) puts the strip right under its price, quiet line included (`quiet`), and the card
// under its action row only when there is something on the coin (`hideQuiet`). Each surface passes its own card id.
// Rules: coinView / coinStripLine / coinHeadline / coinEntryLine in app/lib/wirePipeline.mjs (tested). Display only.
// borst 2026-11-30 (one small display PR): TradePaperStrip (since 2026-12-06 `TradePaperSegment`, a segment of the LAB bar) = the same line on the Trade page, once under the market read
// line (MarketStripBar), opening the coin panel; CoinPaperHistory = the coin panel's PAPER HISTORY fold (one tap since
// 2026-12-24): what closed here and its net R, then one row per strategy or the newest trades. Every number and string is
// finished by the server (GET /intel/paper-history/:coin, app/lib/paperHistory.mjs), after fees and funding as on /proof, and
// read only while a coin panel is open, never on the Wire's poll; money green / red only on an R.
import { ArrowRight as LxArrowRight, ChevronDown as LxChevronDown, ChevronUp as LxChevronUp } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { useFeed, useNow, type FeedEntry } from "@/hooks/useLabFeed";
import { WIRE_URL, WIRE_COPY, wireOk, historyUrl, historyOk, HISTORY_EVERY_MS } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { coinView, coinStripLine, coinStripShort, coinHeadline, coinEntryParts, afterCostsR, PEEKS_LINE } from "@/lib/wirePipeline.mjs";
import { shortName } from "@/lib/strategyNames.mjs";
import { marketCoin } from "@/lib/marketRead.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { SideWords } from "@/components/SideWords";

export const COIN_PAPER_ID = "coin-paper-runs";

type Entry = { axis: string; name: string; count: number | null; target: number; open: { side: string; openedAt: string | null } | null; lastHere: unknown; closedRecently: boolean };
type View = { state: "unread" | "none" | "here"; coin: string; entries: Entry[]; open: number; closed: number };

/** The Wire reply from the Lab feed, shared with every other reader of it (one request, its saved copy drawn at once,
 *  nothing read in a hidden tab); `wire` undefined while reading, null when it couldn't be read. */
function useWire(): { wire: unknown | null | undefined; entry: FeedEntry<unknown> | undefined } {
  const { data, entry } = useFeed<unknown>(WIRE_URL, { everyMs: 60_000, copyKey: WIRE_COPY, valid: wireOk });
  return { wire: data, entry: entry as FeedEntry<unknown> | undefined };
}

/** The coin's closed trades after costs, shared by the card and the fold (one request while a coin panel is open). */
const useHistory = (coin: string) => useFeed<History>(historyUrl(coin), { everyMs: HISTORY_EVERY_MS, valid: historyOk });

/** An R in money colours: green made, red lost, ink for flat or unread. */
const rColor = (tone: string | null) => (tone === "up" ? C.pos : tone === "down" ? C.neg : C.text.fog);

function goToCard(id: string) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.style.outline = `1px solid ${C.text.fog}`;
  window.setTimeout(() => { el.style.outline = "none"; }, 1400);
}

/** The one line under the price header. Renders nothing while reading or when unread; nothing on this coin = no strip,
 *  or (`quiet`, the coin panel) the quiet line "No active strategy on ARB." in muted ink, not a button. */
export function CoinPaperStrip({ coin, style, target = COIN_PAPER_ID, quiet = false }: { coin: string; style?: React.CSSProperties; target?: string; quiet?: boolean }) {
  const { wire } = useWire();
  if (!wire) return null;
  const v = coinView(wire, coin) as View;
  const line = coinStripLine(v);
  if (!line) {
    if (!quiet || v.state === "unread") return null;
    return (
      <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, padding: "7px 12px", border: `1px solid ${C.border}`, borderRadius: 8, ...style }}>
        PAPER · <SideWords text={coinHeadline(v)} />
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
  const { data: history } = useHistory(coin);
  const now = useNow(30_000); // "opened 12m ago" moves on its own, without a read
  if (wire === undefined) return null; // reading: no flash of "No active strategy"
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
      <div style={{ fontFamily: UI, fontSize: 12.5, color: quiet ? C.text.muted : C.text.fog, marginTop: 4, lineHeight: 1.5 }}><SideWords text={coinHeadline(v)} /></div>
      {v.state === "here" && (
        <>
          {v.entries.map((e) => {
            const p = coinEntryParts(e, now, afterCostsR(e, history));
            return (
              <div key={e.axis} style={{ marginTop: 10 }}>
                <Link to={`/proof/paper/${e.axis}`} title={e.name} style={{ fontFamily: UI, fontSize: 14, color: C.text.bright, textDecoration: "none" }}><SideWords text={shortName(e.axis, e.name)} /></Link>
                <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, marginTop: 2, lineHeight: 1.5 }}>
                  <SideWords text={p.before} />{p.r && <span style={{ color: rColor(p.tone) }}>{p.r}</span>}<SideWords text={p.after} />
                </div>
              </div>
            );
          })}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 10, lineHeight: 1.5 }}>{PEEKS_LINE}</div>
        </>
      )}
    </section>
  );
}

/** The Trade page's paper line, folded into the LAB strip (borst 2026-12-06: one bar, not two). Same words as before
 *  (`coinStripLine`), now a segment at the end of the LAB bar. Nothing on this coin (or unread) = renders nothing. A tap
 *  opens the coin panel, where the card and the history are. */
export function TradePaperSegment() {
  const { symbol } = useParams();
  const coin = marketCoin(symbol ?? "");
  const isMobile = useIsMobile();
  const { wire } = useWire();
  if (!coin || !wire) return null;
  const v = coinView(wire, coin) as View;
  const line = coinStripLine(v);
  if (!line) return null;
  // Phone: the counts alone, whole, pinned right on the bar's one line (the full sentence is its name and the panel's
  // first line). A second row here pushed the page down when it landed.
  return (
    <button type="button" onClick={() => openMarket(coin)} aria-label={isMobile ? line : undefined} title={`Open ${coin}: paper runs, history and every lens`}
      style={{ display: "flex", alignItems: "center", gap: isMobile ? 6 : 8, flex: isMobile ? "0 0 auto" : "0 1 auto", minWidth: 0, maxWidth: isMobile ? undefined : "55%", padding: isMobile ? "0 10px" : "0 14px", background: "transparent", border: "none", borderLeft: `1px solid ${C.border}`, cursor: "pointer", textAlign: "left" }}>
      <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{isMobile ? coinStripShort(v) : line}</span>
      <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 12, color: C.text.bright, flexShrink: 0 }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
    </button>
  );
}

type TradeRow = { line: string; r: string; tone: string | null };
type NamedTrade = TradeRow & { axis: string; name: string };
type StrategyRow = { axis: string; name: string; record: string; said: string; net: string; tone: string | null; trades: TradeRow[]; link: string };
type History = {
  head: string; note: string; unread: string | null; leftOut: string | null; tradesNote: string | null;
  summary: { closed: string; record: string; net: string; tone: string | null } | null; strategies: StrategyRow[]; trades: NamedTrade[];
};

const rCell: React.CSSProperties = { fontFamily: MONO, fontSize: 12.5, fontWeight: 600, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", flexShrink: 0 };
const tradeLine: React.CSSProperties = { fontFamily: MONO, fontSize: 11.5, color: C.text.fog, lineHeight: 1.5, minWidth: 0 };
const smallNote: React.CSSProperties = { fontFamily: UI, fontSize: 11.5, color: C.text.muted, lineHeight: 1.5 };

/** The coin panel's PAPER HISTORY fold: one tap opens the content itself. The caller keys it by coin, so a new coin
 *  starts folded and on By strategy. */
export function CoinPaperHistory({ coin }: { coin: string }) {
  const { data } = useHistory(coin);
  return (
    <details style={{ borderBottom: `1px solid ${C.border}` }}>
      <summary style={{ minHeight: 44, cursor: "pointer", listStyle: "none", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontFamily: MONO, fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.bright, fontWeight: 600, display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
          <span style={{ fontSize: 9, color: C.text.muted }}>▶</span> Paper History
        </div>
        <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog, textAlign: "right" }}><SideWords text={data === undefined ? "reading…" : data === null ? "unread right now" : data.head} /></span>
      </summary>
      {data === undefined ? null : data === null
        ? <div style={{ ...smallNote, paddingBottom: 12 }}>Couldn’t read the paper trades just now. It retries while this panel is open.</div>
        : <HistoryBody v={data} />}
    </details>
  );
}

function HistoryBody({ v }: { v: History }) {
  const [byStrategy, setByStrategy] = useState(true);
  const [openAxis, setOpenAxis] = useState<string | null>(null);
  const gaps = [v.leftOut, v.unread].filter(Boolean).join(" ");
  if (!v.summary) return <div style={{ ...smallNote, paddingBottom: 12 }}>{gaps || "No strategy has closed a paper trade here yet."}</div>;
  return (
    <div style={{ padding: "4px 0 12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontFamily: MONO, fontSize: 12, color: C.text.fog }}>
        <span><SideWords text={v.summary.closed} /> · <SideWords text={v.summary.record} /></span>
        <span style={{ whiteSpace: "nowrap" }}>net <span style={{ ...rCell, color: rColor(v.summary.tone) }}>{v.summary.net}</span></span>
      </div>
      <div role="group" aria-label="Show paper history" className="nx-seg" style={{ marginTop: 10 }}>
        <button type="button" className="nx-seg-item nx-hit" aria-pressed={byStrategy} onClick={() => setByStrategy(true)}>By strategy</button>
        <button type="button" className="nx-seg-item nx-hit" aria-pressed={!byStrategy} onClick={() => setByStrategy(false)}>Trades</button>
      </div>
      <div style={{ marginTop: 6 }}>
        {byStrategy ? v.strategies.map((s, i) => {
          const open = openAxis === s.axis;
          return (
            <div key={s.axis} style={{ borderTop: i ? `1px solid ${C.border}` : "none" }}>
              <button type="button" aria-expanded={open} aria-label={`${s.name}: ${s.said}, net ${s.net}`} onClick={() => setOpenAxis(open ? null : s.axis)}
                style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
                <span style={{ fontFamily: UI, fontSize: 13.5, color: C.text.bright, flex: 1, minWidth: 0 }}><SideWords text={s.name} /></span>
                <span style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog, flexShrink: 0 }}>{s.record}</span>
                <span style={{ ...rCell, minWidth: 60, color: rColor(s.tone) }}>{s.net}</span>
                {open ? <LxChevronUp size={14} strokeWidth={2} color={C.text.fog} aria-hidden="true" style={{ flexShrink: 0 }} /> : <LxChevronDown size={14} strokeWidth={2} color={C.text.fog} aria-hidden="true" style={{ flexShrink: 0 }} />}
              </button>
              {open && (
                <div style={{ padding: "0 22px 10px 0" }}>
                  {s.trades.map((t, k) => <Trade key={k} t={t} />)}
                  <Link to={`/proof/paper/${s.axis}`} className="nx-text-action" style={{ display: "inline-block", marginTop: 4, padding: "6px 0", fontFamily: UI, fontSize: 12, color: C.text.fog, textDecoration: "none" }}>
                    {s.link} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em" }} />
                  </Link>
                </div>
              )}
            </div>
          );
        }) : v.trades.map((t, i) => (
          <div key={`${t.axis}-${i}`} style={{ padding: "7px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
            <Link to={`/proof/paper/${t.axis}`} style={{ fontFamily: UI, fontSize: 13.5, color: C.text.bright, textDecoration: "none", lineHeight: 1.4 }}><SideWords text={t.name} /></Link>
            <Trade t={t} />
          </div>
        ))}
      </div>
      {!byStrategy && v.tradesNote && <div style={{ ...smallNote, marginTop: 6 }}><SideWords text={v.tradesNote} /></div>}
      {gaps && <div style={{ ...smallNote, marginTop: 6 }}>{gaps}</div>}
      <div style={{ ...smallNote, marginTop: 6 }}><SideWords text={v.note} /></div>
    </div>
  );
}

/** One closed trade on one line, its R in the right-hand column. */
function Trade({ t }: { t: TradeRow }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, padding: "2px 0" }}>
      <span style={tradeLine}><SideWords text={t.line} /></span>
      <span style={{ ...rCell, color: rColor(t.tone) }}>{t.r}</span>
    </div>
  );
}

export default CoinPaperRuns;
