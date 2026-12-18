// One-tap hand-offs (app/lib/callLink.mjs, borst 2026-12-05, Lab upgrade Phase 2). Run: node --test app/lib/callLink.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  callHref, parseCallLink, startedFromLine, cleanFacts, linkMarket, cleanStartedFrom, sameCoin,
  CALL_SOURCES, FACT_KEYS, paperHref, parsePaperLink,
} from "./callLink.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { shelfConfig } from "./strategyShelf.mjs";
import { paperRun } from "./paperRun.mjs";

const code = (f) => readFileSync(new URL(f, import.meta.url), "utf8").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const qs = (href) => href.slice(href.indexOf("?") + 1);

test("a link round-trips: market, side, who picked it, source and only that source's facts", () => {
  const href = callHref({ market: "PERP_BTC_USDC", side: "SHORT", source: "smart-consensus", facts: { n: 11, a: 2, t: 30, x: 9, w: "0xab…cd" } });
  assert.equal(href, "/lab?tab=thesis&call=PERP_BTC_USDC&side=SHORT&src=smart-consensus&n=11&a=2&t=30");
  const l = parseCallLink(qs(href));
  assert.deepEqual({ ...l, line: undefined }, {
    market: "PERP_BTC_USDC", coin: "BTC", side: "SHORT", chosen: false, source: "smart-consensus",
    facts: { n: "11", a: "2", t: "30" }, postable: true, line: undefined,
  });
  const picked = parseCallLink(qs(callHref({ market: "eth", side: "LONG", chosen: true, source: "market-table" })));
  assert.equal(picked.market, "ETH");
  assert.equal(picked.chosen, true, "a side the trader tapped on the board");
  assert.equal(picked.line, null, "the table carries no facts");
  // Parameter order doesn't matter (a pasted / reordered link reads the same).
  assert.deepEqual(parseCallLink("src=smart-open&side=LONG&w=0x12ab%E2%80%A6cd34&call=SOL&tab=thesis").facts, { w: "0x12ab…cd34" });
});

test("venue-suffixed markets keep their exact key; the label is the bare coin; they aren't postable as calls", () => {
  const href = callHref({ market: "PERP_NATGAS_USDC_mythos", side: "LONG", source: "crowd-smart", facts: { f: 12.5, fade: "LONG" } });
  assert.match(href, /call=PERP_NATGAS_USDC_mythos&/, "never stripped, never upper-cased");
  const l = parseCallLink(qs(href));
  assert.equal(l.market, "PERP_NATGAS_USDC_mythos");
  assert.equal(l.coin, "NATGAS");
  assert.equal(l.postable, false, "the grader reads plain PERP_<COIN>_USDC markets only");
  assert.equal(parseCallLink(qs(callHref({ market: "PERP_ETH_USDC", side: "LONG", source: "market-drawer" }))).postable, true);
  assert.equal(linkMarket("perp_eth_usdc"), "PERP_ETH_USDC");
  assert.equal(linkMarket("PERP_BVIV_USDC_mythos"), "PERP_BVIV_USDC_mythos");
  assert.equal(linkMarket("NATGAS_USDC_MYTHOS"), "", "a server key isn't a market: boards resolve it (resolvePerpSymbol) first");
  assert.equal(linkMarket("../x"), "");
  assert.ok(sameCoin(parseCallLink(qs(href)), "natgas"));
  assert.ok(!sameCoin(parseCallLink(qs(href)), "ETH"));
});

test("bad links are no links: side, source, market and facts are all checked", () => {
  assert.equal(callHref({ market: "BTC", side: "UP", source: "market-table" }), null);
  assert.equal(callHref({ market: "BTC", side: "LONG", source: "twitter" }), null);
  assert.equal(callHref({ market: "<b>", side: "LONG", source: "market-table" }), null);
  assert.equal(parseCallLink("tab=thesis"), null, "not a call link");
  assert.equal(parseCallLink("call=BTC&side=LONG&src=nope"), null);
  assert.equal(parseCallLink("call=BTC&side=sideways&src=market-table"), null);
  assert.deepEqual(cleanFacts("smart-consensus", { n: "11; drop", a: "2", t: "1e9" }), { a: "2" }, "numbers only");
  assert.deepEqual(cleanFacts("crowd-smart", { f: "-12.5", fade: "BUY", ss: "SHORT" }), { f: "-12.5", ss: "SHORT" });
  assert.deepEqual(cleanFacts("smart-open", { w: "<script>" }), {});
  for (const s of Object.keys(CALL_SOURCES)) assert.ok(Array.isArray(FACT_KEYS[s]), `${s} declares its facts`);
});

