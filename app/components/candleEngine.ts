// The drawing and the fingers of Simple's chart: TradingView Lightweight Charts v5 (borst 2026-12-30). Its own chunk, loaded by
// CandleChart.tsx after the page draws, so /perp's first load never waits for it. What to draw is worked out in app/lib/chartView.mjs.
// TradingView Lightweight Charts™, Copyright (c) TradingView, Inc. https://www.tradingview.com/ (Apache 2.0). The licence asks for
// a visible link to them: it is in the phone menu and the desktop footer (ChartCredit, SiteLinks.tsx), so the plot carries no logo.
import {
  CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineStyle, TrackingModeExitMode, createChart,
  type IPriceLine, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { C, SIGNAL } from "@/config/theme";
import type { Bar } from "@/hooks/useCandles";
import { axisPrice, timeLabel, timeframeOf, whenLabel } from "@/lib/candleChart.mjs";
import { barsChange, clockAt, defaultSlot, fitRange, isBack, minMoveOf, placeLevels, syncLines, toCandle, toVolume, wantsOlder, yMode } from "@/lib/chartView.mjs";
import type { Line } from "@/lib/chartLines.mjs";

export type Tag = { kind: Line["kind"]; label: string; y: number | null; at: number; w: number };
export type ChartView = { auto: boolean; back: boolean; shown: number; axisW: number; timeH: number; clockY: number | null; tags: Tag[] };
type Told = { view: (v: ChartView) => void; read: (t: number | null) => void; older: () => void };
type Tape = { key: string; bars: Bar[] | null; tfId: string; tick: number | null };

const LINE = {
  entry: { color: C.text.bright, lineStyle: LineStyle.Solid }, order: { color: C.text.bright, lineStyle: LineStyle.Dashed },
  liq: { color: SIGNAL.watch, lineStyle: LineStyle.Dashed }, draft: { color: C.text.muted, lineStyle: LineStyle.Dotted },
} as const;
const levelStyle = (l: Line) => ({ ...LINE[l.kind], price: l.price, lineWidth: 1 as const, axisLabelVisible: false, title: "" });
const at = (b: Bar) => (b.t / 1000) as UTCTimestamp;
const candleOf = (b: Bar) => ({ ...toCandle(b), time: at(b) });
const volumeOf = (b: Bar) => ({ ...toVolume(b, `${C.pos}4d`, `${C.neg}4d`), time: at(b) });
const ms = (t: Time) => Number(t) * 1000;
const clear = { type: ColorType.Solid, color: "transparent" } as const;

export function createEngine(host: HTMLElement, told: Told) {
  const font = getComputedStyle(host).getPropertyValue("--nx-font-mono").trim() || "monospace";
  let tape: Tape = { key: "", bars: null, tfId: "", tick: null };
  let mark: number | null = null, lines: Line[] = [], full = false, wheel = false;
  let armed = false, vert = false, back = false, frame = 0, last = "", dead = false;

  const chart = createChart(host, {
    autoSize: true,
    layout: { background: clear, textColor: C.text.fog, fontFamily: font, fontSize: 10, attributionLogo: false },
    grid: { vertLines: { visible: false }, horzLines: { color: `${C.border}99` } },
    rightPriceScale: { borderVisible: false, minimumWidth: 52, scaleMargins: { top: 0.08, bottom: 0.08 } },
    timeScale: {
      borderVisible: false, timeVisible: true, secondsVisible: false, fixRightEdge: true, rightOffset: 0, minBarSpacing: 1.5, maxBarSpacing: 60,
      tickMarkFormatter: (t: Time, type: number) => timeLabel(ms(t), timeframeOf(tape.tfId), undefined, type),
    },
    localization: { timeFormatter: (t: Time) => whenLabel(ms(t), timeframeOf(tape.tfId)) },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: C.text.muted, width: 1, style: LineStyle.Dashed, labelBackgroundColor: C.border },
      horzLine: { color: C.text.muted, width: 1, style: LineStyle.Dashed, labelBackgroundColor: C.border },
    },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: { price: true, time: true }, axisDoubleClickReset: { price: true, time: true } },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    kineticScroll: { touch: true, mouse: false },
    trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
  });
  const volume = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: C.pos, downColor: C.neg, wickUpColor: C.pos, wickDownColor: C.neg, borderVisible: false, lastValueVisible: false, priceLineVisible: false,
    // the live mark and the levels near the candles come into view; one that would flatten them doesn't
    autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
      const own = original();
      if (!own?.priceRange) return own;
      const { lo, hi } = fitRange(own.priceRange.minValue, own.priceRange.maxValue, { mark, live: !back, lines });
      return { ...own, priceRange: { minValue: lo, maxValue: hi } };
    },
  });
  const scale = chart.priceScale("right"), time = chart.timeScale();
  const held = new Map<string, IPriceLine>();
  let badge: IPriceLine | null = null;
  // the price axis is the last cell of the plot's row; its touch-action is CSS on that cell and its canvases (.nx-lwc), so a resize can't lose it
  const onAxis = (e: Event) => !!(e.target as Element | null)?.closest?.("tr:first-child > td:last-child");

  const gestures = () => {
    const next = yMode(scale.options().autoScale, armed).vertTouchDrag;
    if (next !== vert) { vert = next; chart.applyOptions({ handleScroll: { vertTouchDrag: next } }); }
  };
  const tell = () => {
    if (dead) return;
    const range = time.getVisibleLogicalRange(), n = tape.bars?.length ?? 0, plotH = chart.paneSize(0).height;
    const wasBack = back;
    back = n > 0 && isBack(time.scrollPosition());
    // zooming at the live edge keeps the newest candle where it is; scrolled back, it zooms around the fingers
    if (back !== wasBack) time.applyOptions({ rightBarStaysOnScroll: !back });
    const y = (p: number) => candles.priceToCoordinate(p) as number | null;
    const v: ChartView = {
      auto: scale.options().autoScale, back, axisW: scale.width(), timeH: time.height(),
      shown: n && range ? Math.round(range.to - range.from) : 0,
      clockY: n && mark != null ? clockAt(y(mark), plotH) : null,
      tags: n ? placeLevels(lines, y, plotH, tape.tick) : [],
    };
    const said = JSON.stringify(v);
    if (said !== last) { last = said; told.view(v); }
  };
  // once now, so a label moves with its line, and once after the frame, when the axis has settled
  const later = () => { if (!frame && !dead) frame = requestAnimationFrame(() => { frame = 0; if (!dead) { gestures(); tell(); } }); };
  const moved = () => { tell(); later(); };
  const watch = { updateAllViews: moved };
  candles.attachPrimitive(watch);

  const older = () => { if (tape.bars?.length && wantsOlder(time.getVisibleLogicalRange())) told.older(); };
  time.subscribeVisibleLogicalRangeChange(older);
  chart.subscribeCrosshairMove((p) => { told.read(p.time === undefined ? null : ms(p.time)); later(); });

  /** Auto-fit first, then the default zoom at the live edge. */
  const reset = () => {
    scale.applyOptions({ autoScale: true });
    time.applyOptions({ barSpacing: defaultSlot(chart.paneSize(0).width, tape.bars?.length ?? 0) });
    time.resetTimeScale();
    later();
  };
  chart.subscribeDblClick(reset);

  // The library drops a finger's drag on the price axis while vertTouchDrag is off, so it goes on before the axis hears the touch.
  const down = (e: TouchEvent) => { armed = onAxis(e); gestures(); };
  const up = (e: TouchEvent) => { if (!e.touches.length) armed = false; later(); };
  // a plain wheel is the page's; Ctrl / Cmd + wheel, or any wheel in full screen, is the chart's
  const roll = (e: WheelEvent) => {
    const on = full || e.ctrlKey || e.metaKey;
    if (on !== wheel) { wheel = on; chart.applyOptions({ handleScale: { mouseWheel: on }, handleScroll: { mouseWheel: on } }); }
  };
  host.addEventListener("touchstart", down, { capture: true, passive: true });
  host.addEventListener("touchend", up);
  host.addEventListener("touchcancel", up);
  host.addEventListener("dblclick", later);
  host.addEventListener("wheel", roll, { capture: true, passive: false });
  window.addEventListener("pointerup", later);
  document.fonts?.load(`10px ${font}`).then(() => { if (!dead) chart.applyOptions({ layout: { fontFamily: font } }); }).catch(() => {});

  /** The library works the range out again when a candle is written, not when a line moves. */
  const refit = () => { const b = tape.bars?.at(-1); if (b && scale.options().autoScale) candles.update(candleOf(b)); later(); };

  return {
    reset,
    auto: () => { scale.applyOptions({ autoScale: true }); later(); },
    data(next: Tape) {
      const fresh = next.key !== tape.key || !tape.bars?.length, had = fresh ? [] : tape.bars ?? [], bars = next.bars ?? [];
      if (next.key !== tape.key || next.tick !== tape.tick || fresh) {
        const minMove = minMoveOf(next.tick, bars.at(-1)?.c);
        candles.applyOptions({ priceFormat: { type: "custom", minMove, formatter: (p: number) => axisPrice(p, next.tick) } });
      }
      // before the new candles go in, so a range set by hand on the last market never frames this one
      if (fresh) scale.applyOptions({ autoScale: true });
      tape = next;
      const change = barsChange(had, bars);
      if (fresh || change.all) {
        candles.setData(bars.map((b) => candleOf(b)));
        volume.setData(bars.map((b) => volumeOf(b)));
      } else for (const b of bars.slice(change.from)) {
        candles.update(candleOf(b));
        volume.update(volumeOf(b));
      }
      if (fresh && bars.length) reset();
      later();
      older();
    },
    mark(next: number | null) {
      mark = next != null && next > 0 ? next : null;
      if (mark == null) { if (badge) candles.removePriceLine(badge); badge = null; }
      else if (badge) badge.applyOptions({ price: mark });
      else badge = candles.createPriceLine({ price: mark, color: C.text.fog, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, axisLabelColor: C.accent, axisLabelTextColor: C.canvas, title: "" });
      refit();
    },
    lines(next: Line[]) { lines = next; syncLines(candles, held, next, levelStyle); refit(); },
    full(on: boolean) { full = on; },
    destroy() {
      dead = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerup", later);
      host.removeEventListener("touchstart", down, { capture: true });
      host.removeEventListener("touchend", up);
      host.removeEventListener("touchcancel", up);
      host.removeEventListener("dblclick", later);
      host.removeEventListener("wheel", roll, { capture: true });
      held.clear();
      chart.remove();
    },
  };
}
export type Engine = ReturnType<typeof createEngine>;
