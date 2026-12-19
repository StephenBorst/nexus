// Ranks → "Verified X": X handles whose holder proved control of the account, ranked ONLY on the calls the verified
// wallet itself posted (rules app/lib/xHandle.mjs verifiedLeaderboard, route lab-api GET /x/leaderboard; the same
// cached index /feed/x/:handle reads, so the board and the handle page print the same numbers). Community imports never
// count here. Below the closed-call floor a handle is listed unranked with what it still needs. A row opens
// /feed/x/:handle. Words come finished from xBoardRowView; this file formats nothing. Ink only, except Net R.

import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui";
import { C } from "@/config/theme";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { X_BOARD_LINE, X_RANK_MIN_CLOSED, VERIFIED_LABEL, xBoardRowView, parseHandleLookup } from "@/lib/xHandle.mjs";

const API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

type BoardRow = {
  handle: string; display: string; wallet: string; total: number; closed: number; wins: number; losses: number; open: number;
  winRate: number | null; netR: number | null; rank: number | null; needs?: number; needsLine?: string;
};
type Board = { ranked: BoardRow[]; unranked: BoardRow[]; min: number };
type View = ReturnType<typeof xBoardRowView>;

const toneColor = (t: View["netTone"]) => (t === "pos" ? C.pos : t === "neg" ? C.neg : C.text.fog);

function Row({ v, mobile }: { v: View; mobile: boolean }) {
  const badge = (
    <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 500, color: C.text.fog, border: `1px solid ${C.border}`, borderRadius: 10, padding: "1px 7px", whiteSpace: "nowrap" }}>
      ✓ {VERIFIED_LABEL}
    </span>
  );
  const stat = (label: string, value: string, color: string = C.text.bright) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: mobile ? "flex-start" : "flex-end", minWidth: 0 }}>
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.muted }}>{label}</span>
      <span style={{ fontFamily: MONO, fontSize: 13, color, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
  return (
    <Link to={v.href} aria-label={`${v.handle} record`} style={{
      display: "flex", flexWrap: mobile ? "wrap" : "nowrap", alignItems: "center", gap: mobile ? "8px 12px" : 14,
      background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px", textDecoration: "none", minWidth: 0,
    }}>
      <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, minWidth: 28, flexShrink: 0, textAlign: "center", color: v.note ? C.text.faint : C.text.bright }}>{v.rank}</div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
        <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright, overflowWrap: "anywhere" }}>{v.handle}</span>
        {badge}
        {v.note && <span style={{ flexBasis: "100%", fontFamily: UI, fontSize: 12, color: C.text.muted }}>{v.note}</span>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: mobile ? "56px 56px auto" : "64px 56px 84px", gap: mobile ? 18 : 16, flexShrink: 0, ...(mobile ? { width: "100%", paddingLeft: 40, boxSizing: "border-box" as const } : {}) }}>
        {stat("CLOSED", v.closed)}
        {stat("WIN %", v.winRate)}
        {stat("NET R", v.netR, toneColor(v.netTone))}
      </div>
    </Link>
  );
}

export default function XAuthorsBoard() {
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [handleInput, setHandleInput] = useState("");
  const [inputErr, setInputErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyBoardLink = () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/feed?board=x` : "https://nexustradinglabs.com/feed?board=x";
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  const submitLookup = () => {
    const raw = handleInput.trim();
    if (!raw) {
      setInputErr("Enter an X handle, e.g. @handle");
      return;
    }
    const clean = parseHandleLookup(raw);
    if (!clean) {
      setInputErr("Enter an X handle, e.g. @handle");
      return;
    }
    setInputErr(null);
    navigate(`/feed/x/@${clean}`);
  };

  useEffect(() => {
    let live = true;
    fetch(`${API}/x/leaderboard`)
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!live) return;
        if (!r.ok || !j || !Array.isArray(j.ranked) || !Array.isArray(j.unranked)) { setErr(j?.hint || "The verified X board didn’t load. Nothing is ranked until it does."); return; }
        setBoard(j as Board);
      })
      .catch(() => { if (live) setErr("The verified X board didn’t load. Nothing is ranked until it does."); });
    return () => { live = false; };
  }, []);

  const lookupBar = (
    <div style={{ marginBottom: 14 }}>
      <form onSubmit={(e) => { e.preventDefault(); submitLookup(); }} style={{ display: "flex", gap: 8, width: "100%", boxSizing: "border-box" }}>
        <input
          value={handleInput}
          onChange={(e) => {
            setHandleInput(e.target.value);
            if (inputErr) setInputErr(null);
          }}
          placeholder="Look up @handle"
          inputMode="text"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Look up X handle"
          style={{
            flex: 1, minWidth: 0, width: "100%", boxSizing: "border-box",
            background: C.surface, border: `1px solid ${inputErr ? C.neg : C.border}`, borderRadius: 10,
            padding: "8px 12px", color: C.text.bright, fontFamily: UI, fontSize: mobile ? 16 : 13,
          }}
        />
        <Button onClick={submitLookup} size="sm" style={{ flexShrink: 0, minHeight: 36 }}>
          Go
        </Button>
      </form>
      {inputErr && (
        <div role="status" style={{ fontFamily: UI, fontSize: 12, color: C.neg, marginTop: 4, marginLeft: 2, lineHeight: 1.4 }}>
          {inputErr}
        </div>
      )}
    </div>
  );

  const note = <p style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: C.text.muted, margin: "0 2px 10px" }}>{X_BOARD_LINE}</p>;

  if (err) return <>{lookupBar}{note}<div style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, padding: "12px 2px" }}>{err}</div></>;
  if (!board) return <>{lookupBar}{note}<div style={{ fontFamily: MONO, fontSize: 10, color: C.text.faint, padding: "12px 2px" }}>LOADING VERIFIED X AUTHORS…</div></>;

  const min = board.min || X_RANK_MIN_CLOSED;
  const head = board.ranked.length
    ? `${board.ranked.length} ranked · ${board.unranked.length} building · ${min} closed calls to rank`
    : board.unranked.length
      ? `Nobody ranked yet · ${board.unranked.length} verified · ${min} closed calls to rank`
      : "No verified X authors yet. Claim your handle on its record page to appear here.";

  return (
    <>
      {lookupBar}
      {note}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "0 2px 8px", flexWrap: "wrap" }}>
        <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>{head}</div>
        <Button size="sm" variant="ghost" onClick={copyBoardLink} style={{ padding: "3px 8px", fontSize: 11 }}>
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {board.ranked.map((r) => { const v = xBoardRowView(r); return <Row key={v.key} v={v} mobile={mobile} />; })}
      </div>
      {board.unranked.length > 0 && (
        <>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", color: C.text.muted, margin: "14px 2px 8px" }}>NOT RANKED YET</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {board.unranked.map((r) => { const v = xBoardRowView(r); return <Row key={v.key} v={v} mobile={mobile} />; })}
          </div>
        </>
      )}
    </>
  );
}
