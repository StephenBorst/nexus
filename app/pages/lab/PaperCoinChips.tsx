// "Paper open" chips (borst 2026-11-29, "has a read" discovery): one thin row by the Lab's market tape naming the coins a
// registered read holds a paper trade on right now, most reads first: "Paper open: ARB ×4 · BTC ×3 · WLD · …". From the
// Wire's own `runs` (sharedJson, the Wire's request; no new source). Logos = Orderly's public coin logos, the ones the
// market tape already loads (hidden if one fails). A chip opens the coin's panel, where its paper card sits. Counts only:
// no side, no grade. Hidden while reading, when unread, or when nothing is open. The tape itself is untouched.
import { useEffect, useState } from "react";
import { C, MONO, UI, CHIP_SCROLL_GAP } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { openCoinChips } from "@/lib/wirePipeline.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { useIsMobile } from "./useIsMobile";
import { terminalStrip } from "@/lib/pageShell.mjs";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";
const LOGO = (coin: string) => `https://oss.orderly.network/static/symbol_logo/${coin}.png`;

/** Coins with an open paper trade, shared by the Lab's one status bar. */
export function useOpenChips() {
  const [chips, setChips] = useState<{ coin: string; n: number }[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL)
      .then((j: { runs?: unknown[] } | null) => { if (alive) setChips(openCoinChips(j?.runs) as { coin: string; n: number }[]); })
      .catch(() => { if (alive) setChips([]); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  return chips;
}

const chipStyle = { display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 9px 2px 5px", cursor: "pointer", fontFamily: UI, fontSize: 12, color: C.text.fog } as const;

/** The label + the chips, bare (they scroll sideways inside their own box): the other half of the status bar. */
export function PaperChipsRow({ chips }: { chips: { coin: string; n: number }[] }) {
  if (!chips.length) return null;
  return (
    <span aria-label="Coins with an open paper trade" className="nx-noscrollbar" style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0, maxWidth: "100%", overflowX: "auto", whiteSpace: "nowrap", scrollbarWidth: "none" }}>
      <span title="A registered read holds a paper trade on these coins right now. A count, not a grade." style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, flexShrink: 0 }}>PAPER OPEN</span>
      {chips.map((c) => (
        <button key={c.coin} type="button" onClick={() => openMarket(c.coin)} title={`${c.n} ${c.n === 1 ? "read holds" : "reads hold"} a paper trade on ${c.coin}`} style={chipStyle}>
          <img src={LOGO(c.coin)} alt="" width={14} height={14} loading="lazy" style={{ borderRadius: "50%" }}
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
          <span style={{ color: C.text.bright }}>{c.coin}</span>
          {c.n > 1 && <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>×{c.n}</span>}
        </button>
      ))}
    </span>
  );
}

export function PaperCoinChips() {
  const isMobile = useIsMobile();
  const chips = useOpenChips();
  if (!chips.length) return null;

  return (
    <nav aria-label="Coins with an open paper trade" style={{ borderBottom: `1px solid ${C.border}`, overflowX: "auto", whiteSpace: "nowrap" }}>
     {/* The rule runs edge to edge; the chips sit on the Lab's rails. */}
     <div style={{ ...terminalStrip(isMobile, { top: 6, bottom: isMobile ? 6 + CHIP_SCROLL_GAP : 6 }), display: "flex", alignItems: "center", gap: 8 }}>
      <span title="A registered read holds a paper trade on these coins right now. A count, not a grade." style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, flexShrink: 0 }}>PAPER OPEN</span>
      {chips.map((c) => (
        <button key={c.coin} type="button" onClick={() => openMarket(c.coin)} title={`${c.n} ${c.n === 1 ? "read holds" : "reads hold"} a paper trade on ${c.coin}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0, background: "transparent", border: `1px solid ${C.border}`, borderRadius: 12, padding: "2px 9px 2px 5px", cursor: "pointer", fontFamily: UI, fontSize: 12, color: C.text.fog }}>
          <img src={LOGO(c.coin)} alt="" width={14} height={14} loading="lazy" style={{ borderRadius: "50%" }}
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
          <span style={{ color: C.text.bright }}>{c.coin}</span>
          {c.n > 1 && <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>×{c.n}</span>}
        </button>
      ))}
     </div>
    </nav>
  );
}

export default PaperCoinChips;
