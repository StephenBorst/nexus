// CROWD (Lab · Market boards; borst 2026-12-24): one row a coin. It replaced two boards about the same coin, "Crowd fee" and
// "Crowd vs top wallets": the fee per 8h and where it ranks among the coin's own past charges, beside how many tracked
// wallets sit short and long, and one tag where the two disagree. A tap opens the coin in a sheet (CrowdSheet.tsx, borst
// 2026-12-25): Trade and Call, the fee's schedule and the expected range, and the full funding read. The list sits on the page
// itself with hairlines between rows, as Every market does.
// Rules and every string: app/lib/crowdBoard.mjs (tested). No new source; the ranks are Orderly's own past charges.
import { ChevronRight } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { L as C, MONO, UI, SIGNAL } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { CoinLogo } from "@/components/CoinLogo";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useFeeHistory } from "@/hooks/useFeeHistory";
import { TABLE_URL, TABLE_COPY, tableOk, FEES_URL, FEES_COPY, feesOk } from "@/lib/feedSources.mjs";
import { CROWD_FILTERS, CROWD_NOTE, TAG_TEXT, crowdEmpty, crowdFilter, crowdRows, rankText } from "@/lib/crowdBoard.mjs";
import { usdShort, leanPoint } from "@/lib/marketTable.mjs";
import { handOffCall } from "@/lib/callHandoff";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { EveryTag, LeanMark } from "./marketMarks";

// One coin, opened: loaded on the first tap.
const CrowdSheet = lazy(() => import("./CrowdSheet"));

const EVERY_MS = 90_000;
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Side = "LONG" | "SHORT";
export type CrowdRow = {
  key: string; symbol: string; label: string; fee: number | null; yr: number | null; pays: Side | null; high: boolean; tag: "DIVERGENT" | "SAME" | null;
  wallets: { long: number; short: number; side: string } | null; side: Side | null; oiUsd: number | null; volUsd: number | null; past: boolean;
  feeText: string; paysText: string; walletsText: string; every: string | null; fullRead: boolean;
};

type Row = CrowdRow;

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
  const play = (params.get("play") || "").toUpperCase(); // a shared read's link names its coin: that coin opens
  const [open, setOpen] = useState<string | null>(play || null);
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

  // The coin in the sheet. A re-read can drop a coin from the board while it is open: the sheet keeps the last row it had.
  const last = useRef<Row | null>(null);
  const picked = open ? rows.find((r) => r.key === open) ?? (last.current?.key === open ? last.current : null) : null;
  last.current = picked;
  const close = () => setOpen(null);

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
        <div role="status" style={{ padding: "14px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: MUTED, lineHeight: 1.5, minHeight: loading ? (isMobile ? 520 : 420) : undefined }}>
          {loading ? "Reading the markets…" : crowdEmpty(rows, filter)}
        </div>
      ) : (
        <div ref={list} style={{ borderBottom: `1px solid ${C.border}` }}>
          <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? 8 : 14, padding: isMobile ? "8px 0" : "9px 8px" }}>
            <span style={{ ...head, textAlign: "left" }}>Coin</span>
            <span style={head}>Fee</span>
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
                <button type="button" className="nx-row-tap" aria-haspopup="dialog" aria-expanded={on} onClick={() => setOpen(r.key)}
                  style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? 8 : 14, alignItems: "center", width: "100%", minHeight: 54, padding: isMobile ? "8px 0" : "9px 8px", textAlign: "left", cursor: "pointer", border: "none", color: "inherit" }}>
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
                  <ChevronRight size={14} strokeWidth={2} aria-hidden="true" style={{ color: MUTED }} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button type="button" className="nx-text-action" aria-expanded={note} onClick={() => setNote((v) => !v)}
        style={{ marginTop: 10, minHeight: 32, fontFamily: UI, fontSize: 12.5, color: FOG, background: "none", border: "none", padding: 0, cursor: "pointer" }}>What the columns mean {note ? "▴" : "▾"}</button>
      {note && <p style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: MUTED, margin: "4px 0 0", maxWidth: 680 }}>{CROWD_NOTE}</p>}

      {picked && (() => {
        const r = picked, h = r.symbol in ranks ? ranks[r.symbol] : undefined;
        // The other side of a high fee, as a SUGGESTION the trader commits in the Thesis Engine; the two inputs ride as facts.
        const fade: Side = r.pays === "LONG" ? "SHORT" : "LONG";
        const facts = { f: r.yr == null ? null : Math.round(r.yr * 10) / 10, fade, s: r.side && r.wallets ? r.wallets[r.side === "LONG" ? "long" : "short"] : null, ss: r.side };
        return (
          <Suspense fallback={null}>
            <CrowdSheet key={r.key} r={r} rank={rankText(h)} live={live[r.symbol] ?? null} history={h ?? null} now={now} isMobile={isMobile} onClose={close}
              onTrade={() => navigate(`/perp/${r.symbol}`)}
              onCall={() => { close(); handOffCall(r.symbol, fade, navigate, "crowd-smart", { chosen: false, facts }); }}
              onSide={(side) => { close(); handOffCall(r.symbol, side, navigate, "crowd-smart", { facts: r.high ? facts : {} }); }}
              onOpen={() => { close(); openMarket(r.key); }} />
          </Suspense>
        );
      })()}
    </div>
  );
}

export default CrowdBoard;
