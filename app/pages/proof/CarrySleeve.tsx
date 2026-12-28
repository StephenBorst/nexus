// ── HOUSE CARRY SLEEVE — our own paper basket, in the open ─────────────────────
// A sector-neutral funding-carry basket run on PAPER, with the equity curve open for anyone to check, losers included.
// It is not a registered read and the scoreboard doesn't grade it, so the copy claims nothing: no "edge", no "proven",
// no ranking against other ideas (honesty pass 2026-11-28). Reads the nexus-carry-engine worker's /carry/record.
// Read through the Lab feed (Spine S2, 2026-12-11: one request, nothing read in a hidden tab, a refresh on return, its
// age said); an unreachable endpoint says so in one line instead of vanishing; "accruing" while the curve forms. Colours:
// green/red only on money (net, funding, price); the carry share is a ratio, in ink.
import { ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useMemo } from "react";
import { useFeed } from "@/hooks/useLabFeed";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { SideWords } from "@/components/SideWords";

const CARRY_API = "https://nexus-carry-engine.stephenpatrick24.workers.dev";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BONE = "#ededf0", BRIGHT = "#f4f4f5", FOG = "#a1a1aa", MUTED = "#71717a";
const POS = "#3ecf8e", NEG = "#f7525f", WATCH = "#e0a458";
const BORDER = "#232327", SURFACE_ALT = "#0f0f11", INSET = "#08080a";

type Point = { t: number; equity: number; funding: number; price: number };
type Summary = {
  equity: number; netPnl: number; cumFunding: number; cumPrice: number; cumFees: number;
  carrySharePct: number; rebalances: number; trades: number; legs: number; startedTs: number; points: number;
};
type Record = { mode?: string; summary?: Summary; equityCurve?: Point[] };
const recordOk = (b: Record) => !!b && typeof b === "object" && (b.summary != null || Array.isArray(b.equityCurve));
const CARRY_EVERY_MS = 60_000;

const usd = (n: number) => `${n < 0 ? "-" : "+"}$${Math.abs(n).toFixed(2)}`;
const daysSince = (ms?: number) => (ms ? Math.max(0, (Date.now() - ms) / 86400000) : 0);

