// Whether the phone bottom nav should be out of the way, and the html.nx-bottom-nav-hidden class that moves every fixed
// bottom thing (launcher, toasts, sticky buy bar, announcements card) back down through --nx-nav-offset (index.css).
// Rules: app/lib/bottomNavRules.mjs. Page scroll never hides the bar: it is docked.
import { useEffect, useState } from "react";
import { useTypingFocus } from "@/hooks/useTypingFocus";
import { hideBottomNav, keyboardOpen } from "@/lib/bottomNavRules.mjs";

const DIALOG = '[role="dialog"][data-state="open"]';

// Orderly's announcements card lives in a fixed container that may carry role=dialog; it must not hide the bar.
function openDialog(): boolean {
  return Array.from(document.querySelectorAll(DIALOG)).some((d) => !d.querySelector('[class*="oui-notification-"]'));
}

function readDom() {
  return {
    dialog: openDialog(),
    scrollLock: document.body.hasAttribute("data-scroll-locked"),
    overlay: document.documentElement.classList.contains("nx-overlay-open"),
    fullscreen: !!document.fullscreenElement,
  };
}

export function useBottomNavHidden(enabled: boolean): boolean {
  const typing = useTypingFocus(enabled);
  const [keyboard, setKeyboard] = useState(false);
  const [dom, setDom] = useState({ dialog: false, scrollLock: false, overlay: false, fullscreen: false });

  useEffect(() => {
    if (!enabled) { setKeyboard(false); return undefined; }
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const sync = () => setKeyboard(keyboardOpen({ layoutHeight: window.innerHeight, viewportHeight: vv.height }));
    sync();
    vv.addEventListener("resize", sync);
    return () => vv.removeEventListener("resize", sync);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) { setDom({ dialog: false, scrollLock: false, overlay: false, fullscreen: false }); return undefined; }
    let raf = 0;
    const sync = () => {
      raf = 0;
      const next = readDom();
      setDom((cur) => (cur.dialog === next.dialog && cur.scrollLock === next.scrollLock && cur.overlay === next.overlay && cur.fullscreen === next.fullscreen ? cur : next));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(sync); };
    sync();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "data-scroll-locked"] });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("fullscreenchange", schedule);
    return () => { mo.disconnect(); document.removeEventListener("fullscreenchange", schedule); if (raf) cancelAnimationFrame(raf); };
  }, [enabled]);

  const hidden = enabled && hideBottomNav({ keyboard: typing || keyboard, ...dom });

  useEffect(() => {
    const root = document.documentElement;
    if (hidden) root.classList.add("nx-bottom-nav-hidden"); else root.classList.remove("nx-bottom-nav-hidden");
    return () => root.classList.remove("nx-bottom-nav-hidden");
  }, [hidden]);

  return hidden;
}
