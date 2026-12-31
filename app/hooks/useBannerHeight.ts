// Orderly's announcements card (System Maintenance, etc.) is a fixed bottom
// popover rendered by the SDK's Scaffold, outside our components. On phones it
// goes full-width and covers the bottom of the viewport, so page content and
// the Copilot launcher need to know how much room it takes. One shared observer
// publishes that clearance as --nx-banner-height on :root (0 when the card is
// hidden) and as React state for components that position in JS.
//
// The card itself carries no stable id, so the hook finds it through its
// controls (.oui-notification-* buttons, verified live) and walks up to the
// fixed container; it only counts when data-state="open" and visible. The
// container toggles data-state rather than unmounting, so a close resets the
// value to 0 through the same measure path (never a stale height).
import { useEffect, useState } from "react";
import { NAV_DOCK_QUERY } from "@/lib/bottomNavRules.mjs";

let height = 0;
const listeners = new Set<(h: number) => void>();
// How far up from the viewport bottom the card's TOP edge reaches (+ an 8px gap). The height alone falls short on desktop,
// where the card floats above the footer: the floating launcher clears this.
let reach = 0;
const reachListeners = new Set<(h: number) => void>();
let started = false;

// 8px bottom gap + 8px buffer.
const BANNER_CLEARANCE = 16;

function findBanner(): HTMLElement | null {
  const btn = document.querySelector(
    ".oui-notification-previous-btn, .oui-notification-next-btn, .oui-notification-close-all-btn, .oui-notification-expand-btn",
  );
  if (!btn) return null;
  return (btn as HTMLElement).closest("div.oui-fixed") as HTMLElement | null;
}

// Pages that dock the card as a slim row under the header (useDockedNotice.ts).
const docked = () => document.documentElement.classList.contains("nx-notice-docked");
// Orderly always mounts the card open. On those pages it starts folded: its own arrow, pressed once per card.
const folded = new WeakSet<Element>();
function foldOnce(el: HTMLElement) {
  const btn = el.querySelector<HTMLElement>(".oui-notification-expand-btn");
  if (!btn || folded.has(btn)) return;
  folded.add(btn);
  if (el.querySelector<HTMLElement>(".oui-notification-content")?.style.gridTemplateRows === "1fr") btn.click();
}

function measure(el: HTMLElement | null): number {
  if (!el) return 0;
  if (el.dataset.state !== "open") return 0;
  if (getComputedStyle(el).visibility === "hidden") return 0;
  if (docked()) return 0; // in the page's own flow: it covers nothing
  // The card floats 8px above the viewport bottom (SDK: bottom:
  // calc(env(safe-area-inset-bottom) + 8px)), so the clearance is the card's
  // height plus that gap plus an 8px buffer — otherwise content and the
  // launcher kiss the card's top border.
  return Math.ceil(el.getBoundingClientRect().height) + BANNER_CLEARANCE;
}

function measureReach(el: HTMLElement | null): number {
  if (!el || !measure(el)) return 0;
  // offsetHeight + the computed bottom, not the bounding box: the card's open animation moves the box.
  return Math.ceil((parseFloat(getComputedStyle(el).bottom) || 0) + el.offsetHeight) + 8;
}

// Phones and tablets: the card floats at the inset + 8px, which is under the bottom nav. Lift it by the live offset (index.css contract).
const LIFT = "calc(var(--nx-nav-offset, 0px) + 8px)";
const squash = (v: string) => v.replace(/\s+/g, "");
function lift(el: HTMLElement) {
  try {
    if (docked() || !window.matchMedia(NAV_DOCK_QUERY).matches) {
      if (el.dataset.nxLift) { el.style.removeProperty("bottom"); delete el.dataset.nxLift; }
      return;
    }
    if (squash(el.style.getPropertyValue("bottom")) !== squash(LIFT) || el.style.getPropertyPriority("bottom") !== "important") {
      el.style.setProperty("bottom", LIFT, "important");
      el.dataset.nxLift = "1";
    }
  } catch { /* non-browser */ }
}

function start() {
  if (started) return;
  started = true;
  let current: HTMLElement | null = null;
  let ro: ResizeObserver | null = null;
  const publishReach = (r: number) => {
    if (r === reach) return;
    reach = r;
    reachListeners.forEach((fn) => fn(r));
  };
  const publish = (h: number) => {
    publishReach(measureReach(current));
    if (h === height) return;
    height = h;
    document.documentElement.style.setProperty("--nx-banner-height", `${h}px`);
    listeners.forEach((fn) => fn(h));
  };
  const apply = () => {
    const el = findBanner();
    if (el !== current) {
      ro?.disconnect();
      current = el;
      if (el) {
        ro = new ResizeObserver(() => {
          publish(measure(el));
          if (docked()) window.dispatchEvent(new Event("resize")); // /messages sizes itself to the room under the header
        });
        ro.observe(el);
      }
    }
    if (current) lift(current);
    if (current && docked()) foldOnce(current);
    publish(measure(current));
  };
  apply();
  const mo = new MutationObserver(apply);
  mo.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-state", "class", "style"],
  });
  // The Lab and /proof hide the card with a route class on <html> (index.css); the body observer cannot see that, so re-measure on it too.
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
}

export function useBannerHeight(): number {
  const [h, setH] = useState(height);
  useEffect(() => {
    start();
    listeners.add(setH);
    setH(height);
    return () => {
      listeners.delete(setH);
    };
  }, []);
  return h;
}

export function useBannerReach(): number {
  const [r, setR] = useState(reach);
  useEffect(() => {
    start();
    reachListeners.add(setR);
    setR(reach);
    return () => {
      reachListeners.delete(setR);
    };
  }, []);
  return r;
}
