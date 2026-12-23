// True while a text field has focus (rule: app/lib/typingTarget.mjs). Used to step the ◆ copilot orb
// aside on phones, where the keyboard would otherwise park it on the field being typed in.
import { useEffect, useState } from "react";
import { isTypingTarget, TAP_DONE_MS } from "@/lib/typingTarget.mjs";

export function useTypingFocus(enabled: boolean): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!enabled) { setTyping(false); return; }
    const now = () => isTypingTarget(document.activeElement);
    // The blur comes BEFORE the tap that caused it has finished: whatever steps back in (the bottom bar, the orb) must not
    // land under that finger and take the click (2026-12-23). Typing starts at once; it ends only after the tap is over,
    // whether the next focus is nothing or the very button being tapped.
    let back = 0;
    const later = () => { window.clearTimeout(back); back = window.setTimeout(() => setTyping(now()), TAP_DONE_MS); };
    const onIn = () => { if (now()) { window.clearTimeout(back); setTyping(true); } else later(); };
    document.addEventListener("focusin", onIn, true);
    document.addEventListener("focusout", later, true);
    setTyping(now());
    return () => { window.clearTimeout(back); document.removeEventListener("focusin", onIn, true); document.removeEventListener("focusout", later, true); };
  }, [enabled]);
  return typing;
}
