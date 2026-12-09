// The read block (borst 2026-11-28): a registered read's live stage, what it still needs, and your run vs the read's own
// run, in ONE component with ONE data hook (rules app/lib/readBlock.mjs). Two sizes: compact on each Shelf card, full on
// the read's /proof/paper page and on the Agent tab. Reads only what the board reads (the served scoreboard, the paper
// counts, the recorded judgment, the gap route) through shared requests, so a card, a page and the board agree.
// Ink only: marks are shapes (✓ ○ … ?), never a colour or a filling bar. CLEARED is the only passed state.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { PROMOTION_LOCKS } from "@/lib/promotionLocks.mjs";
import { ROW_MARK } from "@/lib/readChecklist.mjs";
import { readBlock, blockView, judgmentNeeded, judgmentFromReply } from "@/lib/readBlock.mjs";
import { useExecutionGap, type Gap } from "@/hooks/useExecutionGap";

const API = "https://og.nexustradinglabs.com";
const UI = "var(--nx-font-ui)";
const MONO = "var(--nx-font-mono)";

type Row = { key: string; title: string; state: "met" | "open" | "later" | "unread"; line: string; group: string };
type Pair = { coin: string; side: string; refOpenedAt: string; lagMin: number; entryBps: number | null; refR: number | null; myR: number | null };
type Run = { count: number; target: number };
type Paper = { count?: number; target?: number; unread?: boolean } | null;
type ReadRow = { axis: string; stage: string } & Record<string, unknown>;
export type Block = ReturnType<typeof readBlock>;
type View = {
  kind: "read" | "none" | "unread"; line?: string; head?: string; stageWord?: string | null; cleared?: boolean; read?: string;
  rows?: Row[]; groups?: { name: string; rows: Row[] }[]; hidden?: number; total?: number;
  mine?: { unread?: boolean; line?: string | null; runs?: { mine: Run; ref: Run } | null; noStage?: string; house?: boolean; pairs?: Pair[]; note?: string | null; sign?: string } | null;
};

// The recorded judgment, one request per read per 30 s, keeping the 404 "no_judgment" body (sharedJson drops non-2xx).
const judgeCache = new Map<string, { at: number; p: Promise<unknown> }>();
function readJudgment(axis: string): Promise<unknown> {
  const hit = judgeCache.get(axis);
  if (hit && Date.now() - hit.at < 30_000) return hit.p;
  const p = fetch(`${API}/signals/paper-judge/${encodeURIComponent(axis)}`)
    .then((r) => r.json().catch(() => null).then((b) => judgmentFromReply(r.status, b)))
    .catch(() => null)
    .then((j) => { if (j == null) judgeCache.delete(axis); return j; });
  judgeCache.set(axis, { at: Date.now(), p });
  return p;
}

/**
 * One block for one read. `paper` / `judgment` / `gap` may be handed in by a page that already holds them (so it prints
 * one number, not two); otherwise the hook reads them. undefined = still reading.
 */
