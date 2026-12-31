// The agent's exit map on the CURRENT POSITION card (borst 2026-12-18): a dot on a stop → target track, then where it
// closes in words. Every string and every mark position comes finished from app/lib/agentExitMap.mjs (exec's own
// thresholds, tested against evaluateExit); this component lays it out and formats nothing. Ink only: green / red stay
// on the P&L above it. A dot on a track with ticks, never a filling bar.
import { agentExitMap } from "@/lib/agentExitMap.mjs";
import { L as C, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { SideWords } from "@/components/SideWords";

type Props = {
  position: Record<string, unknown> | null | undefined;
  config: Record<string, unknown>;
  isMobile: boolean;
};

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";

const TICK_COLOR: Record<string, string> = {
  entry: C.text.muted,
  target: C.text.fog,
  "target-hit": C.text.faint,
  "active-stop": C.text.bright,
};

export function AgentExitMap({ position, config, isMobile }: Props) {
  const map = agentExitMap({ position, config });
  if (!map) return null;
  const t = map.track;
  return (
    <div style={{ marginTop: 12 }}>
      {t && (
        <div role="img" aria-label={t.aria} style={{ marginBottom: 10 }}>
          <div style={{ fontFamily: MONO, fontSize: 12, color: C.text.bright, marginBottom: 6 }}>{t.nowLabel}</div>
          <div style={{ position: "relative", height: 18, margin: "0 5px" }}>
            <div style={{ position: "absolute", left: 0, right: 0, top: 8, height: 1, background: C.borderStrong }} />
            <div style={{ position: "absolute", left: 0, top: 3, width: 1, height: 11, background: C.text.fog }} />
            <div style={{ position: "absolute", right: 0, top: 3, width: 1, height: 11, background: C.text.fog }} />
            {t.ticks.map((k, i) => (
              <div key={`${k.kind}-${i}`} style={{ position: "absolute", left: k.at, top: k.kind === "active-stop" ? 2 : 4, width: k.kind === "active-stop" ? 2 : 1, height: k.kind === "active-stop" ? 13 : 9, background: TICK_COLOR[k.kind] ?? C.text.muted, transform: "translateX(-50%)" }} />
            ))}
            <div style={{ position: "absolute", left: t.nowAt, top: 4, width: 9, height: 9, borderRadius: "50%", boxSizing: "border-box", background: t.beyond ? C.canvas : C.text.bright, border: `1.5px solid ${C.text.bright}`, transform: "translateX(-50%)" }} />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4, fontFamily: MONO, fontSize: 10, color: C.text.muted }}>
            <span>{t.left}</span>
            <span style={{ textAlign: "right" }}>{t.right}</span>
          </div>
        </div>
      )}
      {map.rows.map((r) => (
        <div key={r.k} style={{ display: "flex", gap: 10, padding: "5px 0", borderTop: `1px solid ${C.border}`, alignItems: "baseline" }}>
          <span style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.12em", color: C.text.muted, textTransform: "uppercase", width: isMobile ? 66 : 80, flexShrink: 0 }}>{r.k}</span>
          <span style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: "tone" in r && r.tone === "watch" ? SIGNAL.watch : C.text.fog, minWidth: 0 }}><SideWords text={r.text} /></span>
        </div>
      ))}
    </div>
  );
}
