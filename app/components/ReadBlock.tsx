// The read block (borst 2026-11-28, simplified 2026-12-23): is a registered read running, is it live, its record so far,
// and your run vs the read's own run, in ONE component with ONE data hook (rules app/lib/readBlock.mjs). Two sizes:
// compact in a /proof row, full on the read's /proof/paper page and on the Agent tab. Ink only.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { C } from "@/config/theme";
import { readBlock, blockView } from "@/lib/readBlock.mjs";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { useExecutionGap, type Gap } from "@/hooks/useExecutionGap";
import { SideWords } from "@/components/SideWords";

const UI = "var(--nx-font-ui)";
const MONO = "var(--nx-font-mono)";

type Pair = { coin: string; side: string; refOpenedAt: string; lagMin: number; entryBps: number | null; refR: number | null; myR: number | null };
type Run = { count: number };
type ReadRow = { axis: string } & Record<string, unknown>;
export type Block = ReturnType<typeof readBlock>;
type View = {
  kind: "read" | "none" | "unread"; line?: string; money?: string; statusWord?: string | null; read?: string;
  mine?: { unread?: boolean; line?: string | null; runs?: { mine: Run; ref: Run } | null; own?: string; house?: boolean; pairs?: Pair[]; note?: string | null; sign?: string } | null;
};

/** One block for one read. `gap` may be handed in by a page that already holds it. undefined = still reading. */
export function useReadBlock({ read, wallet = null, gap: givenGap }: { read: string | null; wallet?: string | null; gap?: Gap | null | "failed" }): Block | undefined {
  // The board comes from the Lab's ONE snapshot (GET /lab/snapshot), the same one every other block on the page reads.
  const { part } = useLabSnapshot();
  const board = part<{ pipeline?: { reads?: ReadRow[] } }>("board");
  const reads: ReadRow[] | null | undefined = board === undefined ? undefined : Array.isArray(board?.pipeline?.reads) ? board.pipeline.reads : null;
  const fetchedGap = useExecutionGap(wallet, givenGap === undefined && !!wallet && !!read);
  const gap = givenGap !== undefined ? givenGap : fetchedGap;
  if (!read) return readBlock({ read: null, reads: [] });
  if (reads === undefined) return undefined;
  return readBlock({ read, reads, wallet, gap: gap === undefined ? null : gap });
}

const signed = (x: number, unit: string) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}${unit}`;
const fmtR = (r: number | null) => (r == null ? "open" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
const fmtBps = (b: number | null) => (b == null ? "—" : signed(b, " bps"));

function Mine({ mine, read, compact }: { mine: NonNullable<View["mine"]>; read: string; compact: boolean }) {
  const label = compact ? "YOUR RUN OF THIS READ" : "YOUR RUN VS THE READ’S OWN RUN";
  return (
    <div aria-label={label} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8, marginTop: 8, display: "grid", gap: 4 }}>
      <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: C.text.muted }}>{label}</span>
      {mine.unread ? <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}><SideWords text={mine.line} /></span> : (
        <>
          {mine.runs && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", fontFamily: MONO, fontSize: 11.5, color: C.text.fog }}>
              <span>Your run <span style={{ color: C.text.bright }}>{mine.runs.mine.count}</span> closed</span>
              <span>Its own run <span style={{ color: C.text.bright }}>{mine.runs.ref.count}</span> closed</span>
            </div>
          )}
          {mine.line && <span style={{ fontFamily: UI, fontSize: compact ? 11.5 : 13, lineHeight: 1.5, color: compact ? C.text.fog : C.text.bright }}><SideWords text={mine.line} /></span>}
          {!compact && (mine.pairs || []).map((p) => (
            <div key={`${p.coin}-${p.refOpenedAt}`} style={{ padding: "6px 0", borderTop: `1px solid ${C.border}`, fontFamily: MONO, fontSize: 11.5, lineHeight: 1.6, color: C.text.fog, overflowWrap: "anywhere" }}>
              <div><span style={{ color: C.text.bright }}>{p.coin} <SideWords text={p.side} /></span> · lag {signed(p.lagMin, " min")} · entry gap {fmtBps(p.entryBps)}</div>
              <div>its own run {fmtR(p.refR)} · yours {fmtR(p.myR)}</div>
            </div>
          ))}
          <span style={{ fontFamily: UI, fontSize: 11, lineHeight: 1.5, color: C.text.muted }}>
            {mine.own}{!compact && mine.note ? ` ${mine.note}` : ""}{!compact && mine.sign ? ` ${mine.sign}` : ""}{" "}
            {!compact && <Link to={`/proof/paper/${encodeURIComponent(read)}`} style={{ color: C.text.fog }}>{mine.house ? "The read’s house run" : "The read’s own run"} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>}
          </span>
        </>
      )}
    </div>
  );
}

/** Renders a block at one size. `showNone` = print the "not registered" line (the Agent tab). */
export function ReadBlockView({ block, size = "full", showNone = false, title }: { block: Block | undefined; size?: "compact" | "full"; showNone?: boolean; title?: string }) {
  const compact = size === "compact";
  if (block === undefined) {
    return compact ? null : <p style={{ margin: 0, fontFamily: MONO, fontSize: 11, color: C.text.muted }}>Reading the scoreboard…</p>;
  }
  const v = blockView(block, size) as View;
  const frame = compact
    ? { borderTop: `1px solid ${C.border}`, paddingTop: 8 }
    : { border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 14px", background: C.surface };
  if (v.kind !== "read") {
    if (compact || (v.kind === "none" && !showNone)) return null;
    return <div style={frame}><span style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog }}><SideWords text={v.line} /></span></div>;
  }
  return (
    <section aria-label="Where this strategy stands" style={{ ...frame, display: "grid", gap: 4, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: C.text.muted }}>{title || "EVERY SIGNAL SO FAR"}</span>
        {!compact && <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.text.bright }}>{v.statusWord}</span>}
      </div>
      <span style={{ fontFamily: UI, fontSize: compact ? 12 : 13, lineHeight: 1.5, color: C.text.bright }}><SideWords text={v.line} /></span>
      <span style={{ fontFamily: UI, fontSize: 11.5, lineHeight: 1.5, color: C.text.muted }}>{v.money}</span>
      {v.mine && v.read && <Mine mine={v.mine} read={v.read} compact={compact} />}
    </section>
  );
}

/** The block: one hook, one view. */
export function ReadBlock(props: { read: string | null; wallet?: string | null; gap?: Gap | null | "failed"; size?: "compact" | "full"; showNone?: boolean; title?: string }) {
  const { size = "full", showNone = false, title, ...q } = props;
  const block = useReadBlock(q);
  return <ReadBlockView block={block} size={size} showNone={showNone} title={title} />;
}
