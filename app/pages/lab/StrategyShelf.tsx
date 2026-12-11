// The strategy shelf (Agent → Config): every strategy, its stage as the scoreboard serves it, its grade,
// what it still needs and a rough date. As cards (visual pass, borst 2026-11-26): the Quick-start preset look, one card
// language with /proof's lead cards (app/components/ReadCard.tsx): stage chip, the rule in one line, the numbers, Clone to Paper;
// what it still needs stays, smaller. Every row loads into the agent ON PAPER, whatever its stage
// (borst 2026-11-22, "open the shelf"; only the CLEARED badge is gated). Clone to Paper is the main action on every
// strategy (borst 2026-12-02): copy only. Rules + the config each row
// loads: app/lib/strategyShelf.mjs (tested). Nothing here grades or trades: Clone loads the config and starts the agent ON PAPER in one tap
// (borst 2026-12-04; AgentView `startPaper`: one signature, never over an open position, never live or inverted).
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { shelfRows, shelfButtonLabel, shelfConfig, shelfWinRate, shelfView, SHELF_SORTS, DIRECTION_FILTERS, STAGE_FILTERS, WIN_RATE_WHY, SIGNALS_FIRED_CAP, SIGNALS_FIRED_WHY } from "@/lib/strategyShelf.mjs";
import { paperCountLine } from "@/lib/paperRun.mjs";
import { Link } from "react-router-dom";
import { agentCardStyle, agentLabelStyle } from "./styles";
import { C, SIGNAL } from "@/config/theme";
import { Button } from "@/components/ui";
import { useIsMobile } from "./useIsMobile";
import { CardHead, CardShell, Tiles } from "@/components/ReadCard";
import type { Gap } from "@/hooks/useExecutionGap";
import { useReadBlock, ReadBlockView } from "@/components/ReadBlock";
import { usePaperJudgments } from "@/hooks/usePaperJudgments";
import { PROMOTION_LOCKS } from "@/lib/promotionLocks.mjs";
import { paperRows, runsSummary, readLabels } from "@/lib/agentShowcase.mjs";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { FeedAgeLine } from "@/components/FeedAgeLine";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

type ShelfRow = ReturnType<typeof shelfRows>[number];

export type ShelfLoad = { name: string; stageWord: string; config: Record<string, unknown> };

// `mine`: the connected wallet's own paper run, if it runs one of these reads: that card shows it (counts + pairs).
type Mine = { wallet: string | null; read: string | null; gap?: Gap | null | "failed" };
type Runs = Record<string, { count?: number; wins?: number | null; exits?: { target?: number; stop?: number; time?: number; other?: number } | null; target?: number; open?: boolean; unread?: boolean }>;

