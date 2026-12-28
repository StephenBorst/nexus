// VENUES (Lab home lens, 2026-11-15): the same coin's funding on Orderly, Hyperliquid and OKX, annualized the same way,
// biggest gap first. One request (GET /intel/funding-venues, 5 min cache); rules app/lib/crossFunding.mjs (tested).
// An input, not a trade: the note says why a gap isn't free. A tap on a coin opens its drawer.
import { useEffect, useState } from "react";
import { L as C, MONO, UI } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { CoinLink } from "@/components/CoinLink";
import { VENUE_NOTE, venueColumns, unreadVenueNames } from "@/lib/crossFunding.mjs";
import { SideWords } from "@/components/SideWords";

const AGENT_API = "https://og.nexustradinglabs.com";
type Row = { coin: string; orderly: number; hyperliquid: number | null; okx: number | null; gap: number | null };
// Signed to one decimal; a value that rounds to 0.0 carries no sign.
const signed = (v: number) => { const t = Math.abs(v).toFixed(1); return t === "0.0" ? t : `${v > 0 ? "+" : "−"}${t}`; };
const cell = (v: number | null) => (v == null ? "—" : `${signed(v)}%`);

export function FundingVenues() {
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<{ rows: Row[]; unread: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    sharedJson(`${AGENT_API}/intel/funding-venues`)
      .then((j) => { if (alive) { if (j?.rows) setBoard(j); else setFailed(true); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  if (failed) return <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, padding: "8px 0" }}>Venue funding is unread right now.</div>;
  if (!board) return <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted, padding: "8px 0" }}>Reading Orderly, Hyperliquid and OKX…</div>;

  const compared = board.rows.filter((r) => r.gap != null);
  const shown = all ? compared : compared.slice(0, 10);
  // An unread venue's column folds (its name rides the line above); a venue with any number keeps its column.
  const venues = venueColumns(board.unread, board.rows);
  const cols = isMobile ? `44px repeat(${1 + venues.length}, minmax(0, 1fr)) 50px` : `90px repeat(${1 + venues.length}, minmax(0, 1fr)) 110px`;
  const head = { fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.1em", color: C.text.muted, textTransform: "uppercase" as const };
  const num = { fontFamily: MONO, fontSize: isMobile ? 11.5 : 12.5, color: C.text.fog, textAlign: "right" as const, whiteSpace: "nowrap" as const };

  return (
    <div className="nx-obsidian-card" style={{ padding: isMobile ? "12px" : "14px 16px" }}>
      <div style={{ fontFamily: UI, fontSize: isMobile ? 12 : 13, color: C.text.fog, lineHeight: 1.45, marginBottom: isMobile ? 8 : 10 }}><SideWords text={"Annual funding, + = longs pay. Gap = Orderly minus the other venues’ average."} />{board.unread.length ? <span style={{ color: C.text.muted }}> Unread right now: {unreadVenueNames(board.unread)}.</span> : null}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? "0 4px" : "0 8px", padding: "0 0 6px", borderBottom: `1px solid ${C.border}` }}>
        <span style={head}>Coin</span>
        <span style={{ ...head, textAlign: "right" }}>Orderly</span>
        {venues.map((v) => <span key={v.id} style={{ ...head, textAlign: "right" }}>{isMobile ? v.short : v.name}</span>)}
        <span style={{ ...head, textAlign: "right" }}>Gap</span>
      </div>
      {shown.length === 0 ? (
        <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, padding: "10px 0" }}>No other venue lists these markets right now.</div>
      ) : shown.map((r) => (
        <div key={r.coin} style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? "0 4px" : "0 8px", alignItems: "baseline", padding: "9px 0", borderBottom: `1px solid ${C.border}` }}>
          <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: C.text.bright, flexShrink: 0 }}><CoinLink coin={r.coin}>{r.coin}</CoinLink></span>
          <span style={num}>{cell(r.orderly)}</span>
          {venues.map((v) => <span key={v.id} style={num}>{cell(r[v.id as "hyperliquid" | "okx"])}</span>)}
          <span style={{ ...num, color: Math.abs(r.gap ?? 0) >= 5 ? C.text.bright : C.text.muted, fontWeight: Math.abs(r.gap ?? 0) >= 5 ? 700 : 400 }}>{r.gap == null ? "—" : signed(r.gap)}</span>
        </div>
      ))}
      {compared.length > 10 && (
        <button type="button" className="nx-pill-dark" onClick={() => setAll((v) => !v)} style={{ marginTop: 10, padding: "0 14px", minHeight: 36, fontFamily: UI, fontSize: 12.5, fontWeight: 500, color: C.text.fog }}>
          {all ? "Show fewer" : `Show all ${compared.length}`}
        </button>
      )}
      <div style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, lineHeight: 1.5, marginTop: 10 }}><SideWords text={VENUE_NOTE} /> Not measured.</div>
    </div>
  );
}

export default FundingVenues;
