// One Details tap for a card's depth (Smart Money).
import { useState, type ReactNode } from "react";
import { C } from "@/config/theme";

const UI = "var(--nx-font-ui, sans-serif)";
const MUTED = C.text.muted;

/** One Details tap for the depth. */
export function Details({ label = "Details", children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        style={{ background: "none", border: "none", padding: "4px 0", minHeight: 28, cursor: "pointer", fontFamily: UI, fontSize: 12.5, color: MUTED }}>
        {label} {open ? "−" : "+"}
      </button>
      {open && <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 6 }}>{children}</div>}
    </div>
  );
}