test("the Started from line: the source's name and numbers by a fixed template, nothing else", () => {
  assert.equal(startedFromLine("smart-consensus", "BTC", { n: "11", a: "2", t: "30" }, "SHORT"),
    "Smart Money consensus on BTC: 11 tracked traders SHORT vs 2 LONG (of 30 tracked).");
  assert.equal(startedFromLine("smart-open", "PERP_SOL_USDC", { w: "0x12ab…cd34" }, "LONG"), "Smart Money live feed: 0x12ab…cd34 opened LONG on SOL.");
  assert.equal(startedFromLine("crowd-smart", "ETH", { f: "34.5", fade: "SHORT", s: "3", ss: "SHORT" }),
    "Crowd vs smart money on ETH: funding +34.5%/yr (the fade is SHORT) · 3 tracked wallets SHORT.");
  assert.equal(startedFromLine("crowd-smart", "ETH", { f: "-8", fade: "LONG" }),
    "Crowd vs smart money on ETH: funding −8%/yr (the fade is LONG) · tracked wallets without a side.");
  assert.equal(startedFromLine("forecast-divergence", "SOL", { c: "100", h: "65", d: "365", k: "touch", tg: "250", dir: "UP" }),
    "Forecast Divergence on SOL (reach $250): crowd 100% vs 65% in SOL’s own 365d history.");
  assert.equal(startedFromLine("forecast-divergence", "BTC", { c: "12", h: "4", k: "close", tg: "120000", dir: "DOWN" }),
    "Forecast Divergence on BTC (close below $120,000): crowd 12% vs 4% in BTC’s own history.");
  assert.equal(startedFromLine("smart-consensus", "BTC", { n: "11" }, "SHORT"), null, "a missing number = no line, never a guess");
  assert.equal(startedFromLine("market-table", "BTC", {}), null);
  const all = [
    startedFromLine("smart-consensus", "BTC", { n: "11", a: "2" }, "LONG"), startedFromLine("smart-open", "BTC", { w: "0x12…34" }, "SHORT"),
    startedFromLine("crowd-smart", "BTC", { f: "20", fade: "SHORT", s: "2", ss: "LONG" }), startedFromLine("forecast-divergence", "BTC", { c: "70", h: "30", d: "365" }),
  ].join(" ");
  assert.doesNotMatch(all, /\b(edge|proven|graded|strong|weak|bullish|bearish|buy|sell|should|conviction|confluence|signal|agree|confirm|likely|odds)\b/i, "facts, never a verdict");
});

test("the server keeps startedFrom only when it is a known source, and seals it with the call", () => {
  assert.equal(cleanStartedFrom("smart-consensus"), "smart-consensus");
  assert.equal(cleanStartedFrom("forecast-divergence"), "forecast-divergence");
  assert.equal(cleanStartedFrom("<script>"), null);
  assert.equal(cleanStartedFrom({ x: 1 }), null);
  assert.equal(cleanStartedFrom("__proto__"), null);
  const labWrite = code("../../workers/nexus-lab-api/labWrite.mjs");
  assert.match(labWrite, /const incomingTheses = Array\.isArray\(rawIncoming\) \? rawIncoming\.map\(withCleanSource\) : rawIncoming;/);
  const lock = code("../../workers/nexus-lab-api/callLock.mjs");
  assert.doesNotMatch(lock, /"startedFrom"/, "not a server or owner field: it freezes with the call at its first publish");
});

