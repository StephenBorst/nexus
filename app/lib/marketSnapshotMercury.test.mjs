// PR 2 (borst 2026-12-20, ui/market-snapshot-mercury): Market snapshot on the obsidian / silver utilities from #833.
// Source-text pins (no layout harness exists), like polish6 / intelTape. The formatter is a real unit test.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fmtUsdCompact } from "./intelTape.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const page = read("../pages/intel/index.tsx");
const vis = read("../pages/intel/IntelVisuals.tsx");
const lab = read("../pages/lab/index.tsx");
// The Market boards pill row moved into its own component (mobile view layouts pass); the same assertions now read it there.
const pills = read("../pages/lab/BoardPills.tsx");
const deep = read("../pages/lab/DeepBoard.tsx");

test("fmtUsdCompact: compact currency, a dash when unread, never a raw integer", () => {
  assert.equal(fmtUsdCompact(480400), "$480.4K");
  assert.equal(fmtUsdCompact(314600), "$314.6K");
  assert.equal(fmtUsdCompact(172700), "$172.7K");
  assert.equal(fmtUsdCompact(89100), "$89.1K");
  assert.equal(fmtUsdCompact(1_234_000), "$1.2M");
  assert.equal(fmtUsdCompact(5_000_000), "$5.0M");
  assert.equal(fmtUsdCompact(3_400_000_000), "$3.4B");
  assert.equal(fmtUsdCompact(999), "$999");
  assert.equal(fmtUsdCompact(0), "$0");
  assert.equal(fmtUsdCompact(999_960), "$1.0M", "rounds up into the next unit, never $1000.0K");
  assert.equal(fmtUsdCompact(999_960_000), "$1.0B");
  for (const bad of [null, undefined, NaN, Infinity, -5]) assert.equal(fmtUsdCompact(bad), "\u2014", String(bad));
  assert.match(vis, /export const fmtOI = \(v: number\): string => fmtUsdCompact\(v\)/);
  assert.doesNotMatch(page, /const fmtOI /, "one OI formatter, in IntelVisuals");
});

