// The Lab's second line, under the story: this week by style of bot in one row, with the coin flip beside them, then where
// different styles hold the same side. The full radar (30 days, win rates) is on the Proof tab. Same payload and words
// (GET /signals/story); fixed heights (labReserve.mjs), so the board under it never moves.
import { C, MONO, UI } from "@/config/theme";
import { Agreements } from "@/components/Agreements";
import { useStory, toneInk } from "@/components/MarketStory";
import { FAMILY_STRIP_H, RADAR_ROWS } from "@/lib/labReserve.mjs";

export function FamilyStrip({ isMobile }: { isMobile: boolean }) {
  const { story } = useStory();
  const flip = story?.board?.yardsticks[0];
  const cells = story ? [...story.families.map((f) => ({ key: f.key, name: f.name, c: f.d7 })), ...(flip ? [{ key: flip.axis, name: flip.name, c: flip.d7 }] : [])]
    : Array.from({ length: RADAR_ROWS + 1 }, (_, i) => ({ key: String(i), name: i ? "" : story === null ? "Unread" : "Reading…", c: null }));
  return (
    <section aria-label="This week by style" style={{ marginBottom: 14 }}>
      <div className={`nx-obsidian${isMobile ? " nx-fade-edge" : ""}`} style={{ height: FAMILY_STRIP_H, boxSizing: "border-box", display: "flex", overflowX: "auto", overflowY: "hidden", marginBottom: 8 }}>
        <div style={{ flex: "0 0 auto", display: "grid", alignContent: "center", padding: "0 12px", fontFamily: UI, fontSize: 12, lineHeight: "17px", color: C.text.muted }}><span>This week</span><span>by style</span></div>
        {cells.map((f) => (
          <div key={f.key} style={{ flex: "1 0 88px", display: "grid", alignContent: "center", padding: "0 10px", borderLeft: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>
            <span style={{ fontFamily: UI, fontSize: 12, lineHeight: "17px", color: C.text.fog }}>{f.name}</span>
            <span style={{ fontFamily: MONO, fontSize: 13, lineHeight: "18px", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: f.c ? toneInk(f.c.tone) : C.text.muted }}>{f.c?.usd ?? "—"}</span>
          </div>
        ))}
        {isMobile && <span className="nx-fade-end" aria-hidden="true" />}
      </div>
      <Agreements isMobile={isMobile} />
    </section>
  );
}
