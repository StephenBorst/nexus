// ── /proof/studies — the conditioner studies: stress hours, BTC's 4h trend, macro print window + weekend hours ─────────
// Each asks whether the registered reads do worse under one market condition, before that condition may become an agent
// switch. All three blocks come from the scoreboard (GET /intel/axis-backtest) through the Lab feed, the same read and
// saved copy /proof uses. Words from app/lib/studiesView.mjs: this page formats nothing. Ink only: a
// verdict is a fact, not good or bad news. An unread block says unread.

import { useMemo } from "react";
import { Link } from "react-router-dom";
import { L as C } from "@/config/theme";
import { PageMeta } from "@/components/PageMeta";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useFeed } from "@/hooks/useLabFeed";
import { BOARD_URL, BOARD_COPY, boardOk, boardStamp, PROOF_EVERY_MS } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { readLabels, readTitle } from "@/lib/agentShowcase.mjs";
import { calendarStudyView, stressStudyView, trendStudyView, STUDIES_LINE } from "@/lib/studiesView.mjs";
import { SideWords } from "@/components/SideWords";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas
const GITHUB = "https://github.com/StephenBorst/nexus/blob/main/";

type Stat = { k: string; v: string };
type Pop = { status: string; progress: string; counts?: string; stats?: Stat[] | null; verdict: string | null; note?: string | null };
type ReadRow = Pop & { axis: string; name: string };
type CalendarView = {
  unread: boolean; line?: string; title: string; badge: string; rules: string[]; notActive: string;
  macro: Pop & { title: string; log: string | null }; weekend: { title: string; reads: ReadRow[] }; meansLater: string; doc: string | null;
};
type SignedView = { unread: boolean; line?: string; title: string; badge: string; rules: string[]; reads: ReadRow[]; doc: string | null };
type Board = { axes: unknown[]; stressStudy?: unknown; trendGate?: unknown; calendarStudy?: unknown };

const card = { border: `1px solid ${C.border}`, borderRadius: 8, background: C.surface, padding: "14px 16px", minWidth: 0 } as const;
const wrap = { overflowWrap: "anywhere" as const };

function Badge({ text }: { text: string }) {
  return <span style={{ display: "inline-block", fontFamily: MONO, fontSize: 10.5, letterSpacing: "0.08em", textTransform: "uppercase", color: FOG, border: `1px solid ${C.border}`, borderRadius: 999, padding: "3px 8px" }}><SideWords text={text} /></span>;
}

function PopBlock({ p, title }: { p: Pop; title?: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      {title ? <div style={{ fontSize: 14.5, fontWeight: 600, color: BRIGHT, ...wrap }}><SideWords text={title} /></div> : null}
      <div style={{ fontFamily: MONO, fontSize: 12, color: FOG, marginTop: 4, ...wrap }}><SideWords text={p.status} /></div>
      <div style={{ fontFamily: MONO, fontSize: 12.5, color: BRIGHT, marginTop: 6, ...wrap }}><SideWords text={p.progress} /></div>
      {p.counts ? <div style={{ fontSize: 12.5, color: MUTED, marginTop: 4, ...wrap }}><SideWords text={p.counts} /></div> : null}
      {p.stats ? (
        <dl style={{ margin: "8px 0 0", display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: "4px 12px", fontSize: 13 }}>
          {p.stats.map((s) => [
            <dt key={`${s.k}-k`} style={{ color: FOG, ...wrap }}><SideWords text={s.k} /></dt>,
            <dd key={`${s.k}-v`} style={{ margin: 0, fontFamily: MONO, color: BRIGHT, textAlign: "right" }}><SideWords text={s.v} /></dd>,
          ])}
        </dl>
      ) : null}
      {p.note ? <div style={{ marginTop: 6, fontSize: 12.5, lineHeight: 1.5, color: MUTED, ...wrap }}><SideWords text={p.note} /></div> : null}
      {p.verdict ? <div style={{ marginTop: 6, fontSize: 13.5, color: BRIGHT, ...wrap }}><SideWords text={p.verdict} /></div> : null}
    </div>
  );
}

function ReadList({ reads }: { reads: ReadRow[] }) {
  if (!reads.length) return <p style={{ margin: "8px 0 0", fontSize: 13, color: FOG }}>No reads in this study.</p>;
  return (
    <div style={{ display: "grid", gap: 0, marginTop: 8 }}>
      {reads.map((r, i) => (
        <div key={r.axis} style={{ padding: "10px 0", borderTop: i ? `1px solid ${C.border}` : "none" }}>
          <PopBlock p={r} title={readTitle(r.name || r.axis)} />
        </div>
      ))}
    </div>
  );
}

