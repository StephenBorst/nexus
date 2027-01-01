// Two small marks the market table draws in a cell (borst 2026-12-24).
import { L as C, MONO, sideColor } from "@/config/theme";

/** How often a market charges, when it isn't every 8h. Sits left of the number, so the digits stay lined up. */
export function EveryTag({ every }: { every: string | null }) {
  if (!every) return null;
  return <span title={`This market charges every ${every}. The rate shown is scaled to 8h, so rows compare.`} style={{ fontFamily: MONO, fontSize: 9.5, fontWeight: 400, color: C.text.fog, marginRight: 5 }}>{every}</span>;
}

/** Top wallets' split as a 2px bar under the counts, in their order: short (red) on the left, long (green) on the right. `p.pos` is the long
 *  share (leanPoint). No tracked wallet = no bar. It hangs below the text, so the figures stay on one line across the row. */
export function SplitMark({ p }: { p: { pos: number } | null }) {
  if (!p) return null;
  return (
    <span aria-hidden="true" className="nx-mkt-split">
      <span style={{ flex: `${1 - p.pos} 0 0`, background: sideColor("SHORT") }} />
      <span style={{ flex: `${p.pos} 0 0`, background: sideColor("LONG") }} />
    </span>
  );
}
