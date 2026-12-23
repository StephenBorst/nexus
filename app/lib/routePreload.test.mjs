import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeChunksFor, shareLoad, PRELOAD_KEYS } from "./routePreload.mjs";

const main = readFileSync(new URL("../main.tsx", import.meta.url), "utf8");

test("cold landings preload the route's own chunks", () => {
  assert.deepEqual(routeChunksFor("/"), ["index", "perpLayout", "perpSymbol", "perpPro"]);
  assert.deepEqual(routeChunksFor("/perp"), ["perpLayout", "perpIndex"]);
  assert.deepEqual(routeChunksFor("/perp/PERP_BTC_USDC"), ["perpLayout", "perpSymbol", "perpPro"]);
  // a device that picked Simple never downloads Orderly's trading page, and the other way round
  assert.deepEqual(routeChunksFor("/perp/PERP_BTC_USDC", "/", "simple"), ["perpLayout", "perpSymbol", "perpSimple"]);
  assert.deepEqual(routeChunksFor("/", "/", "simple"), ["index", "perpLayout", "perpSymbol", "perpSimple"]);
  assert.deepEqual(routeChunksFor("/lab"), ["labLayout", "lab"]);
  assert.deepEqual(routeChunksFor("/lab/"), ["labLayout", "lab"]);
  assert.deepEqual(routeChunksFor("/proof"), ["proofLayout", "proof"]);
  assert.deepEqual(routeChunksFor("/proof/paper/btc_lead_lag"), ["proofLayout", "paperRun"]);
  assert.deepEqual(routeChunksFor("/proof/paper/btc_lead_lag/autopsy"), ["proofLayout", "autopsy"]);
  assert.deepEqual(routeChunksFor("/proof/timeline"), ["proofLayout", "timeline"]);
  assert.deepEqual(routeChunksFor("/proof/graveyard"), ["proofLayout", "graveyard"]);
  assert.deepEqual(routeChunksFor("/proof/studies"), ["proofLayout", "studies"]);
  assert.deepEqual(routeChunksFor("/token"), ["tokenLayout", "token"]);
  assert.deepEqual(routeChunksFor("/token/pepe"), ["tokenLayout", "token"]);
});

test("paths the router doesn't render from these routes preload nothing", () => {
  for (const p of ["/feed", "/intel", "/proof/nope/deeper", "/lab/x", "/token/a/b", "/nope", "/proof/paper"]) {
    assert.deepEqual(routeChunksFor(p), [], p);
  }
});

test("the base path is stripped", () => {
  assert.deepEqual(routeChunksFor("/app/lab", "/app/"), ["labLayout", "lab"]);
  assert.deepEqual(routeChunksFor("/app", "/app/"), ["index", "perpLayout", "perpSymbol", "perpPro"]);
  assert.deepEqual(routeChunksFor("/application/lab", "/app/"), []);
});

test("every key the mapping can return is a loader in main.tsx, used by lazy() AND the boot preload", () => {
  // the Trade page's two views keep their loaders beside them (pages/perp/views.ts); main.tsx spreads them into its own
  const views = readFileSync(new URL("../pages/perp/views.ts", import.meta.url), "utf8"), keysIn = (s) => [...s.matchAll(/^\s{2}(\w+): shareLoad\(\(\) => import\(/gm)].map((m) => m[1]);
  assert.match(main, /^\s{2}\.\.\.TRADE_VIEW_LOADERS,/m);
  const keys = [...keysIn(main), ...keysIn(views)];
  assert.deepEqual([...keys].sort(), [...PRELOAD_KEYS].sort());
  for (const k of PRELOAD_KEYS) assert.match(main + views, new RegExp(`lazy\\((ROUTE|TRADE_VIEW)_LOADERS\\.${k}\\)`), k);
  assert.match(main, /for \(const key of routeChunksFor\(window\.location\.pathname, basePath, readTradeMode\(\)\)\)/);
  // The preload starts after config.js is in, so no page module evaluates without the runtime config.
  assert.ok(main.indexOf("routeChunksFor(window.location") > main.indexOf("loadRuntimeConfig().then("));
});

test("shareLoad: one download for every caller", async () => {
  let n = 0;
  const load = shareLoad(async () => { n++; return { default: "Page" }; });
  const [a, b] = await Promise.all([load(), load()]);
  assert.equal(n, 1);
  assert.equal(a, b);
});

test("shareLoad: a failed load is not kept, so the route's own lazy() retries fresh", async () => {
  let n = 0;
  const load = shareLoad(async () => { n++; if (n === 1) throw new Error("blip"); return { default: "Page" }; });
  await assert.rejects(load(), /blip/);
  assert.deepEqual(await load(), { default: "Page" });
  assert.equal(n, 2);
});
