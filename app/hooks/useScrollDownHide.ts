// True while the page (or any scroll container in it) is being scrolled down. Rule: app/lib/scrollHide.mjs. Used to step the
// phone's ◆ launcher off the content it would cover. Scroll events don't bubble, so one capture listener on the document sees
// every container; each container's last scrollTop is tracked separately so nested scrollers can't fight each other.
import { useEffect, useState } from "react";
import { nextScrollHidden } from "@/lib/scrollHide.mjs";

export function useScrollDownHide(enabled: boolean): boolean {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!enabled) { setHidden(false); return; }
    const last = new WeakMap<object, number>();
    let cur = false;
    const onScroll = (e: Event) => {
      const t = e.target as Element | Document | null;
      const el = t === document ? document.scrollingElement : (t as Element | null);
      if (!el || typeof el.scrollTop !== "number") return;
      const y = el.scrollTop;
      const prev = last.get(el) ?? y;
      last.set(el, y);
      const next = nextScrollHidden({ hidden: cur, prevY: prev, y });
      if (next !== cur) { cur = next; setHidden(next); }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => { document.removeEventListener("scroll", onScroll, true); setHidden(false); };
  }, [enabled]);
  return hidden;
}
