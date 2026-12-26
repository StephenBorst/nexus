// The Dry run choice under the Paper / Assisted / Autonomous row (borst 2026-12-26, Agent Tier 2 #2), full width so the row above
// keeps its size on a phone. Picked = what it does and what it can't see, in the same box. Words: app/lib/dryRun.mjs.
import { DRY_RUN, DRY_RUN_DESC, DRY_RUN_LABEL, DRY_RUN_LIMITS, DRY_RUN_NOTE, isDryRun } from "@/lib/dryRun.mjs";
import { paperOnlyRefusal } from "@/lib/liveArming.mjs";
import { L as C, SIGNAL } from "@/config/theme";

type Props<T> = { config: T; onPick: (next: T) => void };

export function DryRunMode<T extends { mode: string }>({ config, onPick }: Props<T>) {
  const picked = isDryRun(config);
  const next = { ...config, mode: DRY_RUN } as T;
  const blocked = paperOnlyRefusal(next); // a strategy that runs on paper only would open nothing
  const ui = { margin: 0, fontFamily: "var(--nx-font-ui)", lineHeight: 1.5 } as const;
  return (
    <div style={{ marginTop: 8, border: `1px solid ${picked ? C.text.bright : C.border}`, borderRadius: 4, background: picked ? C.inset : C.surface }}>
      <button type="button" aria-pressed={picked} onClick={() => onPick(next)} style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 10, width: "100%", minHeight: 44, padding: "10px 14px", background: "none", border: "none", textAlign: "left", cursor: "pointer" }}>
        <span style={{ ...ui, fontSize: 13, fontWeight: 600, color: picked ? C.text.bright : C.text.fog }}>{DRY_RUN_LABEL}</span>
        <span style={{ ...ui, fontSize: 12, color: picked ? C.text.fog : C.text.muted }}>{DRY_RUN_DESC}</span>
      </button>
      {picked && (
        <div style={{ padding: "0 14px 12px" }}>
          {blocked && <p style={{ ...ui, fontSize: 12, color: SIGNAL.watch, marginBottom: 6 }}>{blocked}</p>}
          <p style={{ ...ui, fontSize: 12, color: C.text.fog }}>{DRY_RUN_NOTE}</p>
          <p style={{ ...ui, fontSize: 12, color: C.text.muted, marginTop: 6 }}>{DRY_RUN_LIMITS}</p>
        </div>
      )}
    </div>
  );
}
