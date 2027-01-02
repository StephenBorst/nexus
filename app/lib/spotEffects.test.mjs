// Spot's price refresh puts a new `pair` object in state every 25 s. Every read made FOR the pair is keyed on its chain + address,
// so a price tick re-reads nothing (2027-01-02). The keys are taken out of the page and compared the way React compares them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../pages/token/Index.tsx", import.meta.url), "utf8");
const data = readFileSync(new URL("../pages/token/data.ts", import.meta.url), "utf8");

/** The dependency list of the effect that holds `marker`. */
function keyOf(marker) {
  const at = page.indexOf(marker);
  assert.ok(at > 0 && page.indexOf(marker, at + 1) < 0, `one place has: ${marker}`);
  const from = page.lastIndexOf("  useEffect(() => {", at);
  const m = /\n {2}\}, \[([^\]]*)\]\);/.exec(page.slice(at));
  assert.ok(from > 0 && m, marker);
  return m[1];
}
const perpSet = new Set(["ETH"]);
const evaluate = (deps, pair) => new Function("pair", "perpSet", "tf", "activeQuery", "probeUsd", "amount", "side", "wallet", "isPerp", "longChart", `return [${deps}];`)(pair, perpSet, 1, "ETH", 100, "25", "buy", "0x1", true, false);
const changed = (a, b) => a.some((v, i) => !Object.is(v, b[i]));

const pair = { chainId: "base", pairAddress: "0xpool", baseAddress: "0xtoken", baseSymbol: "ETH", priceUsd: 2500 };
const READS = {
  chart: "poolCandles(", tape: "poolTrades(", "price refresh": "searchToken(activeQuery).then(({ best })", "funding read": "nexusSignal(sym)",
  "liquidation map": "chartLiqMap(sym)", "call marks": "chartCallMarks(sym", callers: "fetchSymbolCallers(sym)", "held-token probe": "probeHeldToken(wallet",
  "swap route": "swapQuote(pair, probeUsd)", "best router": "/spot/best?chain=",
};

test("a new pair object for the same chain + pool re-runs none of the page's reads", () => {
  const tick = { ...pair, priceUsd: 2501 };
  for (const [name, marker] of Object.entries(READS)) {
    const deps = keyOf(marker);
    assert.equal(changed(evaluate(deps, pair), evaluate(deps, tick)), false, `${name}: [${deps}]`);
  }
});

test("the check has teeth: keyed on the object it would fail, and a real change of pool or token still re-reads", () => {
  assert.equal(changed(evaluate("pair, tf", pair), evaluate("pair, tf", { ...pair })), true);
  for (const name of ["chart", "tape", "price refresh"]) {
    const deps = keyOf(READS[name]);
    assert.equal(changed(evaluate(deps, pair), evaluate(deps, { ...pair, pairAddress: "0xother" })), true, name);
    assert.equal(changed(evaluate(deps, pair), evaluate(deps, { ...pair, chainId: "arbitrum" })), true, name);
  }
  const other = { chainId: "base", pairAddress: "0xp2", baseAddress: "0xt2", baseSymbol: "SOL", priceUsd: 1 };
  for (const [name, marker] of Object.entries(READS)) assert.equal(changed(evaluate(keyOf(marker), pair), evaluate(keyOf(marker), other)), true, name);
});

test("the price on screen still comes from the refreshed pair, the chart re-reads quietly, and a failed quote is tried again", () => {
  assert.match(page, /if \(alive && best\) setPair\(best\);/);
  assert.match(page, /pollWhileVisible\(\(\) => fetchOnce\(\)\.then\(\(c\) => \{ if \(alive && c\.length\) setCandles\(c\); \}\)/, "no spinner, no blank chart");
  assert.match(page, /pollWhileVisible\(\(\) => \{ if \(!routed\) read\(\); \}, QUOTE_RETRY_MS\)/, "no quote = no in-app Buy");
});

test("Spot pulls the whole feed only for the Public calls tab and the long chart", () => {
  const at = page.indexOf("fetchPublicFeed(), orderlyPerpSet()");
  const effect = page.slice(page.lastIndexOf("  useEffect(() => {", at), at);
  assert.match(effect, /if \(!callsOpen\) return;/);
  assert.match(page, /const callsOpen = tab === "calls";/);
  assert.match(page, /useState<DiscoveryTab>\("gainers"\)/, "the tab isn't the one that opens first");
  assert.equal(page.match(/fetchPublicFeed\(/g).length, 1);
  assert.match(page, /chartCallMarks\(sym, \{ whole: longChart \}\)/);
  assert.match(page, /const longChart = tf >= LONG_TF;/);
  assert.match(page, /useState\(1\); \/\/ index into TIMEFRAMES \(1H default\)/);
  assert.match(data, /whole \? fetchPublicFeed\(\) : fetchRecentCalls\(\)/);
});
