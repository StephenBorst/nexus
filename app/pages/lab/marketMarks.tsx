// Two small marks the market table and the Crowd board share (borst 2026-12-24), so a coin reads the same on both. Ink only.
import { L as C, MONO } from "@/config/theme";

/** How often a market charges, when it isn't every 8h. Sits left of the number, so the digits stay lined up. */
export function EveryTag({ every }: { every: string | null }) {
  if (!every) return null;
  return <span title={`This market charges every ${every}. The rate shown is scaled to 8h, so rows compare.`} style={{ fontFamily: MONO, fontSize: 9.5, fontWeight: 400, color: C.text.muted, marginRight: 5 }}>{every}</span>;
}

/** Top wallets' lean as a dot on a short track: short end left, long end right, a tick at even. Ink, never green/red. */
export function LeanMark({ p }: { p: { pos: number; side: string } | null }) {
  if (!p) return null;
  const leaning = p.side === "LONG" || p.side === "SHORT";
  return (
    <span aria-hidden="true" title="Tracked wallets: short end left, long end right" style={{ display: "block", position: "relative", width: 40, height: 8, margin: "4px 0 0 auto" }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: 3.5, height: 1, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: "50%", top: 1, width: 1, height: 6, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: `calc(${p.pos * 100}% - 3px)`, top: 1, width: 6, height: 6, borderRadius: "50%", background: leaning ? C.text.bright : C.text.muted }} />
    </span>
  );
}
