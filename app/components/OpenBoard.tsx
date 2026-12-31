// The open board (open observatory step 3, 2026-12-22): every paper bot as one row, what it made this week, over 30 days and
// since it started, its win rate beside the rate it needed, how many trades that is, and what it holds now. The coin flip and
// the family-agreement bot sit under it, never in the ranking or a total. Rows come finished from GET /signals/story
// (openBoard.mjs), the same payload as the story line and the family radar, so the three always agree. No stage and no verdict
// on a row; what real money would take is one tap inside. Order and filters: openBoardView.mjs. Row heights are exact
// (labReserve.mjs) and the reading state holds the same room, so nothing under the board moves when it lands.
import { lazy, Suspense, useMemo, useState } from "react";
import { C, MONO, UI, sideColor } from "@/config/theme";
import { useStory, toneInk, type BoardRow, type Tone } from "@/components/MarketStory";
import { pressKey } from "@/utils/a11y";
import { BOARD_COLUMNS, BOARD_FIRST, BOARD_NOTE, BOARD_TITLE, DIRECTIONS, YARDSTICK_NOTE, YARDSTICK_TITLE, filterBoard, sortBoard } from "@/lib/openBoardView.mjs";
import { BOARD_HEAD_H, BOARD_ROW_H, YARD_TITLE_H, openBoardMinHeight } from "@/lib/labReserve.mjs";
import { SideWords } from "@/components/SideWords";

// Read only when a row opens: it carries the real-money rules, which a first screen never needs.
const OpenBoardDetail = lazy(() => import("./OpenBoardDetail"));

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;
const GRID = "minmax(0, 1fr) 72px 72px 72px 166px 52px 86px";
const num = { fontFamily: MONO, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;
type Money = { usd: string; tone: Tone } | null;
const Usd = ({ m, size = 13, weight = 500 }: { m: Money; size?: number; weight?: number }) => <span style={{ ...num, fontSize: size, fontWeight: weight, color: m ? toneInk(m.tone) : MUTED }}>{m ? m.usd : "—"}</span>;

function Pick({ label, value, options, onChange }: { label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
      style={{ flex: "0 1 auto", minWidth: 0, height: 36, padding: "0 8px", borderRadius: 6, border: `1px solid ${C.borderStrong}`, background: C.inset, color: sideColor(value, BRIGHT), fontFamily: UI, fontSize: 12.5 }}>
      {options.map((o) => <option key={o.id} value={o.id} style={{ color: sideColor(o.id, BRIGHT) }}>{o.label}</option>)}
    </select>
  );
}

function Row({ r, isMobile, open, onToggle }: { r: BoardRow; isMobile: boolean; open: boolean; onToggle: () => void }) {
  const h = isMobile ? BOARD_ROW_H.mobile : BOARD_ROW_H.desktop;
  const name = <div style={{ fontFamily: UI, fontSize: 14, lineHeight: "18px", fontWeight: 600, color: BRIGHT, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: isMobile ? 2 : 1, WebkitBoxOrient: "vertical" }} title={r.name}><SideWords text={r.name} /></div>;
  const rate = r.unread ? "unread right now" : r.rate;
  return (
    <div style={{ borderTop: `1px solid ${C.border}`, background: open ? C.surfaceAlt : undefined }}>
      <div role="row" tabIndex={0} aria-expanded={open} onClick={onToggle} onKeyDown={pressKey(onToggle)}
        style={{ cursor: "pointer", height: h, boxSizing: "border-box", padding: isMobile ? "10px 12px" : "0 14px", ...(isMobile ? { display: "grid", alignContent: "space-between" } : { display: "grid", gridTemplateColumns: GRID, columnGap: 12, alignItems: "center" }) }}>
        {isMobile ? (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, height: 36 }}><SideWords text={name} /><Usd m={r.d7} size={16} weight={600} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontFamily: UI, fontSize: 12, lineHeight: "18px", color: MUTED, whiteSpace: "nowrap" }}>
              <span>30 days <Usd m={r.d30} size={12} /></span><span>all time <Usd m={r.all} size={12} /></span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, ...num, fontSize: 11, lineHeight: "18px", color: FOG, overflow: "hidden" }}>
              <span>{rate}{r.closed ? ` · ${r.closed} trade${r.closed === 1 ? "" : "s"}` : ""}</span><span style={{ color: MUTED }}><SideWords text={r.open} /></span>
            </div>
          </>
        ) : (
          <>
            <div role="rowheader" style={{ minWidth: 0 }}><SideWords text={name} /><div style={{ fontFamily: UI, fontSize: 12, lineHeight: "16px", color: MUTED }}><SideWords text={r.style ?? "To compare against"} /></div></div>
            {[r.d7, r.d30, r.all].map((m, i) => <div role="cell" key={i} style={{ textAlign: "right" }}><Usd m={m} weight={i ? 500 : 600} /></div>)}
            <div role="cell" style={{ ...num, textAlign: "right", fontSize: 11.5, color: FOG }}>{rate}</div>
            <div role="cell" style={{ ...num, textAlign: "right", fontSize: 12, color: FOG }}>{r.closed ?? "—"}</div>
            <div role="cell" style={{ ...num, textAlign: "right", fontSize: 11.5, color: r.open ? BRIGHT : MUTED }}><SideWords text={r.open ?? "flat"} /></div>
          </>
        )}
      </div>
      {open && <Suspense fallback={<div style={{ padding: "0 14px 14px", fontFamily: UI, fontSize: 13, color: MUTED }}>Reading…</div>}><OpenBoardDetail r={r} isMobile={isMobile} /></Suspense>}
    </div>
  );
}