test("one header bar: the Market snapshot title and subtitle left, the live status and Close right; the wrapper adds none", () => {
  assert.match(deep, /bare = false/);
  assert.match(deep, /\{!bare && \(/);
  assert.match(lab, /render=\{renderBoard\} bare=\{pick === "tape"\}/);
  assert.match(lab, /<MarketIntelView onClose=\{\(\) => setDeepBoard\(null\)\} \/>/);
  assert.match(page, /boardById\("tape"\)/, "the title and subtitle come from the board registry");
  assert.match(page, /\{lens\?\.label \?\? "Market snapshot"\}/);
  assert.match(page, /\{lens\?\.sub\}/);
  assert.match(page, /embedded && onClose && \(/, "Close only when the host gave one");
  assert.equal((page.match(/>Market snapshot</g) || []).length, 0, "no second hard-coded heading");
  // the timestamp and the live / countdown stay in the right block
  assert.match(page, /updated \{timestamp\}/);
});

test("opening or switching a board never moves the page: no scroll call, a screen held under the pills, Suspense inside it", () => {
  assert.doesNotMatch(deep, /scrollIntoView|scrollTo|\.focus\(|useEffect/);
  assert.doesNotMatch(pills, /scrollIntoView|scrollTo\(|\.focus\(/);
  assert.match(lab, /<BoardPills [^\n]+\n[\s\S]{0,400}<div style=\{\{ minHeight: "100vh" \}\}>\s*<Suspense fallback=\{<TabLoading \/>\}>\s*\{pick === "table"/);
});

test("one header a board: these print no second title under DeepBoard's", () => {
  for (const f of ["QSignals", "MacroBoard", "ForecastDivergence"]) assert.doesNotMatch(read(`../pages/lab/${f}.tsx`), /SectionHeader/, f);
});

test("the active board pill wears .nx-pill-silver, not the flat chalk fill", () => {
  assert.match(pills, /aria-pressed=\{on\} className=\{on \? "nx-pill-silver" : undefined\}/);
  assert.doesNotMatch(pills, /background: on \? C\.accent/);
  assert.match(pills, /\.\.\.\(on \? \{\} : \{ background: "transparent", border: "1px solid transparent" \}\)/, "the idle pill is a ghost, no rim");
});

test("the KPI strip is one obsidian housing with a sheen overlay; the sticky pin and the one-line caption hold", () => {
  const strip = vis.slice(vis.indexOf("export function IntelStrip"), vis.indexOf("export function LineCard"));
  assert.match(strip, /className="nx-obsidian"/);
  assert.match(strip, /<span aria-hidden className="nx-sheen-panel"/);
  assert.match(strip, /isMobile \? \{\} : \{ position: "sticky" as const, top: "var\(--nx-lab-stick, 0px\)", zIndex: 5 \}/);
  assert.match(strip, /Public inputs\. No strategy records here\./);
  assert.match(strip, /style=\{cell\(0\)\}[\s\S]*style=\{cell\(1\)\}[\s\S]*style=\{cell\(2\)\}/, "three cells, in order");
  for (const label of ["Fear / Greed", "Funding · Orderly", "Past a line"]) assert.ok(strip.includes(label), label);
});

test("Past a stated line: obsidian cards in a balanced 3-up grid", () => {
  const card = vis.slice(vis.indexOf("export function LineCard"), vis.indexOf("// ── A major"));
  assert.match(card, /className="nx-obsidian nx-obsidian-interactive"/);
  assert.doesNotMatch(card, /background: C\.surfaceAlt|borderRadius: 10/);
  assert.match(card, /OI \{fmtOI\(a\.oi\)\}/);
  assert.match(page, /repeat\(auto-fit, minmax\(max\(240px, calc\(\(100% - 24px\) \/ 3\)\), 1fr\)\)/, "three across on desktop, fewer cards fill the row");
});

test("top markets table: 24h % and 24h volume from the rows already fetched, wide mark, Trade flush right, numbers right-aligned", () => {
  assert.match(page, /\["24H %", true\]/);
  assert.match(page, /\["24H VOL", true\]/);
  assert.match(page, /\["OI ÷ 24H VOL", false\]/);
  assert.match(page, /change24h: open24 > 0 && close24 > 0/);
  // 2027-01-02: that one read is the app's shared copy of the price list (useLivePrices.ts), never the page's own 59 KB fetch.
  assert.equal((page.match(/api-evm\.orderly\.org\/v1\/public\/futures/g) || []).length, 0, "no fetch of its own");
  assert.equal((page.match(/readLiveRows\(/g) || []).length, 1, "one shared read, no new one");
  const row = page.slice(page.indexOf("TOP MARKETS BY OPEN INTEREST"), page.indexOf("{/* ── 5 · More:"));
  assert.match(row, /fontVariantNumeric: "tabular-nums"/);
  assert.match(row, /fmtOI\(asset\.volume\)/);
  assert.match(row, /fmtChange\(asset\.change24h\)/);
  assert.match(row, /<div style=\{\{ textAlign: "right" \}\}>\{tradeBtn\(asset\)\}<\/div>/);
  assert.match(page, /e\.stopPropagation\(\); navigate\(simpleHref\(asset\.symbol\)\)/, "Trade never also opens the drawer");
  assert.match(page, /\["", true\]/, "the action column has no label");
});

test("More: three obsidian micro-cards, also-active sized to content, tinted sparklines, a quiet footer", () => {
  const more = page.slice(page.indexOf('<Fold title="More"'));
  assert.equal((more.match(/className="nx-obsidian"/g) || []).length, 3, "BTC dominance, total mcap, avg funding");
  assert.match(more, /color: mcapTone/);
  assert.match(page, /<Sparkline points=\{m\.spark\} color=\{up \? C\.pos : C\.neg\} \/>/);
  assert.doesNotMatch(page, /color=\{MUTED\}/, "no grey sparklines");
  assert.match(more, /movers\?\.gainers\.map\(g => moverRow\(g, true\)\)/);
  assert.match(more, /movers\?\.losers\.map\(l => moverRow\(l, false\)\)/);
  assert.doesNotMatch(more, /\{"\/\/ "\}/, "no raw // footnotes");
  assert.match(more, /aria-expanded=\{notes\}/);
  assert.match(more, /How the lines work/);
  assert.match(more, /More accounts long = ratio above/);
  // why? chip: hover and keyboard focus read the same, no raw hex
  const chip = page.slice(page.indexOf("function WhyChip"), page.indexOf("// ─── Main component"));
  assert.match(chip, /onFocus=\{\(e\) => lit\(e, true\)\}/);
  assert.match(chip, /onBlur=\{\(e\) => lit\(e, false\)\}/);
  assert.match(chip, /className="nx-btn"/);
  assert.doesNotMatch(chip, /#[0-9a-fA-F]{3,8}\b/);
});

test("colour stays rationed: money colours only on your P&L, the 24h mcap change and the movers; no raw hex came back", () => {
  const lines = page.split("\n").filter((l) => /\bC\.pos\b|\bC\.neg\b/.test(l) && !l.trim().startsWith("//") && !/^const (GREEN|RED)/.test(l.trim()));
  assert.equal(lines.length, 2, `mcap tone + the mover sparkline: ${lines.join(" | ")}`);
  assert.ok(lines.some((l) => /mcapTone/.test(l)) && lines.some((l) => /Sparkline/.test(l)));
  assert.doesNotMatch(vis, /C\.pos|C\.neg/, "no money colours by hand in the visuals: a side goes through sideColor");
  assert.doesNotMatch(page, /#141416|#ededf0/);
  assert.match(page, /className="nx-obsidian nx-spotlight"/, "the shared Card is obsidian");
});
