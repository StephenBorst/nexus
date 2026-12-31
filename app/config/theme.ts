// ── Nexus design tokens — the ONE source of truth, app-wide ───────────────────
// Promoted out of app/pages/lab/tokens.ts so every surface (Lab, Feed, Messages,
// mini app, components) draws from the same system instead of 400+ hardcoded hexes.
// Borrows Linear's DISCIPLINE (rationed accent, 4px spacing scale, defined type
// scale, hierarchy by weight/tone not color). Identity (2026-07): MONOCHROME editorial
// neutral black + bone/white accent; green / red are data only (P&L, price, a trade's side). Full reference:
// docs/brand.md.
//
// THE RULES (why it should feel calm + intuitive, not busy):
//  1. ONE accent. `C.accent` (bone) is reserved for the primary CTA + interaction;
//     green / red are money, price and a trade's side. Structure/labels/secondary UI use the muted `text.*` tones.
//     If everything is green, nothing reads as important.
//  2. Hierarchy by TONE + WEIGHT, not more color.
//  3. Spacing from `S` (4px base). Type from `TYPE`. Radius from `RADIUS`. No magic numbers.
//  4. Elevation = hairline border (`C.border`) + surface tier, not heavy shadow.
//  5. Interaction (hover/focus/transition) lives in the CSS layer (nx-* classes in
//     app/styles/index.css, driven by these same tokens) — inline styles can't do it.
import type { CSSProperties } from "react";

// ── Spacing — 4px base, compact density ──────────────────────────────────────
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, huge: 48 } as const;

/** Room between a horizontally scrolling chip row and its scrollbar on a phone (borst 2026-11-21: the bar sat on the chips). */
export const CHIP_SCROLL_GAP = 10;

export const RADIUS = { sm: 3, md: 6, lg: 8 } as const;

export const MONO = "var(--nx-font-mono)";
// Reading/UI font (Phase C de-codify). Use for prose, headings, buttons, labels;
// keep MONO for numbers, prices, tickers, addresses, dense data tables.
export const UI = "var(--nx-font-ui)";

// ── Responsive — single breakpoint (matches useIsMobile) ─────────────────────
export const BP = { mobile: 768 } as const;

// ── Motion — subtle, terminal-appropriate (no bounce) ────────────────────────
export const MOTION = {
  fast: "110ms",
  base: "170ms",
  slow: "260ms",
  ease: "cubic-bezier(0.4, 0, 0.2, 1)",
} as const;

// ── Color — surfaces stratified by luminance, ONE rationed accent ────────────
// Editorial-black direction (2026-07): MONOCHROME — neutral near-black canvas +
// bone/white as the only "accent" (CTA + interaction), no chromatic brand color.
// Green / red are data: P&L, a price move, and the SIDE of a trade (borst 2026-12-28,
// `sideColor` below): long / buy = green, short / sell = red. Nothing else wears them.
export const C = {
  canvas: "#050608",
  surface: "#141416",
  surfaceAlt: "#0f0f11",
  inset: "#08080a",
  border: "#232327",
  borderStrong: "#33333a",
  borderAccent: "#5a5a6355",
  text: {
    bright: "#f4f4f5", // primary values / headings (bone)
    fog: "#a1a1aa",    // secondary text
    muted: "#71717a",  // labels
    faint: "#52525b",  // hints / captions
    disabled: "#3f3f46", // inert / disabled controls, separators — deliberately below faint
  },
  accent: "#ededf0", // bone/white — CTA + interaction, NOT P&L
  pos: "#3ecf8e",    // profit / up / live / long
  neg: "#f7525f",    // loss / down / short
  warn: "#fbbf24",    // live-money faults only: liquidation risk, a daily-loss cap nearly spent
  // Brand ACCENT MARK (the landing's --brand): a top rule, a section marker, an active tab,
  // a graded-PREDICTIVE chip. Bone, the same value as `accent` (borst, 2026-09-29: amber reads as
  // caution and blue is everyone's, so the mark is white). Never body text.
  brand: "#ededf0",
  info: "#d4d4d8",   // neutral status (active/closed) — stays monochrome
} as const;

/**
 * The colour of a side (borst 2026-12-28, docs/brand.md rule 5): long / buy / bull = green, short / sell / bear = red, everywhere.
 * It follows the side literally NAMED ("Crowd over-long" is green beside a red "FADE SHORT"). `rest` = no side: SPLIT, NONE, unread.
 * No grey sides: both sides of a picker, both counts, and who pays the funding ("longs pay") too. Never YES / NO, and never on a
 * bone-filled button (it fails contrast: use a dark one). A finished sentence goes through <SideWords>.
 */
export const sideColor = (side: string | null | undefined, rest: string = C.text.fog): string => {
  const s = side ?? "";
  return /^(long|buy|bull|up)$/i.test(s) ? C.pos : /^(short|sell|bear|down)$/i.test(s) ? C.neg : rest;
};

// ── The Lab + Feed surface ladder (borst 2026-12-25): three steps and nothing between them ───────────────────────────
//   canvas   the page itself, and every table and card on it: a hairline marks the edge, never a grey box
//   recessed what sits inside one: metric strips, wells, inputs
//   raised   anything that floats over the page: sheets, pop-ups, menus
// Lab and Feed files import `L as C`, so their surfaces can only come from here. Their shared classes (nx-obsidian, pills)
// read the same values as CSS variables, set for both routes in app/styles/index.css: keep the two in step (surfaceLadder.test.mjs).
export const SURFACE = { canvas: "#050608", recessed: "#121417", raised: "#181b20", hairline: "rgba(255,255,255,0.06)" } as const;
/** `C` on the ladder: `surface` / `surfaceAlt` are cards (the page's own black), `inset` is what sits inside one. */
export const L = { ...C, canvas: SURFACE.canvas, surface: SURFACE.canvas, surfaceAlt: SURFACE.canvas, inset: SURFACE.recessed } as const;

