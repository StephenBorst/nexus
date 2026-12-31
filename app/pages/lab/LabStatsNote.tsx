import { L as C, LAB_SIGNAL as SIGNAL, LAB_LINE as LINE } from "@/config/theme";
import type { labStatsNote } from "@/lib/labStats.mjs";

// The one line under the header numbers while FINISHED TRADES / WIN RATE / LOCKED IN are dashes: why, and the one
// thing to do about it. Nothing renders when the numbers are there.
type Note = ReturnType<typeof labStatsNote>;

export function LabStatsNote({ note, onSign, isMobile, inline = false }: { note: Note; onSign: () => void; isMobile: boolean; inline?: boolean }) {
  if (!note) return null;
  // inline (2026-12-06): rides the stats row, right-aligned, instead of a full-width row of its own.
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: inline ? 0 : isMobile ? "0 14px 12px" : "0 20px 14px", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: C.text.muted }}>
      <span>{note.text}</span>
      {note.action === "sign" && (
        <button type="button" onClick={onSign}
          title="Sign a message (no funds move) so Nexus can read your closed trades. Once a day."
          style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600, color: SIGNAL.watch, background: SIGNAL.watchBg, border: `1px solid ${LINE.watch}`, borderRadius: 999, padding: "0 10px", height: isMobile ? 32 : 28, cursor: "pointer", whiteSpace: "nowrap" }}>
          Sign to show
        </button>
      )}
      {note.href && (
        <a href={note.href} target="_blank" rel="noreferrer" className="nx-text-action" style={{ color: C.text.fog }}>Register a key</a>
      )}
    </div>
  );
}
