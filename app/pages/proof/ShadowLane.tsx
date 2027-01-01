// ── IN SHADOW — patterns an autopsy found, counted forward (borst 2026-12-10, A4) ─────────────────────────
// Rules docs/research/autopsy-rules.md §4–§5 (signed). Data = the scoreboard's `shadow` block, which /proof already
// loads (/intel/axis-backtest, counted by workers/nexus-lab-api/shadowCount.mjs). Every string comes finished from
// app/lib/shadowLane.mjs: this file lays them out and formats nothing. Ink only: a shadow count is not money.
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { L as C } from "@/config/theme";
import { shadowLane } from "@/lib/shadowLane.mjs";
import { SideWords } from "@/components/SideWords";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas

type Group = { title: string; sub: string; events: string; avgR: string; bets: string; beat: string; note: string | null };
type Row = {
  key: string; name: string; from: string; autopsyHref: string | null; state: string; status: string;
  message?: string; started?: string | null; statusLine?: string | null; check?: string | null;
  kept?: Group; removed?: Group; unreadLine?: string | null; contract?: string | null; line?: string;
};
type Lane = { title: string; intro: string; line: string; rulesUrl: string; state: string; message: string | null; rows: Row[]; contextLine?: string | null };

const card: React.CSSProperties = { border: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", borderRadius: 10, background: "var(--nx-canvas)", padding: "14px 16px", minWidth: 0 };

function GroupCol({ g, isMobile }: { g: Group; isMobile: boolean }) {
  const stat = (label: string, value: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
      <span style={{ fontFamily: UI, fontSize: 12, color: MUTED }}>{label}</span>
      <span style={{ fontFamily: MONO, fontSize: 13, color: BRIGHT, whiteSpace: "nowrap", flexShrink: 0 }}>{value}</span>
    </div>
  );
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, background: C.inset, padding: isMobile ? "10px" : "10px 12px", minWidth: 0, display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: BRIGHT, overflowWrap: "anywhere" }}><SideWords text={g.title} /></div>
        <div style={{ fontFamily: UI, fontSize: 11.5, color: MUTED }}><SideWords text={g.sub} /></div>
      </div>
      {stat("Events", g.events)}
      {stat("Average", g.avgR)}
      {stat("Separate bets", g.bets)}
      {stat("Vs random", g.beat)}
      {g.note && <div style={{ fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.4 }}><SideWords text={g.note} /></div>}
    </div>
  );
}

function LaneCard({ r, isMobile }: { r: Row; isMobile: boolean }) {
  return (
    <article style={card}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <h3 style={{ margin: 0, fontFamily: UI, fontSize: 15.5, fontWeight: 600, color: BRIGHT, lineHeight: 1.35, minWidth: 0, overflowWrap: "anywhere" }}><SideWords text={r.name} /></h3>
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: FOG, border: `1px solid ${C.borderStrong}`, borderRadius: 4, padding: "2px 6px" }}>{r.status}</span>
      </div>
      <div style={{ marginTop: 4, display: "flex", flexWrap: "wrap", gap: "2px 12px", fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>
        {r.autopsyHref
          ? <Link to={r.autopsyHref} style={{ color: FOG, textDecoration: "underline", textDecorationColor: MUTED, textUnderlineOffset: 3 }}><SideWords text={r.from} /> <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} /></Link>
          : <span><SideWords text={r.from} /></span>}
        {r.started && <span>{r.started}</span>}
      </div>

      {r.state === "unread" ? (
        <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.5 }}>{r.message}</p>
      ) : (
        <>
          {r.check && <div style={{ marginTop: 12, fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Split by · <SideWords text={r.check} /></div>}
          {r.kept && r.removed && (
            <div style={{ marginTop: 6, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: isMobile ? 6 : 10 }}>
              <GroupCol g={r.kept} isMobile={isMobile} />
              <GroupCol g={r.removed} isMobile={isMobile} />
            </div>
          )}
          {r.statusLine && <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.5 }}><SideWords text={r.statusLine} /></p>}
          {r.unreadLine && <p style={{ margin: "4px 0 0", fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>{r.unreadLine}</p>}
        </>
      )}
      {r.line && <p style={{ margin: "10px 0 0", fontFamily: MONO, fontSize: 11.5, color: BRIGHT, lineHeight: 1.5 }}><SideWords text={r.line} /></p>}
    </article>
  );
}

export default function ShadowLane({ scorecard, isMobile }: { scorecard: object | null; isMobile: boolean }) {
  const lane = shadowLane(scorecard) as Lane;
  const desk = !useIsMobile(1024);
  // /proof#in-shadow (the autopsy page links here): scroll once the lane has its final shape, not while it loads.
  const ref = useRef<HTMLElement>(null);
  const settled = lane.state !== "loading";
  useEffect(() => {
    if (settled && typeof window !== "undefined" && window.location.hash === "#in-shadow") ref.current?.scrollIntoView({ block: "start" });
  }, [settled]);
  const contract = lane.rows.find((r) => r.contract)?.contract ?? null;
  return (
    <section ref={ref} id="in-shadow" aria-label={lane.title} style={{ marginTop: 28, scrollMarginTop: 120 }}>
      <h2 style={{ margin: 0, fontFamily: UI, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>{lane.title}</h2>
      {desk ? (
        <details className="nx-proof-method">
          <summary>What this counts</summary>
          <p style={{ margin: "0 0 8px", fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.5, maxWidth: 720 }}><SideWords text={lane.intro} /></p>
        </details>
      ) : <p style={{ margin: "6px 0 0", fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.5, maxWidth: 720 }}><SideWords text={lane.intro} /></p>}
      <p style={{ margin: "6px 0 12px", fontFamily: MONO, fontSize: 12, color: BRIGHT, lineHeight: 1.5 }}>{lane.line}</p>

      {lane.state === "ok" ? (
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fill, minmax(380px, 1fr))", gap: 10 }}>
          {lane.rows.map((r) => <LaneCard key={r.key} r={r} isMobile={isMobile} />)}
        </div>
      ) : (
        <div role={lane.state === "loading" ? "status" : undefined} style={{ ...card, fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.5 }}>{lane.message}</div>
      )}

      {(contract || lane.contextLine) && (
        <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.5, maxWidth: 720 }}>
          {[lane.contextLine, contract].filter(Boolean).join(" ")}
        </p>
      )}
      <a href={lane.rulesUrl} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", marginTop: 8, fontFamily: UI, fontSize: 12.5, color: FOG }}>
        The signed rules for autopsies and shadow counts <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} />
      </a>
    </section>
  );
}
