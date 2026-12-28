// Phone Spot: while a field in the first-screen swap card is being typed in, hold the card at its resting height.
// Some in-app browsers shrink the layout viewport for the keyboard, which shrinks svh and squeezes the card.
// At rest nothing is set, so index.css alone decides the height.
import { useEffect } from "react";
import { isTypingTarget, TAP_DONE_MS } from "@/lib/typingTarget.mjs";
import { KEYBOARD_PX } from "@/lib/bottomNavRules.mjs";

export function useSpotHeightLock(): void {
  useEffect(() => {
    let card: HTMLElement | null = null;
    let base = 0;
    let width = 0;
    let shrunk = false;
    let timer = 0;
    const vv = window.visualViewport;
    const height = () => vv?.height ?? window.innerHeight;
    const inCard = (el: Element | null) => (el && isTypingTarget(el) ? el.closest<HTMLElement>(".nx-spot-first") : null);
    const release = () => { if (card) card.style.minHeight = ""; card = null; shrunk = false; };
    const onIn = (e: FocusEvent) => {
      const next = window.matchMedia("(max-width: 767px)").matches ? inCard(e.target as Element) : null;
      if (!next) return;
      window.clearTimeout(timer);
      if (card === next) return;
      release();
      card = next;
      base = height();
      width = window.innerWidth;
      card.style.minHeight = `${card.getBoundingClientRect().height}px`; // focus fires before the keyboard opens
    };
    // Released after the tap that took focus is over, so the button under the finger does not move.
    const onOut = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (!inCard(document.activeElement)) release(); }, TAP_DONE_MS); };
    // Keyboard dismissed with the cursor left in the field (Android back): blur, so the bottom bar comes back.
    const onResize = () => {
      if (!card) return;
      if (window.innerWidth !== width) { release(); return; }
      const lost = base - height();
      if (lost > KEYBOARD_PX) shrunk = true;
      else if (shrunk && lost < KEYBOARD_PX / 2) { shrunk = false; (document.activeElement as HTMLElement | null)?.blur(); }
    };
    document.addEventListener("focusin", onIn, true);
    document.addEventListener("focusout", onOut, true);
    (vv ?? window).addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      release();
      document.removeEventListener("focusin", onIn, true);
      document.removeEventListener("focusout", onOut, true);
      (vv ?? window).removeEventListener("resize", onResize);
    };
  }, []);
}
