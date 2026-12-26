// Tracks whether a horizontally scrollable chip rail has more chips off-screen to the right.
// Writes data-more="true" | "false" directly on the rail element so CSS shows the right-edge fade
// only while more items remain and clears it cleanly once scrolled to the end — zero extra re-renders.
import { useCallback, useRef } from "react";

export function useRailFade<T extends HTMLElement>() {
  const cleanRef = useRef<(() => void) | null>(null);

  return useCallback((el: T | null) => {
    if (cleanRef.current) {
      cleanRef.current();
      cleanRef.current = null;
    }
    if (!el) return;
    const sync = () => {
      const more = el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
      el.setAttribute("data-more", more ? "true" : "false");
    };
    sync();
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(sync) : 0;
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    const mo = typeof MutationObserver === "function" ? new MutationObserver(sync) : null;
    mo?.observe(el, { childList: true, subtree: true, characterData: true });
    cleanRef.current = () => {
      if (raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
      el.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, []);
}
