// ── /proof/paper/:axis/autopsy — what a read's 30 judged paper trades looked like (borst 2026-12-10, A4) ─────
// Rules docs/research/autopsy-rules.md §5 (signed): each autopsy is a page under its read. Data = GET /autopsy/:read
// (workers/nexus-lab-api/autopsyJob.mjs: written once, never rewritten). Every string comes finished from
// app/lib/shadowLane.mjs (`autopsyView`): this file lays them out and formats nothing. A description, not a result:
// ink only, no green or red.
import { ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { readTitle } from "@/lib/agentShowcase.mjs";
import { L as C } from "@/config/theme";
import { PageMeta } from "@/components/PageMeta";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { autopsyView } from "@/lib/shadowLane.mjs";
import { SideWords } from "@/components/SideWords";

const API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas

type Check = { key: string; title: string; groups: { key: string; label: string; trades: string; avg: string }[]; unreadLine: string | null; shuffleLine: string; moved: boolean };
type View = {
  state: string; message?: string; note: string; rulesUrl: string; name?: string; title?: string; kicker?: string | null;
  exits?: string | null; money?: string | null; path?: string | null; checks?: Check[]; looksLine?: string | null;
  candidates?: { key: string; name: string; started: string | null }[]; candidatesLine?: string | null; line?: string; sha?: string | null;
};
type Reply = { status: number | null; body: { error?: string; autopsy?: object } | null };

const card: React.CSSProperties = { border: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", borderRadius: 10, background: "var(--nx-canvas)", minWidth: 0 };
const kickerStyle: React.CSSProperties = { fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 8 };

function Block({ label, text, pad }: { label: string; text: string | null | undefined; pad: string }) {
  if (!text) return null;
  return (
    <section style={{ ...card, padding: pad }}>
      <div style={kickerStyle}><SideWords text={label} /></div>
      <p style={{ margin: 0, fontFamily: UI, fontSize: 14.5, color: BRIGHT, lineHeight: 1.6 }}><SideWords text={text} /></p>
    </section>
  );
}

export default function AutopsyPage() {
  const { axis = "" } = useParams();
  const isMobile = useIsMobile();
  const [reply, setReply] = useState<Reply | null>(null);

  useEffect(() => {
    let alive = true;
    setReply(null);
    (async () => {
      try {
        const res = await fetch(`${API}/autopsy/${encodeURIComponent(axis)}`);
        const body = await res.json().catch(() => null);
        if (alive) setReply({ status: res.status, body });
      } catch { if (alive) setReply({ status: null, body: null }); }
    })();
    return () => { alive = false; };
  }, [axis]);

  const v = autopsyView(reply) as View;
  const pad = isMobile ? "12px 14px" : "16px 18px";
  const paperHref = `/proof/paper/${encodeURIComponent(axis)}`;

  return (
    <div style={{ maxWidth: 920, margin: "0 auto", padding: `${isMobile ? 24 : 48}px ${isMobile ? 16 : 32}px ${isMobile ? "72px" : "calc(var(--nx-safe-bottom, 0px) + 96px)"}`, fontFamily: UI, color: BRIGHT }}>
      <PageMeta title={v.state === "ok" && v.name ? `${readTitle(v.name)}: autopsy` : "Autopsy"} description={v.note} />
      <div style={{ ...kickerStyle, marginBottom: 12 }}>
        <Link to="/proof" style={{ color: FOG, textDecoration: "none" }}>The proof</Link> · <Link to={paperHref} style={{ color: FOG, textDecoration: "none" }}>On paper</Link> · Autopsy
      </div>

      {v.state !== "ok" && (
        <>
          <h1 style={{ margin: 0, fontSize: isMobile ? 26 : 36, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.15 }}>Autopsy</h1>
          <div role={v.state === "loading" ? "status" : undefined} style={{ ...card, padding: pad, marginTop: 16, fontSize: 14.5, color: FOG, lineHeight: 1.6 }}>{v.message}</div>
          <p style={{ margin: "12px 0 0", fontSize: 13, color: MUTED, lineHeight: 1.5 }}>{v.note}</p>
        </>
      )}

      {v.state === "ok" && (
        <>
          <h1 style={{ margin: 0, fontSize: isMobile ? 24 : 34, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.2, overflowWrap: "anywhere" }}><SideWords text={v.title} /></h1>
          {v.kicker && <div style={{ marginTop: 8, fontFamily: MONO, fontSize: 12, color: FOG }}><SideWords text={v.kicker} /></div>}
          <p style={{ margin: "10px 0 0", fontSize: 14, color: FOG, lineHeight: 1.6, maxWidth: 680 }}>{v.note}</p>

          <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
            <Block label="How the trades ended" text={v.exits} pad={pad} />
            <Block label="Where the money went" text={v.money} pad={pad} />
            <Block label="The path while open" text={v.path} pad={pad} />
          </div>

          <h2 style={{ margin: "28px 0 4px", fontSize: 20, fontWeight: 600, letterSpacing: "-0.02em" }}>Five fixed checks</h2>
          {v.looksLine && <p style={{ margin: "0 0 12px", fontSize: 13.5, color: FOG, lineHeight: 1.5, maxWidth: 680 }}><SideWords text={v.looksLine} /></p>}
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: 10 }}>
            {(v.checks || []).map((c) => (
              <section key={c.key} style={{ ...card, padding: pad }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 600, color: BRIGHT, minWidth: 0 }}><SideWords text={c.title} /></h3>
                  {c.moved && <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: BRIGHT, border: `1px solid ${C.borderStrong}`, borderRadius: 4, padding: "2px 6px" }}>Moved to shadow</span>}
                </div>
                <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 4 }}>
                  {c.groups.map((g) => (
                    <div key={g.key} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", gap: isMobile ? 6 : 8, alignItems: "baseline", padding: isMobile ? "5px 7px" : "6px 8px", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 6, minWidth: 0, overflow: "hidden" }}>
                      <span style={{ fontSize: 13, color: BRIGHT, minWidth: 0, overflowWrap: "anywhere" }}><SideWords text={g.label} /></span>
                      <span style={{ fontFamily: MONO, fontSize: 12, color: FOG, whiteSpace: "nowrap", flexShrink: 0 }}>{g.trades}</span>
                      <span style={{ fontFamily: MONO, fontSize: 12.5, color: BRIGHT, whiteSpace: "nowrap", flexShrink: 0 }}>{g.avg}</span>
                    </div>
                  ))}
                </div>
                <p style={{ margin: "8px 0 0", fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>Averages after costs. <SideWords text={c.shuffleLine} /></p>
                {c.unreadLine && <p style={{ margin: "4px 0 0", fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>{c.unreadLine}</p>}
              </section>
            ))}
          </div>

          <section style={{ ...card, padding: pad, marginTop: 20 }}>
            <div style={kickerStyle}>Moved to shadow</div>
            {v.candidatesLine && <p style={{ margin: "0 0 8px", fontSize: 14, color: BRIGHT, lineHeight: 1.5 }}><SideWords text={v.candidatesLine} /></p>}
            {(v.candidates || []).map((c) => (
              <div key={c.key} style={{ display: "flex", flexWrap: "wrap", gap: "2px 12px", alignItems: "baseline", padding: "6px 0", borderTop: `1px solid ${C.border}` }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: BRIGHT, overflowWrap: "anywhere" }}><SideWords text={readTitle(c.name)} /></span>
                {c.started && <span style={{ fontSize: 12.5, color: FOG }}>{c.started}</span>}
              </div>
            ))}
            {(v.candidates || []).length > 0 && (
              <Link to="/proof#in-shadow" style={{ display: "inline-block", marginTop: 6, fontSize: 13, color: FOG }}>Their forward counts, in shadow on the proof <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} /></Link>
            )}
            <p style={{ margin: "10px 0 0", fontFamily: MONO, fontSize: 12, color: BRIGHT, lineHeight: 1.5 }}><SideWords text={v.line} /></p>
          </section>
        </>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 22px", marginTop: 24, fontSize: 13 }}>
        <Link to={paperHref} style={{ color: FOG }}>The paper run it describes</Link>
        <a href={v.rulesUrl} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The signed rules <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} /></a>
        {v.state === "ok" && <a href={`${API}/autopsy/${encodeURIComponent(axis)}`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The record, as stored (JSON)</a>}
      </div>
      {v.sha && <p style={{ margin: "10px 0 0", fontFamily: MONO, fontSize: 11, color: MUTED }}>Recorded once, never rewritten · sha256 {v.sha}</p>}
    </div>
  );
}