export function StrategyShelf({ onLoad, mine }: { onLoad: (load: ShelfLoad) => void; mine?: Mine }) {
  // One request for the board + the paper counts (Live Spine S3, GET /lab/snapshot): the same snapshot every card's read
  // block reads, so rows and blocks agree; refreshed every 2 minutes while the tab shows, a bodiless 304 when nothing moved.
  // The rows are built with the board's own paper verdicts + locks, so the Shelf lists the reads in /proof's order
  // (borst 2026-11-29) and a CLEARED read sits first here as it does there.
  const { entry, everyMs, part, stale } = useLabSnapshot();
  type Board = { pipeline?: { reads?: { axis: string; stage: string; paperWallet?: string | null }[] } };
  const sc = part<Board>("board");
  const counts = part<{ runs?: Runs }>("counts");
  const judgments = usePaperJudgments(sc?.pipeline?.reads);
  const rows = useMemo<ShelfRow[] | null>(() => {
    if (!sc) return null;
    const out = shelfRows(sc, Date.now(), { judgments, locks: PROMOTION_LOCKS });
    return out.length ? out : null;
  }, [sc, judgments]);
  const failed = sc === null || (sc !== undefined && !rows);
  // Every registered read also runs its own public paper agent (house runs): each row links to it, so you can see
  // the strategy's own paper record before you clone it (2026-11-22). null = the counts are unread (each card says so).
  const runs: Runs | null = counts === undefined ? {} : counts?.runs ?? null;
  const isMobile = useIsMobile();
  // Sort + filters (borst 2026-12-11): /proof's order by default, Win rate one tap away; Direction + Stage filters.
  // The rules (and why there is no Style / Market filter) live in strategyShelf.mjs shelfView; this file only picks.
  const [sort, setSort] = useState("board");
  const [direction, setDirection] = useState("all");
  const [stage, setStage] = useState("all");
  const [howOpen, setHowOpen] = useState(false);
  const view = useMemo(() => (rows ? shelfView(rows, runs, { sort, direction, stage }) : null), [rows, runs, sort, direction, stage]);
  const coverage = useMemo(() => {
    const reads = (sc?.pipeline?.reads || []).map((r) => r.axis);
    if (!sc || counts === undefined || !reads.length) return null;
    return runsSummary(paperRows(counts, reads, readLabels(sc)));
  }, [sc, counts]);

  return (
    <div style={agentCardStyle}>
      <div style={agentLabelStyle}>STRATEGY SHELF <span style={{ color: C.text.muted }}>· every strategy loads on paper</span></div>
      <div style={{ color: C.text.fog, fontFamily: UI, fontSize: 12, lineHeight: 1.55, marginTop: 4 }}>
        Clone any strategy to paper at its exact rule: simulated fills, no orders, no key. Only a strategy marked CLEARED on /proof has passed its bar.
      </div>
      <button type="button" aria-expanded={howOpen} onClick={() => setHowOpen(!howOpen)}
        style={{ display: "flex", alignItems: "center", minHeight: 36, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 12, color: C.text.muted }}>
        How it works {howOpen ? "▴" : "▾"}
      </button>
      {howOpen && (
        <div style={{ color: C.text.muted, fontFamily: UI, fontSize: 12, lineHeight: 1.55 }}>
          Each strategy’s stage and grade stay beside it (Still testing → Lead → Edge → Tradeable → Paper), in the same order as
          /proof. Everything not marked CLEARED is still being tested. Your paper run moves no stage.
          {/* How many reads run their own paper agent, the one without named (borst 2026-12-05: "18 of 19 … so it matches the
              shelf"). The same rule as the Agent tab before a wallet connects (agentShowcase.mjs runsSummary). */}
          {coverage && <div style={{ marginTop: 6 }}>{coverage}</div>}
        </div>
      )}
      {failed && (
        <div style={{ color: C.text.muted, fontFamily: UI, fontSize: 11, marginTop: 12 }}>Couldn’t read the scoreboard right now. It retries every 2 minutes and when you come back to this tab.</div>
      )}
      {rows && <FeedAgeLine entry={entry} everyMs={everyMs} label="Shelf" style={{ display: "block", marginTop: 6 }} />}
      {/* One part of the snapshot didn't refresh: its last read stays, said in words (labSnapshot.mjs partStale). */}
      {rows && (stale("board") || stale("counts")) && (
        <div role="status" style={{ color: SIGNAL.watch, fontFamily: UI, fontSize: 11, marginTop: 4 }}>
          {stale("board") ? "The scoreboard" : "The paper counts"} couldn’t refresh just now: this is the last read. It retries on its own.
        </div>
      )}
      {!rows && !failed && (
        <div style={{ color: C.text.muted, fontFamily: MONO, fontSize: 11, marginTop: 12 }}>Reading the scoreboard…</div>
      )}
      {rows && view && (
        <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
          <ChipRow label="Sort" items={SHELF_SORTS} value={sort} onPick={setSort} />
          <ChipRow label="Direction" items={DIRECTION_FILTERS} value={direction} onPick={setDirection} />
          <ChipRow label="Stage" items={STAGE_FILTERS} value={stage} onPick={setStage} />
          <div role="status" style={{ color: C.text.muted, fontFamily: UI, fontSize: 12, lineHeight: 1.5 }}>
            {view.line}{view.note ? ` · ${view.note}` : ""}
          </div>
        </div>
      )}
      {view && view.empty && <div style={{ color: C.text.fog, fontFamily: UI, fontSize: 13, marginTop: 12 }}>{view.empty}</div>}
      {view && view.rows.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fill, minmax(260px, 1fr))", gap: 10, marginTop: 10 }}>
          {view.rows.map((r) => <ShelfCard key={r.id} r={r} runs={runs} mine={mine} onLoad={onLoad} />)}
        </div>
      )}
    </div>
  );
}

