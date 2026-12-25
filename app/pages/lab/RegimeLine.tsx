// The market regime in one line under the Lab header (borst 2026-12-05, Phase 1): "Regime · BTC 4h DOWN · Vol NORMAL ·
// Macro CLEAR", from GET /intel/regime (lab-api regime.mjs, words app/lib/regimeLine.mjs). A label on the market, not a
// signal: ink only, no green / red, a plain-words caption on the line itself (the full "Not graded" note stays in the hover + aria-label). Unread says so. Display only.
import { L as C, MONO } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { regimeLine, regimeHover, REGIME_NOTE } from "@/lib/regimeLine.mjs";
import { REGIME_CHIP } from "@/lib/notGradedChip.mjs";
import { useIsMobile } from "./useIsMobile";
import { terminalStrip } from "@/lib/pageShell.mjs";

const URL_REGIME = "https://og.nexustradinglabs.com/intel/regime";

// A sub-caption: sentence case, muted, kept whole: a plain space before it (a non-breaking one glued "CLEAR" to it and split "Macro | CLEAR" across lines at 360 px), so on a phone the whole caption drops to its own line.
const CHIP_STYLE = { color: C.text.muted, fontSize: 10, letterSpacing: "0.02em", whiteSpace: "nowrap" } as const;

type Regime = Parameters<typeof regimeLine>[0] & { stale?: boolean; builtAt?: number; ok?: boolean };
const regimeOk = (j: Regime) => !!j && j.ok !== false;

/** The regime read, shared by the Lab's one status bar. undefined = reading, null = unread. */
export function useRegime() {
  return useFeed<Regime>(URL_REGIME, { everyMs: 60_000, valid: regimeOk }).data; // undefined = reading, null = unread
}

/** The label and its "not graded" note, bare (no rule, no rails): one half of the Lab's status bar. */
export function RegimeText({ r }: { r: Regime | null | undefined }) {
  if (r === undefined) return null;
  const line = regimeLine(r);
  return (
    <span role="status" aria-label={`${line}. ${REGIME_NOTE}`} title={regimeHover(r)} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px", fontFamily: MONO, fontSize: 11, fontVariantNumeric: "tabular-nums", minWidth: 0 }}>
      <span style={{ color: r ? C.text.fog : C.text.muted }}>{line}{r?.stale ? " · stale" : ""}{" "}<span style={CHIP_STYLE}>{REGIME_CHIP}</span></span>
    </span>
  );
}

export function RegimeLine() {
  const isMobile = useIsMobile();
  const r = useRegime();
  if (r === undefined) return null;
  const line = regimeLine(r);
  return (
    <div role="status" aria-label={`${line}. ${REGIME_NOTE}`} title={regimeHover(r)} style={{
      borderBottom: `1px solid ${C.border}`,
      fontFamily: MONO, fontSize: 11, fontVariantNumeric: "tabular-nums",
    }}>
      {/* The rule runs edge to edge; the words sit on the Lab's rails (1400 px, the header's inset). */}
      <div style={{ ...terminalStrip(isMobile, { top: 5, bottom: 5 }), display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px" }}>
        <span style={{ color: r ? C.text.fog : C.text.muted }}>{line}{r?.stale ? " · stale" : ""}{" "}<span style={CHIP_STYLE}>{REGIME_CHIP}</span></span>
      </div>
    </div>
  );
}

export default RegimeLine;
