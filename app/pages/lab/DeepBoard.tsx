// One deep board, open under the market table (borst 2026-11-20: the lens strip folded into the Wire, the table and the
// coin drawer). The board pills open it; one at a time; Close puts it away. Rules: app/lib/intelLenses.mjs.
// It never moves the page (borst 2026-12-29): opening or switching a board leaves the scroll where it was, title and both tab rows in view.
import { L as C, UI } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { boardById } from "@/lib/intelLenses.mjs";

// bare: the board draws its own header bar (title, subtitle, live status, Close), so this wrapper adds none (Market snapshot).
export function DeepBoard({ id, onClose, render, bare = false }: { id: string; onClose: () => void; render: (id: string) => React.ReactNode; bare?: boolean }) {
  const isMobile = useIsMobile();
  const board = boardById(id);
  if (!board) return null;
  return (
    <section aria-label={board.label} className="nx-fade-in" style={{ marginBottom: isMobile ? 24 : 32 }}>
      {!bare && (
        <>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <div style={{ fontFamily: UI, fontSize: 17, fontWeight: 600, letterSpacing: "-0.01em", color: C.text.bright }}>{board.label}</div>
          <button type="button" onClick={onClose} className="nx-text-action"
            style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>Close</button>
        </div>
        <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, marginTop: 4, marginBottom: 12 }}>{board.sub}</div>
        </>
      )}
      {render(id)}
    </section>
  );
}

export default DeepBoard;
