// borst's #533 phone check (2026-12-05): NATGAS's Trade button and the palette's "Trade NATGAS" opened the dead
// /perp/PERP_NATGAS_USDC (the market is PERP_NATGAS_USDC_mythos), the Crowd fee board's Spot link hit "No verified
// market", and the "18 of 19" line wasn't on the Agent tab a connected wallet sees, naming a read the site never names.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePerpSymbol, hasSpotPair } from "./ticker.mjs";
import { tradePath } from "./terminalCommand.mjs";
import { paperRows, runsSummary, readLabels } from "./agentShowcase.mjs";

const code = (f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const LISTED = ["PERP_ETH_USDC", "PERP_NATGAS_USDC_mythos", "PERP_BVIV_USDC_mythos", "PERP_BTC_USDC"];

test("a Trade link opens the market Orderly lists, suffix and all", () => {
  assert.equal(resolvePerpSymbol("NATGAS", LISTED), "PERP_NATGAS_USDC_mythos");
  assert.equal(resolvePerpSymbol("NATGAS_USDC_MYTHOS", LISTED), "PERP_NATGAS_USDC_mythos");
  assert.equal(resolvePerpSymbol("ETH", LISTED), "PERP_ETH_USDC", "a plain market stays plain");
  assert.equal(resolvePerpSymbol("PERP_NATGAS_USDC_mythos", []), "PERP_NATGAS_USDC_mythos", "a full symbol passes through");
  assert.equal(resolvePerpSymbol("NATGAS", []), "PERP_NATGAS_USDC", "nothing listed known: the plain form");
  assert.equal(resolvePerpSymbol("ETH", [...LISTED, "PERP_ETH_USDC_mythos"]), "PERP_ETH_USDC", "the plain market wins when both exist");
  assert.equal(tradePath("PERP_NATGAS_USDC_mythos"), "/perp/PERP_NATGAS_USDC_mythos");
  assert.equal(tradePath("eth"), "/perp/PERP_ETH_USDC");
  assert.match(code("../components/MarketDrawer.tsx"), /navigate\(`\/perp\/\$\{resolvePerpSymbol\(coin, Object\.keys\(live \|\| \{\}\)\)\}`\)/);
  assert.match(code("../pages/lab/CommandPalette.tsx"), /navigate\(tradePath\(resolvePerpSymbol\(i\.coin, Object\.keys\(liveRows \|\| \{\}\)\)\)\)/);
});

test("Spot only where a spot pair exists; a board row is listed by its own symbol", () => {
  assert.equal(hasSpotPair("PERP_ETH_USDC"), true);
  assert.equal(hasSpotPair("PERP_NATGAS_USDC_mythos"), false);
  const board = code("../pages/lab/MispricedBoard.tsx");
  assert.match(board, /const listed = \/\^PERP_\/i\.test\(m\.symbol \|\| ""\)/);
  assert.match(board, /const spotOk = hasSpotPair\(perpSymbolOf\(m\)\);/);
  assert.match(board, /\{spotOk && <a href=\{spotHref\}/);
});

test("18 of 19, named as the board names it, on the shelf a connected wallet sees", () => {
  const labels = readLabels({ axes: [{ name: "session_momentum", label: "NY open drive (13–15 UTC), followed" }, { name: "a_read", label: "A" }] });
  const r = paperRows({ runs: { a_read: { count: 2, target: 30 } } }, ["a_read", "session_momentum"], labels);
  assert.equal(runsSummary(r), "1 of 2 registered reads run their own paper agent (NY open drive (13–15 UTC), followed has none) · 2 trades so far · 0 open now. Each is judged at 30 trades, after fees.");
  assert.doesNotMatch(runsSummary(r), /Session momentum/);
  const shelf = code("../pages/lab/StrategyShelf.tsx");
  assert.match(shelf, /runsSummary\(paperRows\(counts, reads, readLabels\(sc\)\)\)/);
  assert.match(shelf, /\{coverage && <div/);
  assert.match(code("../pages/lab/AgentShowcase.tsx"), /paperRows\(counts as never, undefined, readLabels\(board\)\)/);
});
