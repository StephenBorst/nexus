// ── The trade chart's colours (borst 2026-12-11, "true neutral black-and-white on the trade view") ─────────────────
// The TradingView chart took Orderly's defaults: a slate / purple pane (#131519, #16141c), purple grid lines (#26232F),
// a purple separator (#2B2833), teal / maroon volume bars and TradingView's own blue-slate toolbar greys. Next to the
// pure black Android status and nav bars the whole page read green-slate.
//
// The rule: every STRUCTURAL colour (backgrounds, grid, separators, scale text, toolbars, popups) is a true neutral
// grey (R = G = B). Green / red ONLY for price action: candles, volume, the in-chart buy / sell, P&L lines.
// Checked by tools/check-palette.mjs (neutralDrift) and app/lib/chartTheme.test.mjs. One copy: app/utils/config.tsx
// passes these to the SDK's tradingViewConfig; public/tradingview/chart.css carries the CSS twin (TV_CSS_VARS).

/** Brand price-action colours (theme.ts C.pos / C.neg). The only chroma on the chart. */
export const CHART_UP = "#3ecf8e";
export const CHART_DOWN = "#f7525f";
/** The trade page's canvas: true neutral, one step off the status bar's pure black. */
export const CHART_BG = "#050608";

/** On the phone layout a thumb dragged up or down the chart scrolls the page instead of moving the candles, which trapped it
 *  there. A touch-only switch: sideways pan, pinch zoom, the price scale's own drag and every mouse wheel stay TradingView's. */
export const PHONE_CHART_OFF = Object.freeze(["vert_touch_drag_scroll"]);

/** Orderly's chart colorConfig (ui-tradingview getColorConfig). Merged LAST in config.tsx, so it always wins. */
export const CHART_COLOR_CONFIG = Object.freeze({
  chartBG: CHART_BG,
  upColor: CHART_UP, downColor: CHART_DOWN,
  pnlUpColor: CHART_UP, pnlDownColor: CHART_DOWN,
  pnlZeroColor: "#3a3a3a",          // was a blue-slate grey
  textColor: "#ffffff",
  qtyTextColor: "#f5f5f5",          // was a blue-tinted white
  volumeUpColor: "rgba(62, 207, 142, 0.35)",   // C.pos, dimmed: volume is price action
  volumeDownColor: "rgba(247, 82, 95, 0.35)",  // C.neg, dimmed
  closeIconColor: "rgba(255, 255, 255, 0.8)",
});

/** TradingView widget overrides. The SDK spreads ours over its dark defaults (purple grid / separator). */
export const CHART_OVERRIDES = Object.freeze({
  "paneProperties.background": CHART_BG,
  "paneProperties.backgroundType": "solid",
  "paneProperties.vertGridProperties.color": "rgba(255, 255, 255, 0.04)",
  "paneProperties.horzGridProperties.color": "rgba(255, 255, 255, 0.04)",
  "paneProperties.separatorColor": "#262626",
  "paneProperties.crossHairProperties.color": "#737373",
  "scalesProperties.textColor": "#8a8a8a",
  "scalesProperties.lineColor": "#262626",
  "scalesProperties.backgroundColor": CHART_BG,
});

/** Volume bars in the brand price-action colours, dimmed. */
export const CHART_STUDIES_OVERRIDES = Object.freeze({
  "volume.volume.color.0": CHART_COLOR_CONFIG.volumeDownColor,
  "volume.volume.color.1": CHART_COLOR_CONFIG.volumeUpColor,
});

/**
 * The chart iframe's CSS variables (public/tradingview/chart.css, `.theme-dark:root`): every one the bundled library
 * reads, set to a neutral grey, so no TradingView default (#131722, #787b86, #d1d4dc …) shows through. A test pins
 * chart.css to exactly these values.
 */
export const TV_CSS_VARS = Object.freeze({
  "--tv-color-platform-background": CHART_BG,
  "--tv-color-pane-background": CHART_BG,
  "--tv-color-toolbar-button-background": CHART_BG,
  "--tv-color-toolbar-button-background-hover": "#1f1f1f",
  "--tv-color-toolbar-button-background-expanded": "#262626",
  "--tv-color-toolbar-button-background-clicked": "#262626",
  "--tv-color-toolbar-button-background-active": "#262626",
  "--tv-color-toolbar-button-background-active-hover": "#2e2e2e",
  "--tv-color-toolbar-button-text": "#a3a3a3",
  "--tv-color-toolbar-button-text-hover": "#ededed",
  "--tv-color-toolbar-button-text-active": "#ededed",
  "--tv-color-toolbar-button-text-active-hover": "#ffffff",
  "--tv-color-toolbar-button-text-clicked": "#ededed",
  "--tv-color-toolbar-toggle-button-background-active": "#262626",
  "--tv-color-toolbar-toggle-button-background-active-hover": "#2e2e2e",
  "--tv-color-toolbar-divider-background": "#262626",
  "--tv-color-toolbar-save-layout-loader": "#8a8a8a",
  "--tv-color-item-active-text": "#ededed",
  "--tv-color-popup-background": "#141414",
  "--tv-color-popup-element-text": "#d4d4d4",
  "--tv-color-popup-element-text-hover": "#ffffff",
  "--tv-color-popup-element-text-active": "#ffffff",
  "--tv-color-popup-element-secondary-text": "#8a8a8a",
  "--tv-color-popup-element-hint-text": "#737373",
  "--tv-color-popup-element-background-hover": "#1f1f1f",
  "--tv-color-popup-element-background-active": "#262626",
  "--tv-color-popup-element-divider-background": "#262626",
  "--tv-color-popup-element-toolbox-text": "#a3a3a3",
  "--tv-color-popup-element-toolbox-text-hover": "#ededed",
  "--tv-color-popup-element-toolbox-text-active-hover": "#ffffff",
  "--tv-color-popup-element-toolbox-background-hover": "#1f1f1f",
  "--tv-color-popup-element-toolbox-background-active-hover": "#262626",
});

/** The chart's in-iframe buy / sell buttons (chart.css --up / --down): price action, brand green / red. */
export const TV_TRADE_VARS = Object.freeze({ "--up": CHART_UP, "--down": CHART_DOWN, "--white-1": "rgba(255, 255, 255, 0.98)" });

const rgbOf = (c) => {
  const s = String(c).trim();
  let m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (m) return [+m[1], +m[2], +m[3]];
  m = /^(\d+)\s+(\d+)\s+(\d+)$/.exec(s);
  return m ? [+m[1], +m[2], +m[3]] : null;
};
/** True neutral: R = G = B. An unparseable colour is not neutral. */
export function isNeutral(c) {
  if (String(c).trim().toLowerCase() === CHART_BG) return true; // the brand canvas (docs/brand.md)
  const rgb = rgbOf(c);
  return !!rgb && rgb[0] === rgb[1] && rgb[1] === rgb[2];
}
/** The price-action colours (brand green / red, solid or dimmed). */
export function isPriceAction(c) {
  const rgb = rgbOf(c);
  return !!rgb && [[62, 207, 142], [247, 82, 95]].some((p) => p.every((v, i) => v === rgb[i]));
}
