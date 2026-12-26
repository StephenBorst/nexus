// The three taps on the agent's open trade (borst 2026-12-26): Move to BE · Scale out half · Finish then pause. Rules and every
// sentence come from app/lib/tradeTaps.mjs. A tap is an ask: the agent does it on its next check and its answer shows here.
import { useEffect, useState } from "react";
import { L as C, UI } from "@/config/theme";
import { TAP_TTL_MS, tapHint, tapResults, tapSent, tradeIdOf } from "@/lib/tradeTaps.mjs";
import { exitConfigOf } from "@/lib/forkExit.mjs";

type Kind = "breakeven" | "half";
type Props = {
  position: Record<string, unknown>;
  config: Record<string, unknown>;
  stopping: boolean;
  busy: boolean;
  send: (kind: Kind, trade: string) => Promise<{ at: number } | { error: string }>;
  onPause: () => void;
  onKeep: () => void;
};
type Result = { kind: Kind; at: number; ok: boolean; text: string };
const LABEL: Record<Kind, string> = { breakeven: "Move to BE", half: "Scale out half" };

export function TradeTaps({ position, config, stopping, busy, send, onPause, onKeep }: Props) {
  const trade = tradeIdOf(position);
  const [asked, setAsked] = useState<Partial<Record<Kind, { trade: string; at: number | null }>>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setAsked({}); setError(null); }, [trade]);
  if (!trade) return null;

  const results = tapResults(position) as Result[];
  const waiting = (k: Kind) => {
    const a = asked[k];
    if (!a || a.trade !== trade) return false;
    return a.at === null || (!results.some((r) => r.kind === k && r.at >= (a.at as number)) && Date.now() - a.at < TAP_TTL_MS + 120_000);
  };
  async function tap(kind: Kind) {
    if (!trade) return;
    setError(null);
    setAsked((p) => ({ ...p, [kind]: { trade, at: null } }));
    const r = await send(kind, trade);
    if ("error" in r) { setError(r.error); setAsked((p) => ({ ...p, [kind]: undefined })); return; }
    setAsked((p) => ({ ...p, [kind]: { trade, at: r.at } }));
  }

  const exits = exitConfigOf(position, config) as Record<string, unknown>;
  const kinds: Kind[] = ["breakeven", "half"];
  const btn = (off: boolean): React.CSSProperties => ({ minHeight: 44, padding: "0 16px", fontFamily: UI, fontSize: 13, color: off ? C.text.muted : C.text.bright, cursor: off ? "default" : "pointer", flex: "1 1 130px" });
  const lines = [
    ...kinds.filter(waiting).map((k) => ({ key: `w-${k}`, text: `${LABEL[k]}: ${tapSent(k)}` })),
    ...results.filter((r) => !waiting(r.kind)).map((r) => ({ key: `r-${r.kind}`, text: r.text })),
    ...kinds.filter((k) => !waiting(k) && !results.some((r) => r.kind === k && r.ok)).flatMap((k) => { const h = tapHint(position, k, exits) as string | null; return h ? [{ key: `h-${k}`, text: `${LABEL[k]}: ${h}` }] : []; }),
  ];
  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}`, display: "grid", gap: 10 }}>
      <div role="group" aria-label="This trade" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {kinds.map((k) => {
          const off = waiting(k) || !!tapHint(position, k, exits);
          return <button key={k} type="button" className="nx-pill-dark" disabled={off} onClick={() => void tap(k)} style={btn(off)}>{waiting(k) ? "Asked…" : LABEL[k]}</button>;
        })}
        <button type="button" className="nx-pill-dark" disabled={busy} onClick={stopping ? onKeep : onPause} style={btn(busy)}>{stopping ? "Keep running" : "Finish then pause"}</button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.bright }}>{error}</p>}
      {lines.length > 0 && (
        <div role="status" style={{ display: "grid", gap: 4, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog }}>
          {lines.map((l) => <span key={l.key}>{l.text}</span>)}
        </div>
      )}
      {stopping && <p style={{ margin: 0, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog }}>It opens nothing new, manages this trade until it closes, then switches off. Your settings are kept.</p>}
    </div>
  );
}
