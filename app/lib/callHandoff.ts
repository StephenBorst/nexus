// One hand-off from any market surface to the Thesis Engine (2026-11-21; a URL since 2026-12-05, Phase 2): the board
// writes the call link (app/lib/callLink.mjs) and opens it, so a reload or the back button lands on the same draft.
// `chosen` = the trader tapped the side on the board (the drawer / table / Forecast pickers): it commits and the levels
// build on arrival. Without it the side is the board's lean, shown outlined until the trader taps it. The board's
// numbers ride as facts; the Thesis Engine shows them as "Started from" and writes nothing into the note by itself.
import { callHref } from "@/lib/callLink.mjs";

export type CallSource = "market-drawer" | "market-table" | "forecast-divergence" | "smart-consensus" | "smart-open" | "crowd-smart" | "proof";

/** Opens the Thesis Engine on this market. false = a bad market, side or source (nothing opened). */
export function handOffCall(
  market: string, side: "LONG" | "SHORT", navigate: (to: string) => void, source: CallSource = "market-drawer",
  { chosen = true, facts = {} }: { chosen?: boolean; facts?: Record<string, string | number | null | undefined> } = {},
): boolean {
  const href = callHref({ market, side, chosen, source, facts });
  if (!href) return false;
  navigate(href);
  try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } })); } catch { /* non-browser */ }
  return true;
}