export default function OpenBoard({ isMobile, action }: { isMobile: boolean; action?: React.ReactNode }) {
  const { story } = useStory();
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "d7", dir: "desc" });
  const [family, setFamily] = useState("all");
  const [direction, setDirection] = useState("all");
  const [all, setAll] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const board = story?.board; // a copy saved before the board existed has none: it reads as still reading
  const rows = useMemo(() => (board ? filterBoard(sortBoard(board.rows, sort.key, sort.dir), { family, direction }) as BoardRow[] : []), [board, sort, family, direction]);
  const shown = all ? rows : rows.slice(0, BOARD_FIRST);
  const tap = (key: string) => setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
  const line = (r: BoardRow) => <Row key={r.axis} r={r} isMobile={isMobile} open={openRow === r.axis} onToggle={() => setOpenRow(openRow === r.axis ? null : r.axis)} />;
  const families = [{ id: "all", label: "All styles" }, ...(story?.families ?? []).map((f) => ({ id: f.key, label: f.name }))];
  const picks = <><Pick label="Style" value={family} options={families} onChange={setFamily} /><Pick label="Side" value={direction} options={DIRECTIONS} onChange={setDirection} /></>;
  return (
    <section id="open-board" aria-labelledby="open-board-title" style={{ scrollMarginTop: 96 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px 14px", marginBottom: 8 }}>
        <h2 id="open-board-title" style={{ margin: 0, fontFamily: UI, fontSize: isMobile ? 20 : 22, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>{BOARD_TITLE}</h2>
        {action}
        <p style={{ margin: 0, flexBasis: "100%", fontFamily: UI, fontSize: 12.5, lineHeight: "18px", minHeight: isMobile ? 54 : 18, color: FOG }}>{BOARD_NOTE}</p>
      </div>
      <div role="table" aria-label="Every paper strategy" aria-busy={!board && story !== null} className="nx-obsidian" style={{ overflow: "hidden", minHeight: !board && story !== null ? openBoardMinHeight(isMobile, BOARD_FIRST) : undefined }}>
        {!board && <div role="status" style={{ padding: 14, fontFamily: UI, fontSize: 13, color: MUTED }}>{story === null ? "Couldn’t read the paper strategies right now. It retries on its own." : "Reading the paper strategies…"}</div>}
        {board && (
          <>
            {isMobile ? (
              <div style={{ height: BOARD_HEAD_H.mobile, boxSizing: "border-box", padding: "10px 12px", display: "flex", flexWrap: "wrap", gap: 4, alignContent: "space-between" }}>
                <div style={{ display: "flex", gap: 8, flexBasis: "100%" }}>{picks}</div>
                <div style={{ display: "flex", gap: 8, flexBasis: "100%", alignItems: "center", fontFamily: UI, fontSize: 12.5, color: MUTED }}>Sort by
                  <Pick label="Sort by" value={sort.key} options={BOARD_COLUMNS.map((c) => ({ id: c.key, label: c.label }))} onChange={(key) => setSort({ key, dir: "desc" })} />
                </div>
              </div>
            ) : (
              <div role="row" style={{ display: "grid", gridTemplateColumns: GRID, columnGap: 12, alignItems: "center", height: BOARD_HEAD_H.desktop, boxSizing: "border-box", padding: "0 14px" }}>
                <div role="columnheader" style={{ display: "flex", gap: 8 }}>{picks}</div>
                {BOARD_COLUMNS.map((c) => (
                  <div role="columnheader" key={c.key} aria-sort={sort.key === c.key ? (sort.dir === "desc" ? "descending" : "ascending") : "none"} style={{ textAlign: "right" }}>
                    <button type="button" title={"tip" in c ? c.tip : undefined} onClick={() => tap(c.key)} style={{ background: "none", border: "none", padding: "8px 0", cursor: "pointer", fontFamily: UI, fontSize: 12, whiteSpace: "nowrap", color: sort.key === c.key ? BRIGHT : MUTED }}>{c.label}{sort.key === c.key ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}</button>
                  </div>
                ))}
                <div role="columnheader" style={{ textAlign: "right", fontFamily: UI, fontSize: 12, color: MUTED }}>Holding</div>
              </div>
            )}
            {shown.map(line)}
            {rows.length === 0 && <div role="status" style={{ padding: 14, borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: MUTED }}>No engine fits both filters.</div>}
            {rows.length > BOARD_FIRST && (
              <button type="button" onClick={() => setAll(!all)} style={{ display: "block", width: "100%", height: 44, background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG }}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>
            )}
            <div style={{ height: YARD_TITLE_H, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 10, padding: isMobile ? "0 12px" : "0 14px", borderTop: `1px solid ${C.borderStrong}`, background: C.surfaceAlt, fontFamily: UI, fontSize: 12, color: MUTED, whiteSpace: "nowrap", overflow: "hidden" }}>
              <span style={{ fontWeight: 600, color: FOG }}>{YARDSTICK_TITLE}</span>{!isMobile && YARDSTICK_NOTE}
            </div>
            {board.yardsticks.map(line)}
          </>
        )}
      </div>
    </section>
  );
}
