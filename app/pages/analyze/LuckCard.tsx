// "Is it luck?" on Wallet X-Ray. Every word and bar comes finished from luckView (app/lib/xrayLuck.mjs, tested); this draws them.
import type { CSSProperties } from "react";
import { C } from "@/config/theme";
import type { luckView } from "@/lib/xrayLuck.mjs";

type View = ReturnType<typeof luckView>;
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const label: CSSProperties = { fontFamily: MONO, fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase", color: FOG };
const BAR_H = 34, MIN_SLOTS = 40; // a short record keeps thin bars instead of three fat ones

function Bars({ view }: { view: View }) {
  const slots = Math.max(MIN_SLOTS, view.bars.length);
  return (
    <div style={{ minWidth: 0 }}>
      <svg role="img" aria-label="This wallet’s wins and losses, oldest first" viewBox={`0 0 ${slots} ${BAR_H * 2}`} preserveAspectRatio="none" style={{ display: "block", width: "100%", height: BAR_H * 2 }}>
        <rect x={0} y={BAR_H - 0.25} width={slots} height={0.5} fill={C.border} />
        {view.bars.map((b, i) => {
          const h = Math.max(1, b.size * (BAR_H - 1));
          return <rect key={i} x={i + 0.15} width={0.7} y={b.up ? BAR_H - h : BAR_H} height={h} fill={b.up ? C.pos : C.neg} />;
        })}
      </svg>
      <div style={{ fontFamily: UI, fontSize: 12, color: MUTED, marginTop: 8 }}>{view.barsNote}</div>
    </div>
  );
}

function Limits({ items }: { items: string[] }) {
  return (
    <ul style={{ margin: "8px 0 0", padding: "0 0 0 16px", listStyle: "disc", fontFamily: UI, fontSize: 12.5, lineHeight: 1.6, color: FOG }}>
      {items.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}

export function LuckCard({ view, isMobile }: { view: View; isMobile: boolean }) {
  // Bitcoin's prices can land after the wallet: the two lines that change then keep their room, so nothing under them moves.
  const holds = view.state !== "few" && view.state !== "none";
  return (
    <section aria-label="Is it luck?" className="nx-obsidian nx-fade-in" style={{ padding: isMobile ? "16px 16px 8px" : "18px 20px", marginBottom: 22 }}>
      <span aria-hidden className="nx-sheen-panel" style={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" }} />
      <div style={{ ...label, marginBottom: 12 }}>◆ IS IT LUCK?</div>
      <div style={{ display: "grid", gridTemplateColumns: !isMobile && view.bars.length ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gap: 28, alignItems: "start" }}>
        <div aria-live="polite">
          <div style={{ fontFamily: UI, fontSize: 22, lineHeight: 1.25, fontWeight: 700, letterSpacing: "-0.01em", color: view.state === "reading" || view.state === "unread" ? FOG : BRIGHT }}>{view.title}</div>
          <p style={{ fontFamily: UI, fontSize: 14, lineHeight: 1.5, color: FOG, margin: "6px 0 0", minHeight: holds ? (isMobile ? 63 : 42) : undefined }}>{view.line}</p>
          {view.facts && <div style={{ fontFamily: MONO, fontSize: 11.5, lineHeight: 1.5, color: BRIGHT, marginTop: 10 }}>{view.facts}</div>}
          {view.basis && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: MUTED, marginTop: 6 }}>{view.basis}</div>}
        </div>
        {!isMobile && view.bars.length > 0 && <Bars view={view} />}
      </div>
      {isMobile ? (
        <details style={{ marginTop: 6 }}>
          <summary style={{ minHeight: 44, display: "list-item", lineHeight: "44px", cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG }}>What this can’t see</summary>
          <div style={{ paddingBottom: 10 }}><Limits items={view.limits} /></div>
        </details>
      ) : (
        <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 14, paddingTop: 12 }}>
          <div style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: FOG }}>What this can’t see</div>
          <Limits items={view.limits} />
        </div>
      )}
    </section>
  );
}
