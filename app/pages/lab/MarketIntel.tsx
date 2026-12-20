// Market snapshot (Tools · Market boards). Extracted from index.tsx.
// One view (borst 2026-12-11, PR A of the Lab synthesis audit): it used to carry its own INTEL / NEWS toggle, a second
// door to the headlines that the boards row already opens as its own pill ("News"). Now it is the intel page only.
import IntelPage from "@/pages/intel";

export function MarketIntelView({ onClose }: { onClose?: () => void }) {
  return (
    <div>
      <IntelPage embedded onClose={onClose} />
    </div>
  );
}
