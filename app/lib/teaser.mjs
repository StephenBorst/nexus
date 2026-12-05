// ── When the "✦ Meet Nexus" teaser may show (borst 2026-12-05) ──────────────────────────────────────────────────────
// It sat over the bottom-right column on /proof, Intel, Smart Money and the Feed on a phone. The old gate was the viewport
// width alone, which a phone in "Desktop site" mode (or a wide phone held sideways) slips past. Now: never on a phone by
// the viewport OR the physical screen (the copilot panel's own rule, < 768 on the short side), never once the panel was
// opened or the orb dragged, and once per device: one page load, at most TEASER_MS, then never again. Pure; tested.

export const TEASER_KEY = "nexus_ai_teased";
export const TEASER_MS = 12_000;
export const PHONE_SCREEN_PX = 768;

/** A phone by its PHYSICAL screen (the short side < 768), which "Desktop site" mode doesn't change. */
export function isPhoneScreen(w, h) {
  const a = Number(w), b = Number(h);
  return Number.isFinite(a) && Number.isFinite(b) && Math.min(a, b) < PHONE_SCREEN_PX;
}
/**
 * @param {{ seen?: boolean, teased?: boolean, teaseOver?: boolean, dragged?: boolean, isMobile?: boolean,
 *           screenW?: number, screenH?: number }} s
 */
export function teaserAllowed(s = {}) {
  if (s.seen || s.teased || s.teaseOver || s.dragged || s.isMobile) return false;
  return !isPhoneScreen(s.screenW, s.screenH);
}