// ── Signal colours — each means ONE thing, never decoration ─────────────────
// The monochrome rule is "one accent + data colours". These are the few extra colours
// the product earned because each carries a meaning a user learns once and reads
// everywhere. Adding a colour here means naming its ONE job; if it has no job, it
// doesn't get a colour. (tools/check-palette.mjs allows everything in this file.)
export const SIGNAL = {
  // Soft amber — caution / experimental / "watch this" (named `caution` before 2026-09-29).
  // Softer than C.warn, which stays reserved for real danger (liquidation risk, hard errors).
  watch: "#e0a458",
  watchBg: "#1c1710",
  // 🔥 orange — heat / attention (engagement counts). Never a price direction.
  heat: "#f7931a",
  // Soft positive — moderate conviction / supportive text; lighter than C.pos so it
  // doesn't read as realized profit.
  posSoft: "#8fdcb8",
  // Quiet green FILL behind a confirmed / filled / ready-to-post state (a buy side, a filled
  // slice, a call that clears validation). Never a text colour — the text stays C.pos.
  posBg: "#0f2318",
  // Demoted P&L — context numbers deliberately quieter than the graded headline
  // (e.g. lifetime totals under a watched grade). Never the headline number itself.
  posMuted: "#7fb89a",
  negMuted: "#b5727a",
  // Purple — SIMULATED, not real money (Sim Composer). Its own family so a simulation
  // can never be mistaken for a live position.
  sim: {
    accent: "#8b7fd4",
    text: "#ded8f0",   // headings / emphasis
    body: "#b8b2cc",   // prose
    muted: "#8b8299",  // secondary / idle controls
    border: "#3a3358",
    bg: "#15131c",
  },
} as const;

// Hairlines that say agree / oppose / caution without shouting (read chips, cards).
export const LINE = {
  pos: "#2a3a30",
  neg: "#3a2530",
  warn: "#3a3320",   // danger family (C.warn)
  watch: "#3a3320",  // soft-amber family (SIGNAL.watch)
} as const;

// Status tints (thesis/agent states) — surface + border + text, from the palette.
export const STATUS_TINT = {
  active:  { color: C.info, bg: "#1a1a1e", border: "#33333a" },
  pos:     { color: C.pos, bg: "#1a1a1e", border: "#33333a" },
  neg:     { color: C.neg, bg: "#241012", border: "#4a1e22" },
  warn:    { color: C.warn, bg: "#2a1a00", border: "#4a3a00" },
} as const;

// Drift map — legacy near-duplicate tones → canonical. Referenced when
// migrating raw hex so the collapse is deliberate, not guesswork.
export const DRIFT_TO_CANONICAL: Record<string, string> = {
  "#71717a": C.text.muted,
  "#a1a1aa": C.text.fog,
};

// ── Type scale — monospace, tuned for dense terminal UI ──────────────────────
export const TYPE = {
  micro:   { fontFamily: MONO, fontSize: 9,  lineHeight: 1.4, letterSpacing: "0.12em", textTransform: "uppercase" as const },
  caption: { fontFamily: MONO, fontSize: 10, lineHeight: 1.5, letterSpacing: "0.10em" },
  body:    { fontFamily: UI,   fontSize: 12, lineHeight: 1.55 },
  bodyLg:  { fontFamily: UI,   fontSize: 14, lineHeight: 1.55 },
  value:   { fontFamily: MONO, fontSize: 16, lineHeight: 1.2, fontWeight: 600 },
  valueLg: { fontFamily: MONO, fontSize: 20, lineHeight: 1.2, fontWeight: 600, letterSpacing: "-0.01em" },
  heading: { fontFamily: UI,   fontSize: 28, lineHeight: 1.2, fontWeight: 700, letterSpacing: "-0.02em" },
  display:      { fontFamily: UI,    fontSize: 40, lineHeight: 1.1, fontWeight: 700, letterSpacing: "-0.03em" },
  hero:         { fontFamily: UI, fontSize: "clamp(26px, 3.2vw, 36px)", lineHeight: 1.15, fontWeight: 600, letterSpacing: "-0.02em" },
} as const;

// ── Text-role helpers — compose from TYPE + a tone. Use these over ad-hoc sizes.
export const label: CSSProperties = { ...TYPE.micro, letterSpacing: "0.12em", textTransform: "uppercase", color: C.text.muted };
export const value: CSSProperties = { ...TYPE.value, color: C.text.bright };
export const body: CSSProperties = { ...TYPE.body, color: C.text.fog };
export const hint: CSSProperties = { ...TYPE.micro, textTransform: "none", color: C.text.faint };

// One section label for the profile, call and record cards: fog, not muted (#71717a is 4.2:1 on the canvas, under AA for small text).
export const sectionLabel: CSSProperties = { fontFamily: MONO, fontSize: 10, lineHeight: 1.4, letterSpacing: "0.12em", textTransform: "uppercase", color: C.text.fog };

// The Lab is monochrome (borst 2026-12-31): caution there is bright mercury ink, not amber. C.warn (live-money faults) stays.
// The simulator wears silver there too: its SIMULATED wording, not a hue, tells it from a live position.
export const LAB_SIGNAL = {
  ...SIGNAL, watch: "#ededf0", watchBg: "#141416", heat: "#ededf0",
  sim: { accent: "#B8BEC6", text: "#f4f4f5", body: "#a1a1aa", muted: "#a1a1aa", border: "#33333a", bg: "#121417" },
} as const;
export const LAB_LINE = { ...LINE, watch: "#33333a" } as const;
