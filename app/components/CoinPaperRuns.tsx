// The token page's paper card (borst 2026-11-29): which registered reads hold a paper trade on the coin on screen right
// now, from the Wire's own `runs` (GET /intel/wire, read through sharedJson so it shares the Wire's request; no new
// source). This coin's runs: name + "17 of 30 · open ARB long · last …" (one trade's R, never a sum). None here but some
// elsewhere: one quiet line + a link to the Lab. None anywhere: "No active read." Unread says so. Rules
// `coinPeeks` / `coinPeekHeadline` in app/lib/wirePipeline.mjs (tested). Display only: no grade, no side tally.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { coinPeeks, coinPeekHeadline, peekLine, PEEKS_LINE } from "@/lib/wirePipeline.mjs";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";

type Peek = { axis: string; name: string; house: boolean; count: number | null; target: number; open: { coin: string; side: string; openedAt: string | null }; last: unknown };

export function CoinPaperRuns({ coin, style }: { coin: string; style?: React.CSSProperties }) {
  const [runs, setRuns] = useState<Peek[] | null | undefined>(undefined); // undefined = reading, null = unread
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL)
      .then((j: { runs?: Peek[] } | null) => { if (alive) setRuns(Array.isArray(j?.runs) ? j!.runs! : null); })
      .catch(() => { if (alive) setRuns(null); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  if (runs === undefined) return null; // reading: no flash of "No active read"
  const v = coinPeeks(runs ?? undefined, coin);
  const head = coinPeekHeadline(v);
  const quiet = v.state !== "here";

  return (
    <section aria-label={`Paper runs on ${v.coin}`} style={{
      background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: quiet ? "10px 14px" : 14, marginBottom: 12, ...style,
    }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, flex: 1 }}>PAPER RUNS</span>
        {v.state === "elsewhere" && <Link to="/lab" style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, whiteSpace: "nowrap" }}>See them →</Link>}
      </div>
      <div style={{ fontFamily: UI, fontSize: 12.5, color: quiet ? C.text.muted : C.text.fog, marginTop: 4, lineHeight: 1.5 }}>{head}</div>
      {v.state === "here" && (
        <>
          {(v.here as Peek[]).map((p) => (
            <div key={p.axis} style={{ marginTop: 10 }}>
              <Link to={`/proof/paper/${p.axis}`} style={{ fontFamily: UI, fontSize: 14, color: C.text.bright, textDecoration: "none" }}>{p.name}</Link>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.fog, marginTop: 2, lineHeight: 1.5 }}>{peekLine(p)}</div>
            </div>
          ))}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: C.text.muted, marginTop: 10, lineHeight: 1.5 }}>{PEEKS_LINE}</div>
        </>
      )}
    </section>
  );
}

export default CoinPaperRuns;
