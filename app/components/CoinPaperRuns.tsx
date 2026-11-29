// Paper on one coin (borst 2026-11-29: "the card exists but sits too low. Move it up."). From the Wire's own `coins`
// (GET /intel/wire, read through sharedJson so the strip, the card and the Wire share one request; no new source):
//   - CoinPaperStrip: ONE line right under the price header, "PAPER · 4 reads trading ARB now →"; nothing on this coin =
//     no strip. A tap scrolls to the card (the card stays where it is).
//   - CoinPaperRuns: the card. Each read holding a paper trade on this coin now, or that closed one here in the last
//     24h, with ITS LAST TRADE ON THIS COIN (never the read's last trade elsewhere); "No active read on X." (and
//     nothing more) when neither is true; unread says so.
// The coin panel (drawer / dock) puts the strip right under its price, quiet line included (`quiet`), and the card
// under its action row only when there is something on the coin (`hideQuiet`). Each surface passes its own card id.
// Rules: coinView / coinStripLine / coinHeadline / coinEntryLine in app/lib/wirePipeline.mjs (tested). Display only.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { coinView, coinStripLine, coinHeadline, coinEntryLine, PEEKS_LINE } from "@/lib/wirePipeline.mjs";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";
export const COIN_PAPER_ID = "coin-paper-runs";

type Entry = { axis: string; name: string; count: number | null; target: number; open: { side: string; openedAt: string | null } | null; lastHere: unknown; closedRecently: boolean };
type View = { state: "unread" | "none" | "here"; coin: string; entries: Entry[]; open: number; closed: number };

/** The Wire reply, shared with every other reader of it; undefined while reading, null when it couldn't be read. */
function useWire(): unknown | null | undefined {
  const [wire, setWire] = useState<unknown | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL).then((j: unknown) => { if (alive) setWire(j ?? null); }).catch(() => { if (alive) setWire(null); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  return wire;
}

function goToCard(id: string) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.style.outline = `1px solid ${C.text.fog}`;
  window.setTimeout(() => { el.style.outline = "none"; }, 1400);
}

/** The one line under the price header. Renders nothing while reading or when unread; nothing on this coin = no strip,
 *  or (`quiet`, the coin panel) the quiet line "No active read on ARB." in muted ink, not a button. */
export function CoinPaperStrip({ coin, style, target = COIN_PAPER_ID, quiet = false }: { coin: string; style?: React.CSSProperties; target?: string; quiet?: boolean }) {
  const wire = useWire();
  if (!wire) return null;
  const v = coinView(wire, coin) as View;
  const line = coinStripLine(v);
  if (!line) {
    if (!quiet || v.state === "unread") return null;
    return (
      <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, padding: "7px 12px", border: `1px solid ${C.border}`, borderRadius: 8, ...style }}>
        PAPER · {coinHeadline(v)}
      </div>
    );
  }
  return (
    <button type="button" onClick={() => goToCard(target)} aria-controls={target}
      style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 12px", cursor: "pointer", ...style }}>
      <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.bright, flex: 1, minWidth: 0, lineHeight: 1.45 }}>{line}</span>
      <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>→</span>
    </button>
  );
}

export function CoinPaperRuns({ coin, style, id = COIN_PAPER_ID, hideQuiet = false }: { coin: string; style?: React.CSSProperties; id?: string; hideQuiet?: boolean }) {
  const wire = useWire();
  if (wire === undefined) return null; // reading: no flash of "No active read"
  const v = coinView(wire, coin) as View;
  if (hideQuiet && v.state !== "here") return null;
  const quiet = v.state !== "here";
  const now = Date.now();

  return (
    <section id={id} aria-label={`Paper runs on ${v.coin}`} style={{
      background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: quiet ? "10px 14px" : 14, marginBottom: 12,
      transition: "outline-color 0.4s", ...style,
    }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, flex: 1 }}>PAPER RUNS</span>
      </div>
      <div style={{ fontFamily: UI, fontSize: 12.5, color: quiet ? C.text.muted : C.text.fog, marginTop: 4, lineHeight: 1.5 }}>{coinHeadline(v)}</div>
      {v.state === "here" && (
        <>
          {v.entries.map((e) => (
            <div key={e.axis} style={{ marginTop: 10 }}>
              <Link to={`/proof/paper/${e.axis}`} style={{ fontFamily: UI, fontSize: 14, color: C.text.bright, textDecoration: "none" }}>{e.name}</Link>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, marginTop: 2, lineHeight: 1.5 }}>{coinEntryLine(e, now)}</div>
            </div>
          ))}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 10, lineHeight: 1.5 }}>{PEEKS_LINE}</div>
        </>
      )}
    </section>
  );
}

export default CoinPaperRuns;
