// Simple chart's candle sizes: four pills (m, H, D, Y), each opening its own sizes. The pill holding the open size shows it.
import { useEffect, useRef, useState } from "react";
import { C, UI } from "@/config/theme";
import { TF_GROUPS, timeframeOf } from "@/lib/candleChart.mjs";

export function TimeframePicker({ tf, onPick }: { tf: string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const row = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!row.current?.contains(e.target as Node)) setOpen(null); };
    // caught first, so Escape closes this list and leaves a full screen chart open
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); setOpen(null); } };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  const group = TF_GROUPS.find((g) => g.id === open);
  const style = (on: boolean) => ({ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: on ? C.text.bright : C.text.fog });

  return (
    <div ref={row} role="group" aria-label="Candle size" className="nx-simple-tfs">
      {TF_GROUPS.map((g) => {
        const on = g.tfs.includes(tf);
        return (
          <button key={g.id} type="button" className="nx-hit" aria-pressed={on} aria-expanded={open === g.id}
            aria-label={on ? `${g.words} candles, showing ${timeframeOf(tf).label}` : `${g.words} candles`}
            onClick={() => setOpen(open === g.id ? null : g.id)} style={style(on)}>
            {on ? timeframeOf(tf).label : g.id} <span aria-hidden="true" style={{ fontSize: 9 }}>▾</span>
          </button>
        );
      })}
      {group && (
        <div className="nx-tf-menu" role="group" aria-label={`${group.words} sizes`}>
          {group.tfs.map((id) => (
            <button key={id} type="button" aria-pressed={id === tf} onClick={() => { onPick(id); setOpen(null); }} style={style(id === tf)}>{timeframeOf(id).label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
