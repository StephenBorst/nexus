// Pins the Obsidian Mercury pass on the market drawer (Step 4c): the right-hand desktop panel and the phone bottom sheet.
// Source pins, not rendered tests: the exact counts are intentional. If one moves, the change should say why. Nothing here
// weakens any existing pin; marketDrawerEvent, labModes, livePrice, bracketView and the others keep owning their own lines.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../components/MarketDrawer.tsx", import.meta.url), "utf8");
const count = (s, re) => (s.match(re) || []).length;
// Counts re-taken 2026-12-24: the first-call request left (one effect), and the PAPER HISTORY fold moved into CoinPaperRuns.tsx (one
// mono header pair).
const ORIG = { hex: 0, rgba: 1, fetch: 1, effect: 8, toFixed: 1, onClick: 10, onKeyDown: 0, mono: 11, navigate: 1, handOffCall: 1, ariaExpanded: 2, escape: 1, minH: 0 };
const NOW = {
  hex: /#[0-9a-fA-F]{3,8}\b/g, rgba: /rgba?\(/g, fetch: /fetch\(/g, effect: /useEffect\(/g, toFixed: /toFixed\(/g, onClick: /onClick=/g,
  onKeyDown: /onKeyDown/g, mono: /MONO/g, navigate: /navigate\(/g, handOffCall: /handOffCall\(/g, ariaExpanded: /aria-expanded/g,
  escape: /useEscapeKey\(/g, minH: /minHeight/g,
};

test("the drawer shell is one obsidian panel with one click-proof sheen layer", () => {
  assert.equal(count(src, /nx-obsidian/g), 1);
  assert.equal(count(src, /nx-sheen-panel/g), 1);
  assert.match(src, /const SHEEN: React\.CSSProperties = \{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" \};/);
  assert.match(src, /<span aria-hidden className="nx-sheen-panel" style=\{SHEEN\} \/>/);
  assert.match(src, /className=\{`nx-fade-in nx-obsidian\$\{docked \? " nx-read-docked" : ""\}`\}/);
  // The old flat fill is gone from the shell: obsidian owns the surface.
  assert.doesNotMatch(src, /style=\{\{ \.\.\.frame, background: C\.surface/);
  // No nested frame anywhere inside the drawer: rows, details and cards stay as they were.
  assert.equal(count(src, /nx-obsidian-interactive/g), 0);
});

test("desktop side-drawer and phone bottom-sheet keep their own corners, hairline and size", () => {
  const mobile = src.match(/\? \{ position: "fixed", left: 0, right: 0, bottom: 0,.*?zIndex: 99998 \}/)?.[0] ?? "";
  const desktop = src.match(/: \{ position: "fixed", top: 0, right: 0, bottom: 0, width: 440,.*?zIndex: 99998 \}/)?.[0] ?? "";
  assert.ok(mobile, "phone frame found");
  assert.ok(desktop, "desktop frame found");
  // Phone: 14px top corners, square bottom corners, a single strong hairline on top only.
  assert.match(mobile, /maxHeight: "86dvh"/);
  assert.match(mobile, /borderTopLeftRadius: 14, borderTopRightRadius: 14, borderBottomLeftRadius: 0, borderBottomRightRadius: 0/);
  assert.match(mobile, /borderTop: `1px solid \$\{C\.borderStrong\}`, borderRight: "none", borderBottom: "none", borderLeft: "none"/);
  assert.match(mobile, /zIndex: 99998/);
  // Desktop: 440px, square corners, a strong hairline on the left edge only (obsidian's own 1px box and radius are overridden).
  assert.match(desktop, /borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0/);
  assert.match(desktop, /borderTop: "none", borderRight: "none", borderBottom: "none", borderLeft: `1px solid \$\{C\.borderStrong\}`/);
  assert.match(desktop, /zIndex: 99998/);
  assert.equal(count(src, /useViewport\(\)/g), 2, "one definition, one call");
  assert.match(src, /narrow: width < 768, wide: width >= 1280/);
});

test("dialog semantics, scroll containment, scrim and Escape: modal below 1280px, docked at and above it", () => {
  assert.match(src, /role=\{modal && !docked \? "dialog" : "region"\} aria-modal=\{modal && !docked \? true : undefined\} aria-label=\{`\$\{coin\} market`\}/);
  assert.match(src, /display: "flex", flexDirection: "column", overflow: "hidden" \}\}>/);
  assert.match(src, /<div ref=\{scrollRef\} style=\{\{ overflowY: "auto", padding: "6px 18px 10px", flex: 1 \}\}>/);
  assert.match(src, /\{!wide && <div role="presentation" onClick=\{close\} style=\{\{ position: "fixed", inset: 0, background: "rgba\(0,0,0,0\.55\)", zIndex: 99998 \}\} \/>\}/);
  assert.match(src, /useEscapeKey\(close, !!coin\)/);
  assert.match(src, /<MarketPanel coin=\{coin\} read=\{read\} onClose=\{close\} frame=\{frame\} modal docked=\{wide\} \/>/);
  // Docked wide (borst 2026-12-26): no overlay lock, and the panel carries the class the page makes room for.
  assert.match(src, /useOverlayLock\(!!coin && !wide\)/);
  assert.match(src, /nx-read-docked/);
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(css, /html:has\(\.nx-read-docked\) #nx-main \{ margin-right: 440px; \}/);
  assert.match(src, /marginLeft: "auto", background: "none", border: "none", color: C\.text\.muted, fontSize: 22/, "the close x keeps its look");
});

test("one pill for every top action: Trade, Post call, Watch, Bracket ticket and the two sides, plus the Alert toggle", () => {
  assert.equal(count(src, /className="nx-pill-silver"/g), 6);
  assert.equal(count(src, /style=\{pill\}|style=\{\{ \.\.\.pill/g), 6, "all six share one size, so the heights match");
  assert.match(src, />Post call<\/button>/);
  assert.doesNotMatch(src, /Post the first call|Post a call/);
  assert.equal(count(src, /aria-pressed=/g), 2);
  assert.match(src, /aria-pressed=\{watchList\.includes\(coin\)\} className="nx-pill-silver"/);
  assert.match(src, /onClick=\{toggleAlert\} aria-pressed=\{watched\} className=\{watched \? "nx-pill-silver" : undefined\}/);
  // Trade wears .nx-pill-silver as the primary CTA (no aria-pressed); Ask Nexus stays a plain text action.
  const trade = src.match(/<button[^>]*onClick=\{\(\) => \{ close\(\); navigate\(simpleHref[^>]*>/)?.[0] ?? "";
  assert.ok(trade);
  assert.match(trade, /nx-pill-silver/);
  assert.doesNotMatch(trade, /aria-pressed/);
  const ask = src.match(/<button type="button" className="nx-text-action"[^>]*>/)?.[0] ?? "";
  assert.ok(ask);
  assert.doesNotMatch(ask, /nx-pill-silver/);
});

test("fog on the section sub-heads and lens labels; the structural muted ink that carries no header stays", () => {
  assert.equal(count(src, /color: C\.text\.fog, marginBottom: 4 \}\}>\{l\.label\}/g), 1);
  assert.equal(count(src, /color: C\.text\.fog, marginBottom: 2 \}\}>Callers on \{coin\}/g), 1);
  assert.equal(count(src, /color: C\.text\.fog, marginBottom: 2 \}\}>News on \{coin\}/g), 1);
  assert.equal(count(src, /color: C\.text\.fog \}\}>(Funding \u00b7 Flow \u00b7 Smart Money \u00b7 Callers|Headlines &amp; triggers)/g), 2);
  // Six muted inks moved to fog (16 -> 10): the lens label, Callers, News and the three section sub-heads. The PAPER HISTORY header left for CoinPaperRuns.tsx (9 since 2026-12-24). The arrows, unread line, loading line, close x and lens body keep muted.
  assert.equal(count(src, /C\.text\.muted/g), 9);
  assert.equal(count(src, /C\.text\.fog/g), 11);
});

test("tabular-nums on the head price and the 24h change, and nowhere it would change layout", () => {
  assert.equal(count(src, /fontVariantNumeric: "tabular-nums"/g), 2);
  assert.match(src, /fontSize: 14, color: C\.text\.fog, fontVariantNumeric: "tabular-nums" \}\}>\{fmtPrice\(headPrice\)\}/);
  assert.match(src, /color: ch >= 0 \? C\.pos : C\.neg, fontVariantNumeric: "tabular-nums" \}\}>/);
});

