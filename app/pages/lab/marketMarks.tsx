// Two small marks the market table draws in a cell (borst 2026-12-24).
import { L as C, MONO, sideColor } from "@/config/theme";

/** How often a market charges, when it isn't every 8h. Sits left of the number, so the digits stay lined up. */
export function EveryTag({ every }: { every: string | null }) {
  if (!every) return null;
  return <span title={`This market charges every ${every}. The rate shown is scaled to 8h, so rows compare.`} style={{ fontFamily: MONO, fontSize: 9.5, fontWeight: 400, color: C.text.muted, marginRight: 5 }}>{every}</span>;
}

/** Top wallets' lean as a dot on a short track: short end left, long end right, a tick at even. The dot is green when they lean long, red
 *  when they lean short (sideColor, borst 2026-12-28), muted when they don't lean. */
export function LeanMark({ p }: { p: { pos: number; side: string } | null }) {
  if (!p) return null;
  return (
    <span aria-hidden="true" title="Tracked wallets: short end left, long end right" style={{ display: "block", position: "relative", width: 40, height: 8, margin: "4px 0 0 auto" }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: 3.5, height: 1, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: "50%", top: 1, width: 1, height: 6, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: `calc(${p.pos * 100}% - 3px)`, top: 1, width: 6, height: 6, borderRadius: "50%", background: sideColor(p.side, C.text.muted) }} />
    </span>
  );
}

/** "2S · 7L": only the count on the side they lean to wears that side's colour. No lean = both stay neutral. */
export function SmartCount({ text, side }: { text: string; side: string | null }) {
  const parts = text.split(" · ");
  if (parts.length !== 2 || (side !== "LONG" && side !== "SHORT")) return <>{text}</>;
  return <><span style={{ color: side === "SHORT" ? sideColor("SHORT") : undefined }}>{parts[0]}</span> · <span style={{ color: side === "LONG" ? sideColor("LONG") : undefined }}>{parts[1]}</span></>;
}
