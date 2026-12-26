// The Lab's "Market boards" pill row, as its own component so it can hold a ref and two effects (the Lab page renders it inside an IIFE).
// Phone: the active pill is centred on mount and on a deep link (the container scrolls, never the page), and the right edge fades while
// more pills are off-screen, so the later ones read as horizontally scrollable. Desktop: wraps, no fade.
import { useEffect, useRef, useState } from "react";
import { L as C } from "@/config/theme";

export type BoardPill = { id: string; label: string };

const FADE_RIGHT = "linear-gradient(to right, black calc(100% - 28px), transparent 100%)";

export function BoardPills({ pills, pick, onPick, isMobile }: { pills: BoardPill[]; pick: string; onPick: (id: string) => void; isMobile: boolean }) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const row = rowRef.current;
    if (!row || !isMobile) { setMore(false); return; }
    const el = row.querySelector<HTMLElement>(`[data-board="${pick}"]`);
    if (el) {
      const r = row.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      row.scrollLeft += b.left - r.left - (r.width - b.width) / 2;
    }
    const measure = () => setMore(row.scrollWidth - row.clientWidth - row.scrollLeft > 4);
    measure();
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(measure) : 0;
    row.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
      row.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [pick, isMobile, pills.length]);

  const fade = isMobile && more ? FADE_RIGHT : undefined;
  return (
    <div ref={rowRef} role="group" aria-label="Market boards" data-more={isMobile && more ? "true" : "false"} className="nx-noscrollbar"
      style={{ display: "flex", gap: 6, flexWrap: isMobile ? "nowrap" : "wrap", overflowX: isMobile ? "auto" : "visible", paddingBottom: isMobile ? 4 : 8, marginBottom: isMobile ? 6 : 10, maskImage: fade, WebkitMaskImage: fade }}>
      {pills.map((b) => {
        const on = pick === b.id;
        return (
          <button key={b.id} type="button" data-board={b.id} aria-pressed={on} className={on ? "nx-pill-silver" : undefined} onClick={() => onPick(b.id)}
            style={{ flexShrink: 0, whiteSpace: "nowrap", minHeight: isMobile ? 30 : 36, fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 12 : 13, fontWeight: on ? 600 : 500, cursor: "pointer", padding: isMobile ? "3px 10px" : "6px 12px", borderRadius: 999, color: on ? C.text.bright : C.text.fog, ...(on ? {} : { background: "transparent", border: `1px solid ${C.borderStrong}` }) }}>{b.label}</button>
        );
      })}
      {isMobile && <span aria-hidden="true" className="nx-fade-end" />}
    </div>
  );
}