// dependency-free equity sparkline; baseline = starting capital (1000)
function EquityCurve({ points, capital }: { points: Point[]; capital: number }) {
  const W = 640, H = 90, pad = 4;
  const path = useMemo(() => {
    if (points.length < 2) return null;
    const xs = points.map((p) => p.t);
    const eqs = points.map((p) => p.equity);
    const minT = Math.min(...xs), maxT = Math.max(...xs);
    const lo = Math.min(capital, ...eqs), hi = Math.max(capital, ...eqs);
    const spanT = maxT - minT || 1, spanE = hi - lo || 1;
    const X = (t: number) => pad + ((t - minT) / spanT) * (W - pad * 2);
    const Y = (e: number) => pad + (1 - (e - lo) / spanE) * (H - pad * 2);
    const line = points.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.equity).toFixed(1)}`).join(" ");
    return { line, baseY: Y(capital), up: eqs[eqs.length - 1] >= capital };
  }, [points, capital]);
  if (!path) return null;
  const tone = path.up ? POS : NEG;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: 90, display: "block" }}>
      <line x1={0} y1={path.baseY} x2={W} y2={path.baseY} stroke={BORDER} strokeWidth={1} strokeDasharray="3 3" />
      <path d={`${path.line} L${W - pad},${H} L${pad},${H} Z`} fill={tone} opacity={0.08} />
      <path d={path.line} fill="none" stroke={tone} strokeWidth={1.6} />
    </svg>
  );
}

export default function CarrySleeve({ flush }: { flush?: boolean } = {}) {
  const feed = useFeed<Record>(`${CARRY_API}/carry/record`, { everyMs: CARRY_EVERY_MS, valid: recordOk });
  const rec = feed.data ?? null;
  if (feed.data === null) {
    // unreadable: said, never a blank space (the record itself is on the engine, untouched)
    return (
      <div style={{ marginTop: flush ? 0 : 26, border: `1px solid ${BORDER}`, borderRadius: 8, background: SURFACE_ALT, padding: 16 }}>
        <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", color: BONE }}>◈ HOUSE CARRY SLEEVE</span>
        <div style={{ fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.6, marginTop: 8 }}>
          Couldn’t read the carry record right now. It retries every minute and when you come back to this tab.
        </div>
      </div>
    );
  }
  const s = rec?.summary;
  const curve = rec?.equityCurve || [];
  const capital = 1000;
  const started = s?.startedTs;

  const net = s?.netPnl ?? 0;
  const netTone = net > 0 ? POS : net < 0 ? NEG : FOG;

  const stat = (label: string, value: React.ReactNode, tone: string = FOG) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>{label}</span>
      <span style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: tone }}>{value}</span>
    </div>
  );

  return (
    <div style={{ marginTop: flush ? 0 : 26, border: `1px solid ${BORDER}`, borderLeft: `2px solid ${BONE}`, borderRadius: 8, background: SURFACE_ALT, padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", color: BONE }}>◈ HOUSE CARRY SLEEVE</span>
        <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.1em", color: WATCH, border: `1px solid ${WATCH}55`, borderRadius: 3, padding: "2px 6px" }}>
          {(rec?.mode || "paper").toUpperCase()}
        </span>
        <span style={{ fontFamily: MONO, fontSize: 9, color: MUTED }}>sector-neutral funding carry</span>
        <FeedAgeLine entry={feed.entry} everyMs={CARRY_EVERY_MS} style={{ fontSize: 9 }} />
        {started && s?.points ? (
          <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 9, color: MUTED }}>
            day {daysSince(started).toFixed(1)} · {s.rebalances} rebalances
          </span>
        ) : null}
      </div>

      <div style={{ fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.6, maxWidth: 620, marginBottom: 14 }}><SideWords text={"Long the cheapest-funding perp and short the richest "} /><i>within each sector</i>, so most of the market move cancels
        and what is left is mostly funding. It runs on <b style={{ color: BRIGHT }}>paper</b> with an assumed trading cost on every
        fill, the curve open, losers included. It restarted{started ? ` on ${new Date(started).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""};{" "}
        <a href={`${CARRY_API}/carry/archive`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>the earlier record</a>{" "}
        is kept. It is not measured by the scoreboard and claims nothing: no capital is on it.
      </div>

      {curve.length >= 2 ? (
        <div style={{ background: INSET, border: `1px solid ${BORDER}`, borderRadius: 6, padding: "10px 6px 4px", marginBottom: 14 }}>
          <EquityCurve points={curve} capital={capital} />
        </div>
      ) : (
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUTED, background: INSET, border: `1px solid ${BORDER}`, borderRadius: 6, padding: "14px 12px", marginBottom: 14 }}>
          ◷ Just launched — accruing. The equity curve forms as the hourly ticks and 24h rebalances land.
        </div>
      )}

      {s && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 12, marginBottom: 4 }}>
          {stat("Net P&L", usd(net), netTone)}
          {stat("Carry share", `${s.carrySharePct}%`)}
          {stat("Funding", usd(s.cumFunding), s.cumFunding >= 0 ? POS : NEG)}
          {stat("Price resid.", usd(s.cumPrice), s.cumPrice > 0 ? POS : s.cumPrice < 0 ? NEG : FOG)}
          {stat("Costs", usd(-s.cumFees), s.cumFees > 0 ? NEG : FOG)}
          {stat("Legs", s.legs)}
        </div>
      )}

      <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${BORDER}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontFamily: UI, fontSize: 11, color: MUTED, lineHeight: 1.5 }}>
          <b style={{ color: FOG }}>Carry share</b> = how much of the result’s size came from funding rather than price moves.
        </span>
        <a href={`${CARRY_API}/carry/record`} target="_blank" rel="noopener noreferrer"
          style={{ marginLeft: "auto", fontFamily: "var(--nx-font-ui)", fontSize: 12, color: FOG, textDecoration: "none", border: `1px solid ${BORDER}`, borderRadius: 3, padding: "3px 8px", background: "#1a1a1e" }}>
          verify the record <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
        </a>
      </div>
    </div>
  );
}