export function useReadBlock({ read, wallet = null, gap: givenGap, paper: givenPaper, judgment: givenJudgment }: {
  read: string | null; wallet?: string | null; gap?: Gap | null | "failed"; paper?: Paper; judgment?: unknown;
}): Block | undefined {
  const [reads, setReads] = useState<ReadRow[] | null | undefined>(undefined);
  const [counts, setCounts] = useState<Record<string, Paper> | null | undefined>(undefined);
  const [judgment, setJudgment] = useState<unknown>(undefined);
  const fetchedGap = useExecutionGap(wallet, givenGap === undefined && !!wallet && !!read);
  const gap = givenGap !== undefined ? givenGap : fetchedGap;

  useEffect(() => {
    let live = true;
    sharedJson(`${API}/intel/axis-backtest`).then((sc: { pipeline?: { reads?: ReadRow[] } } | null) => {
      if (live) setReads(Array.isArray(sc?.pipeline?.reads) ? sc.pipeline.reads : null);
    });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (givenPaper !== undefined) return;
    let live = true;
    sharedJson(`${API}/signals/paper-counts`).then((d: { runs?: Record<string, Paper> } | null) => { if (live) setCounts(d?.runs || null); });
    return () => { live = false; };
  }, [givenPaper]);

  const reg = Array.isArray(reads) && read ? reads.find((r) => r.axis === read) || null : null;
  const paper: Paper = givenPaper !== undefined ? givenPaper : (read && counts ? counts[read] || null : null);
  const needJudgment = givenJudgment === undefined && !!reg && judgmentNeeded(reg, paper);
  useEffect(() => {
    if (!needJudgment || !read) { setJudgment(undefined); return; }
    let live = true;
    readJudgment(read).then((j) => { if (live) setJudgment(j); });
    return () => { live = false; };
  }, [needJudgment, read]);

  if (!read) return readBlock({ read: null, reads: [] });
  if (reads === undefined) return undefined;
  return readBlock({
    read, reads, paper, locks: PROMOTION_LOCKS, wallet, gap: gap === undefined ? null : gap,
    judgment: givenJudgment !== undefined ? givenJudgment as object | null : judgment as object | null | undefined,
  });
}

function RowLine({ r }: { r: Row }) {
  const ink = r.state === "open" ? C.text.bright : r.state === "met" ? C.text.muted : C.text.fog;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "16px 1fr", gap: 6, padding: "4px 0", alignItems: "baseline" }}>
      <span aria-label={r.state} style={{ fontFamily: MONO, fontSize: 11, color: ink, textAlign: "center" }}>{ROW_MARK[r.state]}</span>
      <span style={{ minWidth: 0 }}>
        <span style={{ fontFamily: UI, fontSize: 12, color: ink }}>{r.title}</span>
        <span style={{ display: "block", fontFamily: MONO, fontSize: 10.5, lineHeight: 1.5, color: C.text.fog, overflowWrap: "anywhere" }}>{r.line}</span>
      </span>
    </div>
  );
}

