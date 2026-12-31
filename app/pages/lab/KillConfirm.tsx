// The KILL question, asked in the app's own sheet. Yes runs the same kill request as before; anything else sends nothing.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { L as C, UI } from "@/config/theme";
import { useEscapeKey } from "@/utils/a11y";

export default function KillConfirm({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  useEscapeKey(onCancel);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancelRef.current?.focus(); }, []);
  const btn: React.CSSProperties = { flex: "1 1 140px", minHeight: 44, borderRadius: 9999, fontFamily: UI, fontSize: 14, fontWeight: 600, cursor: "pointer" };
  return createPortal(
    <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.75)", display: "flex", overflowY: "auto", padding: 16 }}>
      <div role="alertdialog" aria-modal="true" aria-label="Kill switch" className="nx-obsidian-card" style={{ margin: "auto", width: "100%", maxWidth: 420, minWidth: 0, boxSizing: "border-box", padding: 18 }}>
        <h2 style={{ margin: 0, fontFamily: UI, fontSize: 16, fontWeight: 600, color: C.text.bright }}>Kill switch</h2>
        <p style={{ margin: "8px 0 16px", fontFamily: UI, fontSize: 13.5, lineHeight: 1.5, color: C.text.fog }}>Closes any open position at market now, then switches the agent off.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button ref={cancelRef} type="button" onClick={onCancel} className="nx-pill-dark" style={{ ...btn, color: C.text.bright }}>Cancel</button>
          <button type="button" onClick={onConfirm} className="nx-pill-dark" style={{ ...btn, color: C.text.bright, borderColor: C.text.bright }}>Kill agent</button>
        </div>
      </div>
    </div>, document.body);
}
