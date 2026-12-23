// ── Space the Lab holds for a board while it is still READING (borst 2026-12-17, the /lab layout-shift pass) ─────────
// On a phone with an empty store (a new device, cleared storage, the first visit after onboarding) /lab scored CLS 0.61
// (Pixel 5, Slow 4G, recorded og data): the status bar rendered nothing until a read landed and then appeared 114 px tall,
// and the Hero Table's one-line "Reading every market…" became a 1,361 px table that pushed the Wire out of view. Each
// board now holds its loaded height from first paint. The status bar keeps it in every state (its lines centred, so an
// unread bar is a padded bar, not a box: collapsing on a failure jumped the page by 46 px, CLS 0.73 with og down); the
// Hero Table only while reading (a 520 px box around one failure line would be an empty card). The numbers are the loaded heights measured on 2026-12-17 (tools: the CLS
// probe in the PR); the boards look the same once loaded. Tested (labReserve.test.mjs).

/** The status bar's inner strip (padding included, border-box), held in every state, lines centred:
 *  phone = the story's title (20) + what the totals are (16), its numbers beside "Full record" (52), the regime's two lines
 *  (36), two 6 px gaps, 8 + 8; desktop = one row (title, second line, totals: 54 + 8 + 8). */
export const STATUS_BAR_MIN_H = Object.freeze({ mobile: 152, desktop: 71 });
/** Its one-line form over Flow and the tools: the regime alone (two lines on a phone). */
export const SLIM_BAR_MIN_H = Object.freeze({ mobile: 46, desktop: 30 });
export const slimBarMinHeight = (isMobile) => (isMobile ? SLIM_BAR_MIN_H.mobile : SLIM_BAR_MIN_H.desktop);

/** From this width the Lab puts the Wire beside the Hero Table; under it, below the table. */
export const LAB_WIDE_PX = 1280;
/** The Hero Table's reading placeholder on a phone: about the shortest table Active serves (pills + three coin groups +
 *  its note), so the Wire under it stays below the fold until the table lands. Tablets and small laptops stack the two as
 *  well and hold one screen (measured 2026-12-22: 0.42 at 1024×768 with nothing held). Side by side: nothing to hold. */
export const HERO_READING_MIN_H_MOBILE = 520;
export const heroReadingMinHeight = (isMobile, stacked) => (isMobile ? HERO_READING_MIN_H_MOBILE : stacked ? "100vh" : undefined);

// ── Trade and /proof hold their space the same way (2026-12-22, phone CLS 0.94 and 0.17 before) ─────────────────────
/** Orderly's phone chart (@orderly.network/trading 3.5.0, tradingview.script): its height, the range its drag handle
 *  allows, and the key it keeps a dragged height under. */
export const PHONE_CHART = Object.freeze({ key: "TRADINGVIEW_MOBILE_HEIGHT", min: 234, max: 354 });

/** The height the phone chart will draw at: what this device dragged it to, else the SDK's default (its max). */
export function phoneChartHeight(stored) {
  let v = null;
  try { v = stored == null ? null : JSON.parse(stored); } catch { v = null; }
  return typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), PHONE_CHART.min), PHONE_CHART.max) : PHONE_CHART.max;
}

/** The LAB strip on a phone (Trade, Spot): every row is exactly this tall, data or no data. Trade has two: LAB, then PAPER
 *  (plus the call button). #911's wrapping rows grew 26 to 52 px with the day's counts and pushed the chart down. */
export const LAB_STRIP_ROW_H = 26;

/** /proof on a phone: the headline (two lines) and the line under it. A one-line week keeps the room, so the numbers stay put. */
export const PROOF_HEAD_MIN_H_MOBILE = 70;
/** /proof's story block (headline, second line, numbers, regime, note), held in every state. */
export const PROOF_STORY_MIN_H = Object.freeze({ mobile: 236, desktop: 196 });
/** The family radar: exact row height (not a floor), the row count its skeleton draws, and the agreement strip. */
export const RADAR_ROW_H = Object.freeze({ mobile: 68, desktop: 52 });
export const RADAR_ROWS = 6; // = FAMILIES.length (engineFamilies.mjs), pinned by test: that file stays out of the app bundle
export const AGREE_H = 76;

/** The status bar's height floor: reading, read or unread alike, so no state change moves the page under it. */
export function statusBarMinHeight(isMobile) {
  return isMobile ? STATUS_BAR_MIN_H.mobile : STATUS_BAR_MIN_H.desktop;
}

/** The open board (OpenBoard.tsx): every row has an exact height, so the board holds its loaded size while it reads. */
export const BOARD_ROW_H = Object.freeze({ mobile: 104, desktop: 50 });
export const BOARD_HEAD_H = Object.freeze({ mobile: 96, desktop: 40 });
/** The two rows to compare against, with their title line. */
export const YARD_TITLE_H = 40;
/** The Lab's one-row family strip and the agreement cards under it. */
export const FAMILY_STRIP_H = 58;
/** What the board draws before "Show all": its bar, `first` rows, the button, then the two comparison rows. */
export function openBoardMinHeight(isMobile, first) {
  const r = isMobile ? BOARD_ROW_H.mobile : BOARD_ROW_H.desktop;
  return (isMobile ? BOARD_HEAD_H.mobile : BOARD_HEAD_H.desktop) + r * first + 44 + YARD_TITLE_H + r * 2;
}