const signed = (x: number, unit: string) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x)}${unit}`;
const fmtR = (r: number | null) => (r == null ? "open" : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
const fmtBps = (b: number | null) => (b == null ? "—" : signed(b, " bps"));

function Mine({ mine, read, compact }: { mine: NonNullable<View["mine"]>; read: string; compact: boolean }) {
  const label = compact ? "YOUR RUN OF THIS READ" : "YOUR RUN VS THE READ’S OWN RUN";
  return (
    <div aria-label={label} style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8, marginTop: 8, display: "grid", gap: 4 }}>
      <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: C.text.muted }}>{label}</span>
      {mine.unread ? <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>{mine.line}</span> : (
        <>
          {mine.runs && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", fontFamily: MONO, fontSize: 11.5, color: C.text.fog }}>
              <span>Your run <span style={{ color: C.text.bright }}>{mine.runs.mine.count}</span> of {mine.runs.mine.target}</span>
              <span>Its own run <span style={{ color: C.text.bright }}>{mine.runs.ref.count}</span> of {mine.runs.ref.target}</span>
            </div>
          )}
          {mine.line && <span style={{ fontFamily: UI, fontSize: compact ? 11.5 : 13, lineHeight: 1.5, color: compact ? C.text.fog : C.text.bright }}>{mine.line}</span>}
          {!compact && (mine.pairs || []).map((p) => (
            <div key={`${p.coin}-${p.refOpenedAt}`} style={{ padding: "6px 0", borderTop: `1px solid ${C.border}`, fontFamily: MONO, fontSize: 11.5, lineHeight: 1.6, color: C.text.fog, overflowWrap: "anywhere" }}>
              <div><span style={{ color: C.text.bright }}>{p.coin} {p.side}</span> · lag {signed(p.lagMin, " min")} · entry gap {fmtBps(p.entryBps)}</div>
              <div>its own run {fmtR(p.refR)} · yours {fmtR(p.myR)}</div>
            </div>
          ))}
          <span style={{ fontFamily: UI, fontSize: 11, lineHeight: 1.5, color: C.text.muted }}>
            {mine.noStage}{!compact && mine.note ? ` ${mine.note}` : ""}{!compact && mine.sign ? ` ${mine.sign}` : ""}{" "}
            {!compact && <Link to={`/proof/paper/${encodeURIComponent(read)}`} style={{ color: C.text.fog }}>{mine.house ? "The read’s house run" : "The read’s own run"} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>}
          </span>
        </>
      )}
    </div>
  );
}

/** Renders a block at one size. `showNone` = print the "not a registered read" line (the Agent tab). */
export function ReadBlockView({ block, size = "full", showNone = false, title }: { block: Block | undefined; size?: "compact" | "full"; showNone?: boolean; title?: string }) {
  const [all, setAll] = useState(false);
  const compact = size === "compact";
  if (block === undefined) {
    return compact ? null : <p style={{ margin: 0, fontFamily: MONO, fontSize: 11, color: C.text.muted }}>Reading the scoreboard…</p>;
  }
  const v = blockView(block, size, { allRows: all }) as View;
  const frame = compact
    ? { borderTop: `1px solid ${C.border}`, paddingTop: 8 }
    : { border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 14px", background: C.surface };
  if (v.kind === "none") {
    if (!showNone) return null;
    return <div style={frame}><span style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog }}>{v.line}</span></div>;
  }
  if (v.kind === "unread") return compact ? null : <div style={frame}><span style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog }}>{v.line}</span></div>;

  return (
    <section aria-label="Where this read stands" style={{ ...frame, display: "grid", gap: 4, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: v.cleared ? C.text.bright : C.text.muted }}>
          {v.cleared ? "CLEARED" : compact ? "WHAT IT STILL NEEDS" : (title || "WHERE THIS READ STANDS")}
        </span>
        {!compact && <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.text.bright }}>{v.stageWord}</span>}
      </div>
      {/* The one-liner (readBlock.mjs blockLine): the block in one plain sentence, from its own rows. */}
      {v.line && <span style={{ fontFamily: UI, fontSize: compact ? 12 : 13, lineHeight: 1.5, color: C.text.bright }}>{v.line}</span>}
      {v.groups && v.groups.length > 0
        ? v.groups.map((g) => (
          <div key={g.name} style={{ marginTop: 4 }}>
            <div style={{ fontFamily: UI, fontSize: 11, fontWeight: 600, color: C.text.fog }}>{g.name}</div>
            {g.rows.map((r) => <RowLine key={r.key} r={r} />)}
          </div>
        ))
        : (v.rows || []).map((r) => <RowLine key={r.key} r={r} />)}
      {compact && !all && (v.hidden || 0) > 0 && (
        <button type="button" onClick={() => setAll(true)} aria-expanded={false}
          style={{ justifySelf: "start", background: "none", border: "none", padding: "2px 0", cursor: "pointer", fontFamily: UI, fontSize: 11.5, color: C.text.fog }}>
          Show all {v.total}
        </button>
      )}
      {compact && all && (
        <button type="button" onClick={() => setAll(false)} aria-expanded
          style={{ justifySelf: "start", background: "none", border: "none", padding: "2px 0", cursor: "pointer", fontFamily: UI, fontSize: 11.5, color: C.text.fog }}>
          Show less
        </button>
      )}
      {v.mine && v.read && <Mine mine={v.mine} read={v.read} compact={compact} />}
    </section>
  );
}

/** The block: one hook, one view. */
export function ReadBlock(props: { read: string | null; wallet?: string | null; gap?: Gap | null | "failed"; paper?: Paper; judgment?: unknown; size?: "compact" | "full"; showNone?: boolean; title?: string }) {
  const { size = "full", showNone = false, title, ...q } = props;
  const block = useReadBlock(q);
  return <ReadBlockView block={block} size={size} showNone={showNone} title={title} />;
}
