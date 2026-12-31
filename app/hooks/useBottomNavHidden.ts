// Whether the phone bottom nav should be out of the way, and the html.nx-bottom-nav-hidden class that moves every fixed
// bottom thing (launcher, toasts, sticky buy bar, announcements card) back down through --nx-nav-offset (index.css).
// Rules: app/lib/bottomNavRules.mjs. Page scroll never hides the bar: it is docked.
import { useEffect, useState } from "react";
import { isTypingTarget, TAP_DONE_MS } from "@/lib/typingTarget.mjs";
import { hideBottomNav, keyboardUp, nextBaseline } from "@/lib/bottomNavRules.mjs";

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
  const [keyboard, setKeyboard] = useState(false);
  const [dom, setDom] = useState({ dialog: false, scrollLock: false, overlay: false, fullscreen: false });

  useEffect(() => {
    if (!enabled) { setKeyboard(false); return undefined; }
    const vv = window.visualViewport;
    if (!vv) return undefined;
    let base: { width: number; height: number } | undefined, up = false, back = 0;
    const sync = () => {
      // times the scale: a pinch zoom shrinks the visual viewport too, and is not a keyboard
      const height = vv.height * vv.scale;
      base = nextBaseline(base, { width: window.innerWidth, height });
      const field = document.activeElement as HTMLElement | null;
      const next = keyboardUp({ layoutHeight: window.innerHeight, viewportHeight: height, baselineHeight: base.height, typing: isTypingTarget(field) });
      if (next === up) return;
      up = next;
      window.clearTimeout(back);
      if (next) { setKeyboard(true); return; }
      // the keyboard is gone: let go of the ticket's field, so no caret stays behind
      if (isTypingTarget(field) && field?.closest(".nx-ticket")) field.blur();
      // the bar returns after a tap is over, so it never lands under a finger and takes the click
      back = window.setTimeout(() => setKeyboard(false), TAP_DONE_MS);
    };
    sync();
    vv.addEventListener("resize", sync);
    document.addEventListener("focusin", sync, true);
    return () => { window.clearTimeout(back); vv.removeEventListener("resize", sync); document.removeEventListener("focusin", sync, true); };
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

  const hidden = enabled && hideBottomNav({ keyboard, ...dom });

  useEffect(() => {
    const root = document.documentElement;
    if (hidden) root.classList.add("nx-bottom-nav-hidden"); else root.classList.remove("nx-bottom-nav-hidden");
    return () => root.classList.remove("nx-bottom-nav-hidden");
  }, [hidden]);

  return hidden;
}