function Header({ v }: { v: { title: string; badge: string; rules: string[]; doc: string | null } }) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "6px 12px" }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT, ...wrap }}>{v.title}</h2>
        <Badge text={v.badge} />
      </div>
      <ul style={{ margin: "10px 0 0", paddingLeft: 18, display: "grid", gap: 4 }}>
        {v.rules.map((r) => <li key={r} style={{ fontSize: 13.5, lineHeight: 1.5, color: FOG, ...wrap }}><SideWords text={r} /></li>)}
      </ul>
      {v.doc ? <a href={`${GITHUB}${v.doc}`} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 6, fontSize: 13, color: FOG, ...wrap }}>The pre-registration page</a> : null}
    </>
  );
}

export default function StudiesPage() {
  const isMobile = useIsMobile();
  const boardF = useFeed<Board>(BOARD_URL, { everyMs: PROOF_EVERY_MS, copyKey: BOARD_COPY, valid: boardOk, stamp: boardStamp });
  const sc = boardF.data ?? null;
  const state: "loading" | "ok" | "failed" = boardF.data === undefined ? "loading" : boardF.data === null ? "failed" : "ok";
  const names = useMemo(() => {
    const raw = (readLabels(sc) || {}) as Record<string, string>;
    const mapped: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) mapped[k] = readTitle(v || k);
    return mapped;
  }, [sc]);
  const cal = useMemo(() => calendarStudyView(sc?.calendarStudy, names) as CalendarView, [sc, names]);
  const stress = useMemo(() => stressStudyView(sc?.stressStudy, names) as SignedView, [sc, names]);
  const trend = useMemo(() => trendStudyView(sc?.trendGate, names) as SignedView, [sc, names]);
  const pad = isMobile ? 16 : 32;

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: `${isMobile ? 24 : 48}px ${pad}px 64px`, fontFamily: UI, color: BRIGHT }}>
      <PageMeta route="/proof/studies" />
      <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 12 }}>
        <Link to="/proof" style={{ color: FOG, textDecoration: "none" }}>The proof</Link> · Studies
      </div>
      <h1 style={{ margin: 0, fontSize: isMobile ? 28 : 40, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1 }}>Studies</h1>
      <p style={{ margin: "12px 0 0", fontSize: 15, lineHeight: 1.6, color: FOG, maxWidth: 680 }}>{STUDIES_LINE}</p>

      {state === "loading" && <p style={{ marginTop: 24, color: FOG, fontSize: 15 }}>Reading the board…</p>}
      {state === "failed" && <p style={{ marginTop: 24, color: FOG, fontSize: 15 }}>The scoreboard is unread. No study is shown rather than a partial one.</p>}
      {state === "ok" && <div style={{ marginTop: 12 }}><FeedAgeLine entry={boardF.entry} everyMs={PROOF_EVERY_MS} label="Scoreboard" /></div>}
      {state === "ok" && (
        <>
          <section style={{ marginTop: 32 }} aria-label="Macro print window and weekend hours">
            {cal.unread ? <p style={{ margin: 0, fontSize: 14, color: FOG }}>{cal.line}</p> : (
              <>
                <Header v={cal} />
                <p style={{ margin: "10px 0 0", fontSize: 13.5, lineHeight: 1.5, color: BRIGHT, maxWidth: 720, ...wrap }}>{cal.notActive}</p>
                <p style={{ margin: "4px 0 0", fontSize: 12.5, color: MUTED, ...wrap }}>{cal.meansLater}</p>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 1fr)", gap: 12, marginTop: 14, alignItems: "start" }}>
                  <div style={card}>
                    <PopBlock p={cal.macro} title={cal.macro.title} />
                    {cal.macro.log ? <div style={{ marginTop: 8, fontSize: 12.5, color: MUTED, ...wrap }}>{cal.macro.log}</div> : null}
                  </div>
                  <div style={card}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, color: BRIGHT }}>{cal.weekend.title}</div>
                    <ReadList reads={cal.weekend.reads} />
                  </div>
                </div>
              </>
            )}
          </section>
          {[trend, stress].map((v) => (
            <section key={v.title || v.line} style={{ marginTop: 40 }} aria-label={v.title || v.line}>
              {v.unread ? <p style={{ margin: 0, fontSize: 14, color: FOG }}><SideWords text={v.line} /></p> : (
                <>
                  <Header v={v} />
                  <div style={{ ...card, marginTop: 14 }}><ReadList reads={v.reads} /></div>
                </>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
