// The Intel page, visual-first (borst 2026-11-21, same rules as /proof; rules in app/lib/intelTape.mjs).
// Marks against stated lines, never bars that fill toward a goal. Colour = state only: past a line or at an extreme
// = SIGNAL.watch, unread = faint, everything else ink. No green/red here (no R, no outcome on this page's inputs).
// Nothing is added up into a call; every number keeps its source.
import { Bolt } from "@/components/Bolt";
import { C, LAB_SIGNAL as SIGNAL, sideColor } from "@/config/theme";
import {
  FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT, OI_CONC_X, OI_ELEV_X, PCT_HIGH, PCT_LOW, LS_HEAVY_LONG, LS_HEAVY_SHORT,
  fearGreedMark, stretchedCount, breadthSplit, lineTrack, ratioMark, percentileState, flagLabel, flagShort, flagLine, lsWords, fmtUsdCompact,
} from "@/lib/intelTape.mjs";
import { pressKey } from "@/utils/a11y";
import { NOT_GRADED_CHIP } from "@/lib/notGradedChip.mjs";
import { SideWords } from "@/components/SideWords";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: TICK } = C.text;
const MUTED = FOG, FAINT = FOG;
const WATCH = SIGNAL.watch;

export const fmtFunding = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(4)}%`;
export const fmtOI = (v: number): string => fmtUsdCompact(v); // $480.4K, never a raw $480400

export type Asset = { name: string; symbol: string; funding: number; oi: number; volume: number; markPx: number; change24h?: number | null };
type FG = { value: number; label: string } | null;

const cap: React.CSSProperties = { fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED };

// A rail with a dot (now) and ticks (the stated lines). Fixed scale; never fills. `split` = the rail is two shares of one
// whole, divided at the dot: longs in green on the left, shorts in red on the right.
function Rail({ pos, ticks = [], dot = BRIGHT, beyond = false, height = 12, split = false }: { pos: number | null; ticks?: number[]; dot?: string; beyond?: boolean; height?: number; split?: boolean }) {
  return (
    <span style={{ position: "relative", display: "block", height }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: height / 2 - 1, height: 2, borderRadius: 1, background: split && pos != null ? sideColor("SHORT") : C.border }} />
      {split && pos != null && <span style={{ position: "absolute", left: 0, right: `${100 - pos}%`, top: height / 2 - 1, height: 2, borderRadius: 1, background: sideColor("LONG") }} />}
      {ticks.map((t, i) => <span key={i} style={{ position: "absolute", left: `${t}%`, top: 0, bottom: 0, width: 2, marginLeft: -1, background: TICK }} />)}
      {pos != null && <span style={{ position: "absolute", top: "50%", left: `${pos}%`, width: 9, height: 9, margin: "-4.5px 0 0 -4.5px", borderRadius: "50%", background: dot, boxShadow: `0 0 0 2px ${C.canvas}` }} />}
      {beyond && <span aria-hidden style={{ position: "absolute", right: -2, top: height / 2 - 7, fontFamily: MONO, fontSize: 10, color: dot }}>▸</span>}
    </span>
  );
}

// ── The strip: three visuals only, and the one line ──────────────────────────────────────────
export function IntelStrip({ fg, assets, isMobile }: { fg: FG; assets: Asset[] | null; isMobile: boolean }) {
  const f = fearGreedMark(fg);
  const b = breadthSplit(assets);
  const s = stretchedCount(assets ?? []);
  const label: React.CSSProperties = { ...cap, whiteSpace: "nowrap", ...(isMobile ? { fontSize: 8.5, letterSpacing: "0.08em" } : {}) };
  // three cells in one obsidian housing, split by hairlines on desktop (i = 0, 1, 2)
  const cell = (i: number): React.CSSProperties => ({ display: "flex", flexDirection: "column", gap: 6, minWidth: 0,
    ...(isMobile || i === 0 ? {} : { borderLeft: `1px solid ${C.border}`, paddingLeft: 20 }), ...(isMobile || i === 2 ? {} : { paddingRight: 20 }) });
  return (
    <section aria-label="The market now" className="nx-obsidian" style={{
      padding: isMobile ? "10px 10px 8px" : "14px 20px 10px", marginBottom: 14,
      ...(isMobile ? {} : { position: "sticky" as const, top: "var(--nx-lab-stick, 0px)", zIndex: 5 }),
    }}>
      <span aria-hidden className="nx-sheen-panel" style={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" }} />
      <div style={{ position: "relative" }}>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "0.95fr 1.25fr 0.85fr" : "1fr 1.2fr 0.8fr", gap: isMobile ? 8 : 0, minWidth: 0 }}>
        <div style={cell(0)} title="Market sentiment index from 0 (fear) to 100 (greed).">
          <span style={label}>Fear / Greed</span>
          <span style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "baseline", gap: isMobile ? 2 : 8 }}>
            <span style={{ fontFamily: MONO, fontSize: isMobile ? 17 : 20, color: f ? (f.extreme ? WATCH : BRIGHT) : FAINT, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{f ? f.value : "—"}</span>
            <span style={{ fontFamily: UI, fontSize: isMobile ? 11 : 12, color: MUTED, lineHeight: 1.25 }}>{f ? (isMobile ? f.label : `${f.label} · alternative.me`) : "unread"}</span>
          </span>
          <Rail pos={f ? f.pos : null} dot={f?.extreme ? WATCH : BRIGHT} />
          <span style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 9.5, color: FAINT }}><span>fear 0</span><span>100 greed</span></span>
        </div>
        <div style={cell(1)} title={`The biggest markets by open interest: on how many the longs pay the funding rate, and on how many the shorts do.${b?.flat ? ` On ${b.flat}, nobody pays right now.` : ""}`}>
          <span style={label}>Funding · Orderly</span>
          <span style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "baseline", gap: isMobile ? 2 : 8 }}>
            <span style={{ fontFamily: MONO, fontSize: isMobile ? 17 : 20, color: b ? BRIGHT : FAINT, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{b ? `${b.longs} of ${b.total}` : "—"}</span>
            <span style={{ fontFamily: UI, fontSize: isMobile ? 11 : 12, color: MUTED, lineHeight: 1.25 }}>{b ? "longs pay" : "unread"}</span>
          </span>
          <Rail pos={b ? b.pos : null} split />
          <span style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 9.5, color: FAINT, whiteSpace: "nowrap" }}><span><SideWords text={b ? b.left : "longs"} /></span><span><SideWords text={b ? b.right : "shorts"} /></span></span>
        </div>
        <div style={cell(2)} title={`Past a stated line: funding above +${FUNDING_LONGS_PCT}% or below ${FUNDING_SHORTS_PCT}% per 8h, or open interest above ${OI_ELEV_X}× / ${OI_CONC_X}× 24h volume.`}>
          <span style={label}>Past a line</span>
          <span style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "baseline", gap: isMobile ? 2 : 8 }}>
            <span style={{ fontFamily: MONO, fontSize: isMobile ? 17 : 20, color: !assets ? FAINT : s.total ? WATCH : BRIGHT, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{assets ? s.total : "—"}</span>
            <span style={{ fontFamily: UI, fontSize: isMobile ? 11 : 12, color: MUTED, lineHeight: 1.25 }}>{assets ? `fund ${s.funding} · OI ${s.oi}` : "unread"}</span>
          </span>
        </div>
      </div>
      <div style={{ marginTop: isMobile ? 6 : 8, fontFamily: UI, fontSize: isMobile ? 11 : 12, color: MUTED }}>Public inputs. No strategy records here.</div>
      </div>
    </section>
  );
}

// ── A market past a line: the number, the line as a tick, how far past ─────────────────────────
export function LineCard({ a, onOpen, onTrade, onAgent }: { a: Asset; onOpen: () => void; onTrade: () => void; onAgent: () => void }) {
  const t = lineTrack(a);
  if (!t) return null;
  const num = t.funding ? fmtFunding(a.funding) : `${t.value.toFixed(1)}×`;
  const lineText = t.funding ? `line ${t.kind === "CROWDED_LONGS" ? "+" : "−"}${t.line}%` : `line ${t.line}×`;
  return (
    <div role="button" tabIndex={0} className="nx-obsidian nx-obsidian-interactive" onClick={onOpen} onKeyDown={pressKey(onOpen)} title={`${flagLine(a.name, a)} Not measured. Tap to read every lens on ${a.name}.`}
      style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, minWidth: 0, borderRadius: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: BRIGHT, flexShrink: 0 }}>{a.name}</span>
        <span style={{ fontFamily: UI, fontSize: 12, color: FOG, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><SideWords text={flagLabel(t.kind)} /></span>
        <span className="nx-badge-pill" style={{ marginLeft: "auto", color: MUTED }}>{NOT_GRADED_CHIP}</span>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 24, fontWeight: 600, color: WATCH, fontVariantNumeric: "tabular-nums" }}>{num}</span>
        <span style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>{t.funding ? `per 8h · ${t.side}` : "OI ÷ 24h volume"}</span>
        <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 11, color: MUTED }}>OI {fmtOI(a.oi)}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        <Rail pos={t.nowPos} ticks={[t.linePos]} dot={WATCH} beyond={t.beyond} />
        <span style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 10, color: MUTED }}>
          <span>{lineText}</span><span>{t.times.toFixed(1)}× the line</span>
        </span>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="nx-pill-silver" onClick={(e) => { e.stopPropagation(); onTrade(); }}
          style={{ flex: 1, color: BRIGHT, fontFamily: UI, fontSize: 12.5, fontWeight: 600, minHeight: 44, padding: "0 14px" }}>Trade {a.name} →</button>
        <button type="button" className="nx-pill-dark" onClick={(e) => { e.stopPropagation(); onAgent(); }} title={`Set the agent to watch ${a.name}. It trades your rules.`}
          style={{ color: FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 500, minHeight: 44, padding: "0 14px", flexShrink: 0 }}><Bolt />Agent</button>
      </div>
    </div>
  );
}

// ── A major: funding WITH its percentile, the account ratio bar, a badge when stretched ──────────────
type Ctx = { funding?: { pct?: number | null; days?: number; samples?: number } } | undefined;
export function MajorCard({ sym, a, ctx, ls, onOpen, onAgent }: { sym: string; a: Asset | undefined; ctx: Ctx; ls: number | null; onOpen: () => void; onAgent: () => void }) {
  const pct = ctx?.funding?.pct ?? null;
  const st = percentileState(pct);
  const stretched = st === "high" || st === "low";
  const longShare = ls != null ? Math.min(0.92, ls / (ls + 1)) : null;
  const heavy = ls != null && (ls > LS_HEAVY_LONG || ls < LS_HEAVY_SHORT);
  return (
    <div role="button" tabIndex={0} className="nx-obsidian-card nx-obsidian-interactive" onClick={onOpen} onKeyDown={pressKey(onOpen)} title={`Read every lens on ${sym}`}
      style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, cursor: "pointer", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: BRIGHT }}>{sym}</span>
        {stretched && <span className="nx-badge-pill" style={{ borderColor: WATCH, color: WATCH }}>{st === "high" ? "STRETCHED HIGH" : "STRETCHED LOW"}</span>}
        <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 11, color: MUTED }}>OI {a ? fmtOI(a.oi) : "—"}</span>
      </div>
      {/* Funding never alone: its percentile against its own recorded history beside it. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
          <span style={{ ...cap, fontSize: 9 }}>Funding 8h</span>
          <span style={{ fontFamily: MONO, fontSize: 15, color: a ? (stretched ? WATCH : BRIGHT) : FAINT }}>{a ? fmtFunding(a.funding) : "—"}</span>
          <span style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>{pct != null ? `${pct}th pct` : "percentile unread"}</span>
        </span>
        <Rail pos={pct != null ? Math.max(0, Math.min(100, pct)) : null} ticks={[PCT_LOW, PCT_HIGH]} dot={stretched ? WATCH : BRIGHT} />
        <span style={{ fontFamily: MONO, fontSize: 9.5, color: FAINT }}>
          {pct != null && ctx?.funding?.days ? `vs its last ${ctx.funding.days} days (${ctx.funding.samples} readings) · ticks at ${PCT_LOW}th / ${PCT_HIGH}th` : `ticks at ${PCT_LOW}th / ${PCT_HIGH}th`}
        </span>
      </div>
      {/* The account long/short ratio, kept as it was: a count of OKX accounts, not of size. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }} title="OKX accounts with a position: the share that are long. A count of accounts, not of size.">
        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ ...cap, fontSize: 9 }}>Accounts <span style={{ color: sideColor("LONG") }}>L</span>/<span style={{ color: sideColor("SHORT") }}>S</span> · OKX</span>
          <span style={{ fontFamily: MONO, fontSize: 10.5, color: ls == null ? FAINT : heavy ? BRIGHT : FOG }}><SideWords text={ls == null ? "unread" : `${ls.toFixed(2)} · ${lsWords(ls).toLowerCase()}`} /></span>
        </span>
        <span style={{ display: "flex", height: 6, borderRadius: 9999, overflow: "hidden", gap: 1 }}>
          <span style={{ flex: longShare ?? 0.5, background: sideColor("LONG"), opacity: ls != null ? 0.8 : 0.2 }} />
          <span style={{ flex: longShare != null ? 1 - longShare : 0.5, background: sideColor("SHORT"), opacity: ls != null ? 0.8 : 0.2 }} />
        </span>
        <span style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 10, color: MUTED }}>
          <span><span style={{ color: sideColor("LONG") }}>L</span> {longShare != null ? `${Math.round(longShare * 100)}%` : "—"}</span><span><span style={{ color: sideColor("SHORT") }}>S</span> {longShare != null ? `${Math.round((1 - longShare) * 100)}%` : "—"}</span>
        </span>
      </div>
      <button type="button" className="nx-pill-dark" onClick={(e) => { e.stopPropagation(); onAgent(); }} title={`Set the agent to watch ${sym}. It trades your rules.`}
        style={{ alignSelf: "flex-start", color: FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 500, minHeight: 38, padding: "0 14px" }}><Bolt />Agent</button>
    </div>
  );
}

// ── The table's OI ÷ volume: the number and a dot on 0 → 3× with the two stated lines as ticks ─────────
export function RatioCell({ ratio, past }: { ratio: number; past: boolean }) {
  const m = ratioMark(ratio);
  return (
    <span title={`Open interest ÷ 24h volume. Ticks at ${OI_ELEV_X}× and ${OI_CONC_X}×; the lines apply only on markets trading over $100k a day.`} style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
      <span style={{ fontFamily: MONO, fontSize: 12, color: past ? WATCH : FOG, width: 34, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{ratio.toFixed(1)}×</span>
      <span style={{ flex: 1, minWidth: 40 }}>{m && <Rail pos={m.pos} ticks={m.ticks} dot={past ? WATCH : FOG} beyond={m.beyond} height={10} />}</span>
    </span>
  );
}

/** The flag as a badge (the label words, in the state colour), or a faint dash. */
export function FlagBadge({ kind }: { kind: string }) {
  if (kind === "NONE") return <span style={{ fontFamily: MONO, fontSize: 11, color: FAINT }}>—</span>;
  return <span title={flagLabel(kind)} className="nx-badge-pill" style={{ maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", verticalAlign: "middle", borderColor: WATCH, color: WATCH }}><SideWords text={flagShort(kind).toUpperCase()} /></span>;
}
