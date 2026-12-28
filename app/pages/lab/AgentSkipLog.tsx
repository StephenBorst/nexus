// The skip log on the Agent tab (borst 2026-12-26, Agent Tier 2 #1): why the agent didn't trade, newest first, and in a dry run
// what it would have done. Every string comes finished from app/lib/skipLog.mjs; this lays them out and formats nothing. Ink,
// but the P&L of a dry run's close and the side words (long green, short red).
import { useState } from "react";
import { skipLogRows } from "@/lib/skipLog.mjs";
import { isDryRunMode } from "@/lib/dryRun.mjs";
import { L as C } from "@/config/theme";
import { SideWords } from "@/components/SideWords";

type Props = {
  /** `agentState?.skip_log`, as GET /agent/:address serves it. */
  log: unknown;
  /** `config.mode`: a dry run names the list differently. */
  mode?: string;
  loading?: boolean;
  /** The agent couldn't be read: said in words, never shown as an empty log. */
  unread?: boolean;
};

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui)";
const SHOWN = 6;

export function AgentSkipLog({ log, mode, loading = false, unread = false }: Props) {
  const [all, setAll] = useState(false);
  const view = skipLogRows(log, { loading, unread, dry: isDryRunMode(mode) });
  const rows = all ? view.rows : view.rows.slice(0, SHOWN);
  return (
    <section aria-label={view.title} className="nx-obsidian-card" style={{ padding: "12px 14px 4px", minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
        <h3 style={{ margin: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright }}>{view.title}</h3>
        {view.rows.length > 0 && <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>{view.rows.length}</span>}
      </div>
      <p style={{ margin: "2px 0 8px", fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.muted }}>{view.note}</p>
      {view.line && <p style={{ margin: 0, padding: "12px 0 14px", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>{view.line}</p>}
      {rows.length > 0 && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={r.id} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "9px 0", borderTop: `1px solid ${C.border}` }}>
              <time title={r.at} style={{ width: 30, flexShrink: 0, fontFamily: MONO, fontSize: 11, color: C.text.muted }}>{r.when}</time>
              <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: r.kind === "skip" ? C.text.fog : C.text.bright }}><SideWords text={r.text} /></div>
                {r.detail && <div style={{ marginTop: 2, fontFamily: UI, fontSize: 11.5, lineHeight: 1.5, color: C.text.muted }}>{r.detail.split(" · ").map((part: string, i: number) => <span key={i} style={/\d/.test(part) ? { fontFamily: MONO, fontSize: 11 } : undefined}>{i > 0 ? " · " : ""}<SideWords text={part} /></span>)}</div>}
              </div>
              {r.pnl && <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 12, color: r.tone === "pos" ? C.pos : r.tone === "neg" ? C.neg : C.text.fog }}>{r.pnl}</span>}
            </li>
          ))}
        </ol>
      )}
      {view.rows.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="nx-pill-dark" style={{ display: "flex", width: "100%", minHeight: 44, margin: "8px 0", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
          {all ? "Show fewer" : `Show all ${view.rows.length}`}
        </button>
      )}
    </section>
  );
}
