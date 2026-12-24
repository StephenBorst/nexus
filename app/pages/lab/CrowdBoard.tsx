// CROWD (Lab · Market boards; borst 2026-12-24): one row a coin. It replaced two boards about the same coin, "Crowd fee" and
// "Crowd vs top wallets": the fee per 8h and where it ranks among the coin's own past charges, beside how many tracked
// wallets sit short and long, and one tag where the two disagree. A tap opens the row: when the fee is charged, what it
// costs on $1,000, its range, and the ways on (the coin panel, the full funding read, a call, Trade).
// Rules and every string: app/lib/crowdBoard.mjs (tested). No new source; the ranks are Orderly's own past charges.
import { ArrowRight as LxArrowRight, ChevronDown } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { CoinLogo } from "@/components/CoinLogo";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useFeeHistory } from "@/hooks/useFeeHistory";
import { TABLE_URL, TABLE_COPY, tableOk, FEES_URL, FEES_COPY, feesOk } from "@/lib/feedSources.mjs";
import { CROWD_FILTERS, CROWD_NOTE, TAG_TEXT, crowdEmpty, crowdFilter, crowdRows, feeSchedule, rankText, tagLine } from "@/lib/crowdBoard.mjs";
import { usdShort, leanPoint } from "@/lib/marketTable.mjs";
import { handOffCall } from "@/lib/callHandoff";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { EveryTag, LeanMark } from "./marketMarks";

// The charts, the reversion record and the draft behind one coin: loaded on the first tap that asks for them.
const FundingRead = lazy(() => import("./FundingRead").then((m) => ({ default: m.FundingRead })));

const EVERY_MS = 90_000;
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Side = "LONG" | "SHORT";
type Row = {
  key: string; symbol: string; label: string; fee: number | null; yr: number | null; pays: Side | null; high: boolean; tag: "DIVERGENT" | "SAME" | null;
  wallets: { long: number; short: number; side: string } | null; side: Side | null; oiUsd: number | null; volUsd: number | null; past: boolean;
  feeText: string; paysText: string; walletsText: string; every: string | null; fullRead: boolean;
};

