// The market regime in one line under the Lab header (borst 2026-12-05, Phase 1): "Regime · BTC 4h DOWN · Vol NORMAL ·
// Macro CLEAR", from GET /intel/regime (lab-api regime.mjs, words app/lib/regimeLine.mjs). A label on the market, not a
// signal: ink only, no green / red, "not graded" on the line itself. Unread says so. Display only.
import { useEffect, useState } from "react";
import { C, MONO } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { regimeLine, regimeHover, REGIME_NOTE } from "@/lib/regimeLine.mjs";
import { useIsMobile } from "./useIsMobile";
import { terminalStrip } from "@/lib/pageShell.mjs";

const URL_REGIME = "https://og.nexustradinglabs.com/intel/regime";

type Regime = Parameters<typeof regimeLine>[0] & { stale?: boolean; builtAt?: number };

/** The regime read, shared by the Lab's one status bar. undefined = reading, null = unread. */
export function useRegime() {
  const [r, setR] = useState<Regime | null | undefined>(undefined); // undefined = reading, null = unread
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(URL_REGIME)
      .then((j: (Regime & { ok?: boolean }) | null) => { if (alive) setR(j && j.ok !== false ? j : null); })
      .catch(() => { if (alive) setR(null); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  return r;
}

/** The label and its "not graded" note, bare (no rule, no rails): one half of the Lab's status bar. */
export function RegimeText({ r }: { r: Regime | null | undefined }) {
  if (r === undefined) return null;
  const line = regimeLine(r);
  return (
    <span role="status" aria-label={`${line}. ${REGIME_NOTE}`} title={regimeHover(r)} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px", fontFamily: MONO, fontSize: 11, fontVariantNumeric: "tabular-nums", minWidth: 0 }}>
      <span style={{ color: r ? C.text.fog : C.text.muted }}>{line}{r?.stale ? " · stale" : ""}{"\u00A0"}<span style={{ color: C.text.muted, fontSize: 10, letterSpacing: "0.08em", whiteSpace: "nowrap" }}>NOT GRADED</span></span>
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
        <span style={{ color: r ? C.text.fog : C.text.muted }}>{line}{r?.stale ? " · stale" : ""}{"\u00A0"}<span style={{ color: C.text.muted, fontSize: 10, letterSpacing: "0.08em", whiteSpace: "nowrap" }}>NOT GRADED</span></span>
      </div>
    </div>
  );
}

export default RegimeLine;
