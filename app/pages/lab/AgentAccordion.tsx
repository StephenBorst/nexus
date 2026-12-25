import { useState } from "react";
import { L as C } from "@/config/theme";

// ── AgentAccordion — a native <details> section for the Agent config (scroll diet, UI only) ─────────────────────
// Native on purpose: a closed <details> keeps its children MOUNTED, so no form field, draft or in-flight edit is lost
// when a section is folded. The header carries a one-line summary of the section's current values, so a folded section
// still reads. The open state is kept per device under `storageKey`. Nothing here reads or writes the agent's config.

const UI = "var(--nx-font-ui, sans-serif)";

export function AgentAccordion({ id, title, summary, defaultOpen = false, children }: {
  id: string; title: string; summary?: string; defaultOpen?: boolean; children: React.ReactNode;
}) {
  const key = `nx_agent_acc_${id}`;
  const [open, setOpen] = useState<boolean>(() => {
    try { const v = window.localStorage.getItem(key); if (v != null) return v === "1"; } catch { /* private mode */ }
    return defaultOpen;
  });
  return (
    <details
      className="nx-acc"
      open={open}
      onToggle={(e) => {
        const next = (e.currentTarget as HTMLDetailsElement).open;
        if (next === open) return;
        setOpen(next);
        try { window.localStorage.setItem(key, next ? "1" : "0"); } catch { /* ignore */ }
      }}
      style={{ marginTop: 12, borderTop: `1px solid ${C.border}`, minWidth: 0 }}
    >
      <summary style={{ listStyle: "none", cursor: "pointer", padding: "14px 2px", minHeight: 44, boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
          <span aria-hidden style={{
            width: 20, height: 20, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 5,
            border: `1px solid ${open ? C.borderStrong : C.border}`, color: open ? C.text.bright : C.text.muted,
            transition: "transform 0.15s", transform: open ? "rotate(90deg)" : "none",
          }}>
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M2.75 1.25L5.5 4L2.75 6.75" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, letterSpacing: "-0.005em", color: open ? C.text.bright : C.text.fog }}>{title}</div>
            {summary && (
              <div style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{summary}</div>
            )}
          </div>
        </div>
      </summary>
      <div style={{ paddingTop: 4, paddingBottom: 6, minWidth: 0 }}>{children}</div>
    </details>
  );
}

export default AgentAccordion;
