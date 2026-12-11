// Market snapshot (Tools · Market boards). Extracted from index.tsx.
// One view (borst 2026-12-11, PR A of the Lab synthesis audit): it used to carry its own INTEL / NEWS toggle, a second
// door to the headlines that the boards row already opens as its own pill ("News"). Now it is the intel page only.
import { C } from "@/config/theme";
import IntelPage from "@/pages/intel";

export function MarketIntelView() {
  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 9, color: C.text.muted, fontFamily: "var(--nx-font-mono)", letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: 5 }}>Scout</div>
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 24, fontWeight: 600, color: C.text.bright, lineHeight: 1.1, letterSpacing: "-0.02em" }}>The Market Terminal</div>
      </div>
      <IntelPage embedded />
    </div>
  );
}