export function CrowdBoard() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const table = useFeed<{ rows: unknown[] }>(TABLE_URL, { everyMs: EVERY_MS, copyKey: TABLE_COPY, valid: tableOk });
  const board = useFeed<{ markets: unknown[] }>(FEES_URL, { everyMs: EVERY_MS, copyKey: FEES_COPY, valid: feesOk });
  const live = useLiveRows();
  const now = useNow(30_000);
  const rows = useMemo(() => crowdRows({ table: table.data, board: board.data }) as Row[], [table.data, board.data]);
  const [filter, setFilter] = useState("all");
  const shown = useMemo(() => crowdFilter(rows, filter) as Row[], [rows, filter]);
  const ranks = useFeeHistory(useMemo(() => rows.map((r) => r.symbol), [rows]));
  const play = (params.get("play") || "").toUpperCase(); // a shared read's link names its coin: that row opens
  const [open, setOpen] = useState<string | null>(play || null);
  const [reading, setReading] = useState<string | null>(null);
  const [note, setNote] = useState(false);
  const played = useRef(false);
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (played.current || !play || !rows.length) return;
    const el = list.current?.querySelector(`[data-coin="${CSS.escape(play)}"]`);
    if (!el) return;
    played.current = true;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [rows, play]);

  if (reading) return <Suspense fallback={<div style={{ fontFamily: UI, fontSize: 13, color: MUTED, padding: "14px 0" }}>Loading the full read…</div>}><FundingRead coin={reading} onBack={() => setReading(null)} /></Suspense>;

  const loading = !rows.length && (table.data === undefined || board.data === undefined);
  const cols = isMobile ? "minmax(0,1fr) auto 68px 14px" : "minmax(0,1.5fr) 110px 110px 110px 80px 80px 16px";
  const head: React.CSSProperties = { fontFamily: UI, fontSize: 11, color: MUTED, textAlign: "right", whiteSpace: "nowrap" };
  // On a phone the tag takes the second line: beside a long name like 1000PEPE it ran into the fee.
  const tagOf = (r: Row) => r.tag && <span className="nx-badge-pill" style={{ flexShrink: 0, whiteSpace: "nowrap", padding: "1px 6px", ...(r.tag === "DIVERGENT" ? { color: BRIGHT, borderColor: "rgba(255,255,255,0.45)" } : { color: MUTED }) }}>{TAG_TEXT[r.tag]}</span>;
  const cell: React.CSSProperties = { textAlign: "right", fontFamily: MONO, fontSize: 12.5, color: FOG, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const sub: React.CSSProperties = { display: "block", fontFamily: MONO, fontSize: 11, color: MUTED, marginTop: 3 };

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px 12px", flexWrap: "wrap", marginBottom: 10 }}>
        <div role="group" aria-label="Filter coins" className="nx-seg">
          {CROWD_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} className="nx-seg-item nx-hit" onClick={() => setFilter(f.id)} style={{ gap: 5 }}>
              {f.label}{rows.length > 0 && <span style={{ fontFamily: MONO, fontSize: 11, opacity: 0.7 }}>{crowdFilter(rows, f.id).length}</span>}
            </button>
          ))}
        </div>
        <FeedAgeLine entry={table.entry} everyMs={EVERY_MS} />
      </div>

      {shown.length === 0 ? (
        <div className="nx-obsidian-card" role="status" style={{ padding: "16px", fontFamily: UI, fontSize: 13, color: MUTED, lineHeight: 1.5, minHeight: loading ? (isMobile ? 520 : 420) : undefined }}>
          {loading ? "Reading the markets…" : crowdEmpty(rows, filter)}
        </div>
      ) : (
        <div ref={list} className="nx-obsidian-card" style={{ overflow: "hidden" }}>
          <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? 8 : 14, padding: isMobile ? "9px 12px" : "10px 16px" }}>
            <span style={{ ...head, textAlign: "left" }}>Coin</span>
            <span style={head}>Fee (8h)</span>
            {!isMobile && <span style={head}>Percentile</span>}
            <span style={head}>Top wallets</span>
            {!isMobile && <><span style={head}>Open bets</span><span style={head}>24h vol</span></>}
            <span />
          </div>
          {shown.map((r) => {
            const on = open === r.key;
            const h = r.symbol in ranks ? ranks[r.symbol] : undefined;
            const rank = rankText(h);
            return (
              <div key={r.key} data-coin={r.key} style={{ borderTop: `1px solid ${C.border}`, scrollMarginTop: 80 }}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.key)}
                  style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? 8 : 14, alignItems: "center", width: "100%", minHeight: 54, padding: isMobile ? "8px 12px" : "9px 16px", textAlign: "left", cursor: "pointer", background: on ? "rgba(255,255,255,0.025)" : "none", border: "none", color: "inherit" }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <CoinLogo coin={r.label} size={15} />
                      <span style={{ fontFamily: MONO, fontSize: 13.5, fontWeight: 600, color: BRIGHT, whiteSpace: "nowrap" }}>{r.label}</span>
                      {!isMobile && tagOf(r)}
                    </span>
                    <span style={{ ...sub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{isMobile && r.tag ? tagOf(r) : r.paysText}</span>
                  </span>
                  <span style={cell}>
                    <EveryTag every={r.every} /><span style={{ color: r.past ? SIGNAL.watch : r.high ? BRIGHT : FOG, fontWeight: r.high ? 600 : 400 }}>{r.feeText}</span>
                    {isMobile && <span style={sub}>{rank}</span>}
                  </span>
                  {!isMobile && <span style={cell}>{rank}</span>}
                  <span style={{ ...cell, color: r.side ? BRIGHT : r.wallets ? FOG : MUTED }}>
                    {r.walletsText}{r.wallets && <LeanMark p={leanPoint(r.wallets)} />}
                  </span>
                  {!isMobile && <><span style={cell}>{usdShort(r.oiUsd)}</span><span style={cell}>{usdShort(r.volUsd)}</span></>}
                  <ChevronDown size={14} strokeWidth={2} aria-hidden="true" style={{ color: MUTED, transform: on ? "rotate(180deg)" : undefined, transition: "transform 160ms ease-out" }} />
                </button>
                {on && <OpenRow r={r} live={live[r.symbol] ?? null} history={h ?? null} now={now} isMobile={isMobile}
                  onFull={() => setReading(r.key)} onTrade={() => navigate(`/perp/${r.symbol}`)}
                  // The other side of a high fee, as a SUGGESTION the trader commits in the Thesis Engine; the two inputs ride as facts.
                  onCall={() => { const fade: Side = r.pays === "LONG" ? "SHORT" : "LONG"; handOffCall(r.symbol, fade, navigate, "crowd-smart", { chosen: false, facts: { f: r.yr == null ? null : Math.round(r.yr * 10) / 10, fade, s: r.side && r.wallets ? r.wallets[r.side === "LONG" ? "long" : "short"] : null, ss: r.side } }); }} />}
              </div>
            );
          })}
        </div>
      )}

      <button type="button" className="nx-text-action" aria-expanded={note} onClick={() => setNote((v) => !v)}
        style={{ marginTop: 10, minHeight: 32, fontFamily: UI, fontSize: 12.5, color: FOG, background: "none", border: "none", padding: 0, cursor: "pointer" }}>What the columns mean {note ? "▴" : "▾"}</button>
      {note && <p style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: MUTED, margin: "4px 0 0", maxWidth: 680 }}>{CROWD_NOTE}</p>}
    </div>
  );
}

