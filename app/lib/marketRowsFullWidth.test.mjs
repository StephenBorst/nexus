// Every market's rows (borst 2026-12-25): the Crowd board's row is the one layout, and /markets wears it. Source pins, no layout
// harness: tools/viewport and tools/perf/phoneLoad measure the page itself.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const src = read("../pages/lab/MarketTable.tsx"), css = read("../styles/index.css");
const row = src.slice(src.indexOf("const renderRow = "), src.indexOf('<section aria-label="Every market"'));

test("one row for every width: the whole row is one button, with nothing else to press in it", () => {
  assert.equal((row.match(/<button/g) || []).length, 1);
  assert.doesNotMatch(src, /<table|renderMobileCard|nx-recessed/, "no second layout, no grey strip");
  assert.doesNotMatch(row, />Call<|>Bracket<|Star|toggleWatch|☆/, "Call, Bracket and the star are in the sheet");
  assert.ok(row.indexOf("<CoinLogo") < row.indexOf("{r.coin}</span>"), "the left edge is the icon, then the ticker");
});

test("a hairline between rows, on the page itself", () => {
  assert.match(row, /className="nx-row-tap nx-mkt-row"[^\n]*style=\{\{ borderTop: `1px solid \$\{C\.border\}` \}\}/);
  assert.match(css, /\.nx-row-tap \{ background: none; \}/);
});

test("a phone shows Coin, Fee and Top wallets; OI/Vol and 24h vol sit under every fee, a high one included", () => {
  assert.match(css, /\.nx-mkt-desk, \.nx-mkt-wide, [^{]*\{ display: none; \}/);
  assert.doesNotMatch(row, /f\.high \? </, "a high fee is a tint, never a line that takes OI/Vol's place or grows the row");
  assert.match(row, /const tint[^\n]*f\.high && f\.pays \?[^\n]*sideColor\(f\.pays\)/);
  assert.match(row, /nx-mkt-phone"[^\n]*\{oiVolCell\(r\)\}<\/span> · \{volCell\(r\)\}/);
  assert.ok(Number(css.match(/\.nx-mkt-row \{[^}]*min-height: (\d+)px/)[1]) >= 44, "44px to tap");
});

test("one full-width hairline a row and no cell draws its own: a divider can't step or break", () => {
  assert.doesNotMatch(css, /\.nx-mkt-(card|row)[^{}]*(span|reserve)[^{}]*\{[^}]*border-(top|bottom)/);
  assert.doesNotMatch(row, /border(Top|Bottom)[^\n]*<span|<span[^\n]*border(Top|Bottom)/);
});

test("the layout is CSS, never measured or switched in script: nothing can jump", () => {
  assert.doesNotMatch(row, /isMobile/);
  assert.doesNotMatch(src, /ResizeObserver|offsetWidth|getBoundingClientRect/);
  assert.match(row, /fontVariantNumeric|\.\.\.num|style=\{num\}/);
});

test("/markets (Orderly's own table) wears the same row: our canvas, hairlines, mono numbers, no star in a row", () => {
  assert.match(read("../pages/markets/Index.tsx"), /className="nx-markets-shell"/);
  assert.match(css, /html:has\(\.nx-markets-shell\) \{ --nx-canvas: #050608; --nx-inset: #121417; --nx-raised: #181b20;/);
  assert.match(css, /\.nx-markets-shell tbody tr \{[^}]*border-bottom: 1px solid var\(--nx-border\)/);
  // the SDK names these rules hang on: if an upgrade renames one, the star comes back, so this fails first
  const sdk = read("../../node_modules/@orderly.network/markets-core/dist/index.mjs");
  assert.match(sdk, /row-favorite-icon/);
  assert.match(css, /table:has\(\[data-testid\$="row-favorite-icon"\]\) tr > :is\(th, td\):first-child \{ display: none; \}/);
  assert.match(css, /tbody td:first-child \[aria-haspopup="menu"\]:has\(> svg\) \{ display: none; \}/);
});

test("/markets: a tap opens Every market's own sheet, else Trade; the ★ tab is the one Watchlist, in the place of Orderly's favorites", () => {
  const page = read("../pages/markets/Index.tsx");
  assert.match(page, /lazy\(\(\) => import\("\.\.\/lab\/CoinSheet"\)\)/);
  assert.match(src, /lazy\(\(\) => import\("\.\/CoinSheet"\)\)/);
  assert.match(page, /if \(!rowForSymbol\(table, symbol\)\) return navigate\(`\/perp\/\$\{symbol\}`\)/, "never a dead tap");
  assert.match(page, /t\.type === "favorites"\s*\? \{ id: WATCHLIST,[^\n]*match: \(m\) => mine\.has\(m\.symbol\)/);
  assert.match(page, /watchedSymbols\(watched, /);
  assert.match(page, /WATCH_NONE/, "the same words as Every market's Watchlist chip");
  // the SDK seams it stands on: an upgrade that drops one fails here first
  const sdk = read("../../node_modules/@orderly.network/markets-core/dist/index.mjs");
  for (const seam of [/marketsDataList: \[\s*\{ type: "favorites" \}/, /const tabs = props\.tabs \?\? defaultTabs/, /tab\.match\(item\)/, /props\.renderTabContent\?\.\(tab, key/]) assert.match(sdk, seam);
});

test("/markets: Orderly's own header grew 108px when its lists landed and pushed the table down (CLS 0.063); its space is held", () => {
  assert.match(css, /#oui-markets-header \.oui-w-full\.oui-py-6 \{ min-height: 180px; \}/);
  assert.match(css, /#oui-markets-header > \.oui-rounded-xl \{ min-height: 246px; \}/, "its tabs mount a frame late on a phone (0.113)");
  assert.match(read("../../node_modules/@orderly.network/markets-core/dist/index.mjs"), /isReady === false \|\| !props\.data\?\.length\) && [^\n]*"oui-w-full oui-py-6"/);
});

test("/markets opens on the tab last picked: the SDK seams that trick stands on", () => {
  const page = read("../pages/markets/Index.tsx"), sdk = read("../../node_modules/@orderly.network/markets-core/dist/index.mjs");
  assert.match(page, /useState<string \| null>\(keptTab\)/, "read before the first draw");
  assert.match(page, /function Mounted[^\n]*useLayoutEffect/, "the other tabs arrive before the paint");
  assert.match(sdk, /const \[activeTab, setActiveTab\] = useState\("all"/);
  assert.match(sdk, /\) \? activeTab : tabs\?\.length \? tabKey\(tabs\[0\], 0\) : activeTab;\s*if \(effectiveActiveTab !== activeTab\) \{\s*setActiveTab\(effectiveActiveTab\)/, "a lone tab is started on, and kept");
  assert.match(sdk, /return isBuiltInMarketTab\(tab\) \? tab\.type : tab\.id/);
  assert.match(page, /renderTabAfterContent=\{\(\) => opened\}/, "Orderly's own tabs");
  assert.match(page, /key === WATCHLIST && opened \? opened/, "ours: the SDK draws no after-content on a custom tab");
});
