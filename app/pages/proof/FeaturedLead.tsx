// Oct 15 receipts, shown inside How it is measured. The story header was removed 2026-12-23 (borst: Proof simple board).
import { C } from "@/config/theme";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
// ── The Oct 15 re-validation, as it was decided ──────────────────────────────────────────────
const NEG = C.neg;
const RECEIPTS: { label: string; value: string; tone?: string }[] = [
  { label: "basis × cvd · mean R", value: "+0.19R" },
  { label: "vs random entries", value: "beats 97.3%" },
  { label: "as traded · 12h · since Sep 25", value: "−33.9 bps · 20T", tone: NEG },
  { label: "as traded · 24h · since Sep 25", value: "−30.2 bps · 20T", tone: NEG },
];

export function Oct15Result({ isMobile }: { isMobile?: boolean }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        {RECEIPTS.map((r) => (
          <div
            key={r.label}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 3,
              background: C.inset,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              padding: "10px 12px",
              flex: isMobile ? "1 1 44%" : "1 1 0",
              minWidth: 0,
            }}
          >
            <span style={{ fontFamily: MONO, fontSize: 8, letterSpacing: "0.12em", textTransform: "uppercase", color: MUTED, lineHeight: 1.4 }}>
              {r.label}
            </span>
            <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color: r.tone || BRIGHT, whiteSpace: "nowrap" }}>
              {r.value}
            </span>
          </div>
        ))}
      </div>
      <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
        Better entries than chance; its exits gave it back. Three other basis reads fell to noise. Paper wallets
        keep running. Measured Oct 15, 19:06 UTC.
      </p>
    </div>
  );
}