function OpenRow({ r, live, history, now, isMobile, onFull, onTrade, onCall }: {
  r: Row; live: unknown; history: unknown; now: number; isMobile: boolean; onFull: () => void; onTrade: () => void; onCall: () => void;
}) {
  const lines = feeSchedule(r, { live, history, now } as never) as { label: string; value: string }[];
  const why = tagLine(r) as string | null;
  const pill: React.CSSProperties = { fontFamily: UI, fontSize: 12.5, fontWeight: 600, minHeight: 40, padding: "0 14px", color: FOG, flex: isMobile ? "1 1 auto" : undefined, whiteSpace: "nowrap" };
  return (
    <div className="nx-fade-in" style={{ padding: isMobile ? "2px 12px 14px" : "2px 16px 16px" }}>
      {why && <div style={{ fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.45, marginBottom: 8 }}>{why}</div>}
      <dl style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: isMobile ? 0 : "0 28px", margin: 0 }}>
        {lines.map((l) => (
          <div key={l.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: `1px solid ${C.border}` }}>
            <dt style={{ fontFamily: UI, fontSize: 12.5, color: MUTED, flexShrink: 0 }}>{l.label}</dt>
            <dd style={{ margin: 0, fontFamily: MONO, fontSize: 12, color: FOG, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.value}</dd>
          </div>
        ))}
      </dl>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <button type="button" className="nx-pill-silver" onClick={onTrade} style={{ ...pill, color: BRIGHT }}>Trade {r.label}</button>
        {r.high && <button type="button" className="nx-pill-dark" onClick={onCall} style={pill}>Draft a call</button>}
        <button type="button" className="nx-pill-dark" onClick={() => openMarket(r.key)} style={pill}>Open {r.label}</button>
        {r.fullRead && <button type="button" className="nx-pill-dark" onClick={onFull} style={pill}>Charts and history <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", marginLeft: 4, flexShrink: 0 }} /></button>}
      </div>
    </div>
  );
}

export default CrowdBoard;