// One filter row: its name, then pills (360 px: the row scrolls sideways rather than wrap into a wall).
function ChipRow({ label, items, value, onPick }: { label: string; items: ReadonlyArray<{ id: string; label: string }>; value: string; onPick: (id: string) => void }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", alignItems: "center", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
      <span style={{ flexShrink: 0, minWidth: 64, color: C.text.muted, fontFamily: UI, fontSize: 11 }}>{label}</span>
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button key={it.id} type="button" aria-pressed={on} onClick={() => onPick(it.id)}
            style={{ flexShrink: 0, minHeight: 32, padding: "4px 12px", borderRadius: 999, cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 600,
              background: on ? C.text.bright : "transparent", color: on ? C.canvas : C.text.fog, border: `1px solid ${on ? C.text.bright : C.borderStrong}` }}>
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

// One card. A registered read's card carries its read block (app/components/ReadBlock.tsx, compact): the chip is the
// block's stage word (the board's own words, a failing label only when the 100-event check set it), then what it still
// needs, then the connected wallet's own run of this read, if it is the one the agent runs.
function ShelfCard({ r, runs, mine, onLoad }: { r: ShelfRow; runs: Runs | null; mine?: Mine; onLoad: (load: ShelfLoad) => void }) {
  // runs null = the paper counts are unread: each card says so ("Paper record unread right now"), never "no paper run".
  const run = runs === null ? { unread: true } : runs[r.id];
  const isRead = r.kind === "read";
  const yours = isRead && mine && mine.read === r.id ? mine : null;
  const block = useReadBlock({ read: isRead ? r.id : null, wallet: yours?.wallet ?? null, gap: yours ? (yours.gap ?? null) : null });
  const stageWord = isRead && block?.kind === "read" ? block.stageWord : r.stageWord;
  return (
    <CardShell>
      <CardHead title={r.name} stage={stageWord} />
      {r.rule && <div style={{ color: C.text.fog, fontFamily: UI, fontSize: 12, lineHeight: 1.5, marginTop: -4 }}>{r.rule}</div>}

      {/* The headline: the paper run's win rate over the same closed trades its "N of 30" line counts (borst 2026-12-04),
          then how many times its rule fired since it was registered (SIGNALS FIRED, not paper trades). The random comparison is the CLEARED gate's: it lives in the read
          block below ("what it still needs"), never on the card face. No mean R here, so nothing stands alone. */}
      {r.grade && (() => {
        const win = shelfWinRate(run);
        return (
          <>
            <Tiles tiles={[
              { key: "win", big: win.big, cap: win.cap, why: WIN_RATE_WHY },
              { key: "n", big: r.grade.events, cap: SIGNALS_FIRED_CAP, why: SIGNALS_FIRED_WHY },
            ]} />
            <div style={{ color: C.text.fog, fontFamily: UI, fontSize: 12, lineHeight: 1.45, textWrap: "pretty" } as React.CSSProperties}>{win.line}</div>
          </>
        );
      })()}
      {r.note && <div style={{ color: C.text.fog, fontFamily: UI, fontSize: 12, lineHeight: 1.45 }}>{r.note}</div>}

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Button variant={r.canLoad ? "primary" : "secondary"} size="sm" disabled={!r.canLoad}
          onClick={() => { const config = shelfConfig(r); if (r.canLoad && config) onLoad({ name: r.name, stageWord: stageWord || r.stageWord, config }); }}
          title={r.reason}>
          {shelfButtonLabel(r)}
        </Button>
        {isRead && run && !run.unread && (
          <Link to={`/proof/paper/${r.id}`} style={{ color: C.text.fog, fontFamily: UI, fontSize: 11.5, textDecoration: "none" }}>
            {paperCountLine(run)} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
          </Link>
        )}
      </div>
      {!r.canLoad && <span style={{ color: C.text.muted, fontFamily: UI, fontSize: 11, lineHeight: 1.4 }}>{r.reason}</span>}

      {/* A registered read: its block (stage → what it still needs → your run of it). Anything else: its own "Needs …". */}
      {isRead && block?.kind === "read" ? (
        <ReadBlockView block={block} size="compact" />
      ) : (r.need || r.eta) && (
        <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8, color: C.text.muted, fontFamily: UI, fontSize: 11, lineHeight: 1.45 }}>
          {r.need && <>Needs {r.need}.</>}{r.eta && <span style={{ fontFamily: MONO, fontSize: 10 }}>{r.need ? " " : ""}{r.eta}</span>}
        </div>
      )}
    </CardShell>
  );
}
