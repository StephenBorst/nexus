// The agent Ask Nexus drafted from a sentence, under its answer (borst 2026-12-27): every setting, what nobody said, what was left out
// and why, and one button that opens the fork sheet filled in. Every line is written by app/lib/agentDraft.mjs, never by the AI, so
// the card is right even when the prose above it isn't. Nothing here starts an agent.
import { UI, C, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { SideWords } from "@/components/SideWords";

export type AgentDraft = {
  leftOut: string[]; ask: { said: string; earlier: string[]; args: Record<string, unknown> | null };
} & (
  | { ok: true; read: string; name: string; picks: { coins: string[]; margin: number; leverage: number; hold: number; mode: string; exit: { stopAtr: number; targetR: number; halfAtR: number; beAtR: number; trailR: number } }; summary: string; rows: [string, string][]; assumed: string[]; notes: string[] }
  | { ok: false; line: string; options: { id: string; name: string }[] }
);

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;
const small: React.CSSProperties = { margin: 0, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: FOG, overflowWrap: "anywhere" };

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <p style={{ ...small, fontSize: 12, fontWeight: 600, color: BRIGHT }}><SideWords text={title} /></p>
      <ul style={{ margin: 0, paddingLeft: 16, display: "grid", gap: 3 }}>
        {lines.map((l) => <li key={l} style={small}><SideWords text={l} /></li>)}
      </ul>
    </div>
  );
}

export function AgentDraftCard({ draft, onReview, onPick }: { draft: AgentDraft; onReview: () => void; onPick: (id: string) => void }) {
  return (
    <section aria-label="Your agent, drafted" className="nx-agent-draft" style={{ width: "100%", boxSizing: "border-box", display: "grid", gap: 12, padding: 14, borderRadius: 12, border: `1px solid ${C.border}`, background: "var(--nx-raised, #181b20)" }}>
      {draft.ok ? (
        <>
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", columnGap: 14, rowGap: 6 }}>
            {draft.rows.map(([k, v]) => [
              <dt key={k} style={{ ...small, color: MUTED }}>{k}</dt>,
              <dd key={`${k}-v`} style={{ ...small, color: BRIGHT }}><SideWords text={v} /></dd>,
            ])}
          </dl>
          {draft.notes.map((n) => <p key={n} style={{ ...small, color: SIGNAL.watch }}><SideWords text={n} /></p>)}
          <Lines title="You didn’t say, so" lines={draft.assumed} />
        </>
      ) : draft.options.length > 0 && (
        <div role="group" aria-label="Pick a strategy" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {draft.options.map((o) => (
            <button key={o.id} type="button" className="nx-pill-dark" onClick={() => onPick(o.id)} style={{ minHeight: 44, padding: "0 14px", fontFamily: UI, fontSize: 13, color: BRIGHT }}><SideWords text={o.name} /></button>
          ))}
        </div>
      )}
      <Lines title="Left out" lines={draft.leftOut} />
      {draft.ok && (
        <button type="button" className="nx-pill-silver" onClick={onReview} style={{ minHeight: 46, width: "100%", fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>
          {draft.picks.coins.length ? "Review & launch" : "Pick coins"}
        </button>
      )}
    </section>
  );
}