test("semantic colour stays on the approved tokens where it means something", () => {
  assert.match(src, /ch >= 0 \? C\.pos : C\.neg/);
  assert.match(src, /color: SIGNAL\.watch/);
  assert.equal(count(src, /C\.pos/g), 1);
  assert.equal(count(src, /C\.neg/g), 1);
  assert.equal(count(src, /SIGNAL\.watch/g), 1);
});

test("zero new colour literals and no growth in fetch, effect, handler or MONO counts vs main", () => {
  for (const k of Object.keys(ORIG)) {
    if (k === "ariaExpanded") assert.equal(count(src, NOW[k]), ORIG[k], k + " must equal main");
    else assert.equal(count(src, NOW[k]), ORIG[k], k + " must equal main");
  }
  assert.equal(count(src, NOW.hex), 0);
  assert.equal(count(src, NOW.rgba), 1, "only the existing 0.55 scrim");
});

test("coin handoffs, bracket ticket and call drafting are byte-for-byte the same decisions", () => {
  assert.match(src, /handOffCall\(resolvePerpSymbol\(coin, Object\.keys\(live \|\| \{\}\)\), side, navigate, "market-drawer", \{ facts \}\)\) close\(\);/);
  assert.match(src, /navigate\(simpleHref\(resolvePerpSymbol\(coin, Object\.keys\(live \|\| \{\}\)\)\)\)/);
  assert.match(src, /<BracketTicket coin=\{coin\} key=\{ticketKey\} symbol=\{resolvePerpSymbol\(coin, Object\.keys\(live \|\| \{\}\)\)\} read=\{read\} initialSide=\{ticketSide\} market=\{data\} onClose=\{\(\) => setTicket\(false\)\} \/>/);
  assert.match(src, /aria-expanded=\{ticket\} onClick=\{\(\) => \{ setTicketSide\(null\); setTicket\(\(v\) => !v\); \}\}/);
  assert.match(src, /aria-expanded=\{pickSide\}/);
  assert.match(src, /watchCoin\(wallet, labWallet, coin, !watched\)/);
  assert.match(src, /toggleWatchCoin\(coin\)/);
  // The Hero Table / Bracket link inner rows stay unframed click targets.
  assert.equal(count(src, /<CoinPaperRuns coin=\{coin\} hideQuiet id=\{PANEL_CARD_ID\} style=\{\{ background: "transparent", border: "none"/g), 1);
});