test("boards with a lean SUGGEST the side; boards where the trader tapped it COMMIT it", () => {
  const sm = code("../pages/lab/SmartMoneyView.tsx");
  assert.match(sm, /handOffCall\(resolvePerpSymbol\(sym, Object\.keys\(liveRows \|\| \{\}\)\), side, navigate, source, \{ chosen: false, facts \}\)/);
  // The consensus card's own Draft button left with the card (borst 2026-12-11): a coin there opens its panel, which
  // posts calls. "smart-consensus" stays a CALL_SOURCES id: older links and calls carry it.
  assert.doesNotMatch(sm, /"smart-consensus"/);
  assert.match(sm, /openThesis\(e\.sym, e\.side, "smart-open", \{ w: short\(e\.addr\) \}\)/);
  assert.doesNotMatch(sm, /THESIS_DRAFT_KEY|notes: note|p \* 0\.97\) : undefined/, "no machine note, no flat 3% / 6% levels in the thesis draft");
  const pos = code("../pages/lab/PositioningBoard.tsx");
  assert.match(pos, /handOffCall\(resolvePerpSymbol\(r\.coin, Object\.keys\(liveRows \|\| \{\}\)\), r\.crowdFade, navigate, "crowd-smart", \{\s*chosen: false,/);
  assert.doesNotMatch(pos, /THESIS_DRAFT_KEY|notes:/, "no sentence of ours in the trader's call");
  const fd = code("../pages/lab/ForecastDivergence.tsx");
  assert.match(fd, /handOffCall\(m\.symbol \|\| coin, side, navigate, "forecast-divergence", \{ facts \}\)/, "the trader picks Long / Short there");
  const handoff = code("./callHandoff.ts");
  assert.match(handoff, /callHref\(\{ market, side, chosen, source, facts \}\)/);
  assert.match(handoff, /navigate\(href\)/);
  assert.doesNotMatch(handoff, /localStorage/, "a URL, so reload and back work");
});

test("the Thesis Engine reads the link, outlines a suggestion in ink, and puts facts in the note only on a tap", () => {
  const tv = code("../pages/lab/ThesisView.tsx");
  assert.match(tv, /const l = parseCallLink\(searchParams\);/);
  assert.match(tv, /if \(l\.chosen\) \{\s*pendingDraft\.current = \{ sym: l\.coin, build: l\.postable \};/, "a picked side builds the bracket on arrival");
  assert.match(tv, /pendingSuggest\.current = \{ sym: l\.coin, side: l\.side \};/, "a lean is only outlined");
  assert.match(tv, /if \(pendingSuggest\.current\?\.sym === sym\) \{ setSuggestedDir\(pendingSuggest\.current\.side\);/, "shown once the form is on that coin");
  assert.match(tv, /atrOnArrival\.current = l\.coin;/, "the trader's tap builds at 1.2× H4 ATR");
  assert.match(tv, /borderColor: on \? "#ededf0" : suggested \? "#a1a1aa" : "#232327",/, "the suggestion in ink");
  assert.match(tv, /borderStyle: suggested \? "dashed" : "solid"/);
  assert.match(tv, />Add to note</);
  assert.match(tv, /startedFrom: callLink && sameCoin\(callLink, form\.symbol\) \? \(callLink\.source \|\| undefined\) : undefined,/);
  assert.match(tv, /const plain = syms\.filter\(\(x: string\) => \/\^PERP_\[A-Za-z0-9\]\+_USDC\$\/\.test\(x\)\);/, "only markets the grader reads");
  assert.match(tv, /trades only as a venue market/);
  assert.match(tv, /const symbolListed = !linkVenue && /, "a linked venue market blocks Post even before the market list loads");
});

test("Run this on paper is one link that survives a wallet connect; a read with no paper agent gets no link", () => {
  assert.equal(paperHref("btc_lead_lag"), "/lab?tab=agent&paper=btc_lead_lag");
  assert.equal(parsePaperLink("tab=agent&paper=btc_lead_lag"), "btc_lead_lag");
  assert.equal(paperHref("../x"), null);
  assert.equal(parsePaperLink("paper=BTC%20LEAD"), null);
  // Every registered read can be run on paper as the visitor's OWN run (the Shelf is open, borst 2026-11-22); the reads
  // with no paper agent of their own have no run page, so no link to one: session_momentum ("NY open drive") only.
  for (const r of REGISTERED_READS) assert.ok(shelfConfig({ kind: "read", id: r.axis }), `${r.axis} loads on paper`);
  const noRun = REGISTERED_READS.filter((r) => !paperRun(r.axis, null)).map((r) => r.axis);
  // the wave-1 read's house run was wired by its own signed judgment page's PR, like batch 7's (#583, signed 2026-12-07);
  // relative_reversal (batch 10, 2026-12-18) waited for its own the same way; basis_relative_fade (batch 11, 2026-12-19)
  // waits for its own now
  assert.deepEqual(noRun, ["session_momentum", "basis_relative_fade"], "the reads with no run of their own");
  const prefill = code("../utils/agentPrefill.ts");
  assert.match(prefill, /const href = canRunOnPaper\(axis\) \? paperHref\(axis\) : null;\s*if \(!href\) return false;/);
  const lab = code("../pages/lab/index.tsx");
  assert.match(lab, /if \(!paperAxis \|\| !connected \|\| !canRunOnPaper\(paperAxis\)\) return;\s*runReadOnPaper\(paperAxis, readTitle\(paperAxis\), navigate\);/, "loads once connected");
  assert.match(lab, /Connect a wallet to run \$\{readTitle\(paperAxis\)\} on paper/);
  assert.match(lab, /has no paper agent, so there is nothing to run on paper/);
  const table = code("../pages/proof/ReadTable.tsx");
  assert.match(table, /\{canRunOnPaper\(row\.axis\) && paperHref\(row\.axis\) && <Link to=\{paperHref\(row\.axis\)!\}/);
  assert.match(table, /\{\(paper \|\| paperRun\(row\.axis, null\)\) && <Link to=\{`\/proof\/paper\//, "no run page link for a read without one");
  // The Wire's open-runs card (and its Run this on paper) left 2026-12-10; the drawer's pinned read card carries it now.
  for (const f of ["../components/InspectorSections.tsx", "../pages/proof/PaperRun.tsx"]) assert.match(code(f), /openPaperLink\(/, f);
  assert.doesNotMatch(code("../pages/lab/TheWire.tsx"), /openPaperLink\(/, "no paper card on the Wire");
});
