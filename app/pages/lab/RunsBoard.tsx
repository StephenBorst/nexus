// The Lab's board, two ways to look at the same bots: By engine (the open board, what each one made) or By coin (the Hero
// Table: every market, and which engines hold it). By engine is what opens; the coin table loads when it's asked for.
import { lazy, Suspense, useState } from "react";
import { C, UI } from "@/config/theme";
import OpenBoard from "@/components/OpenBoard";
import { shareLoad } from "@/lib/routePreload.mjs";

const HeroTable = lazy(shareLoad(() => import("./HeroTable")));

export function RunsBoard({ isMobile }: { isMobile: boolean }) {
  const [by, setBy] = useState<"engine" | "coin">("engine");
  const toggle = (
    <div role="group" aria-label="Show" style={{ display: "inline-flex", border: `1px solid ${C.borderStrong}`, borderRadius: 999, overflow: "hidden" }}>
      {([["engine", "By engine"], ["coin", "By coin"]] as const).map(([id, label]) => (
        <button key={id} type="button" aria-pressed={by === id} onClick={() => setBy(id)}
          style={{ minHeight: 36, padding: "0 14px", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 12.5, fontWeight: 600, background: by === id ? C.text.bright : "transparent", color: by === id ? C.canvas : C.text.fog }}>{label}</button>
      ))}
    </div>
  );
  if (by === "engine") return <OpenBoard isMobile={isMobile} action={toggle} />;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>{toggle}</div>
      <Suspense fallback={<div style={{ minHeight: "60vh", fontFamily: UI, fontSize: 13, color: C.text.muted }}>Reading every market…</div>}><HeroTable /></Suspense>
    </div>
  );
}
