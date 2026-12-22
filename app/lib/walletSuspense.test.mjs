// The freeze fix (2026-12-22): a late page chunk must suspend INSIDE the wallet providers. The browser proof is
// tools/viewport/lateChunk.mjs (built app, 360px workflow); this pins the boundary, that test's rules and its CI step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { LATE_ROUTES, MAX_WALLET_CALLS, chunkOf, lateVerdict } from "../../tools/viewport/lateChunk.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the app's children sit in their own Suspense inside OrderlyAppProvider", () => {
  const src = read("app/components/orderlyProvider/index.tsx");
  const inner = src.slice(src.indexOf("<OrderlyAppProvider"), src.indexOf("</OrderlyAppProvider>"));
  assert.match(inner, /<Suspense fallback=\{<LoadingSpinner \/>\}>\{props\.children\}<\/Suspense>\s*$/);
  assert.equal(src.split("{props.children}").length, 2, "rendered once, only there");
  assert.match(src.slice(src.indexOf("</OrderlyAppProvider>")), /<Suspense fallback=\{<LoadingSpinner \/>\}>\s*\{walletConnector\}/, "the wallet chunk keeps its own, outer one");
});

test("a run passes only when it held a chunk, asked a wallet, drew and stayed responsive", () => {
  const good = { held: true, frozen: false, drawn: true, walletCalls: 6 };
  assert.deepEqual(lateVerdict(good), []);
  assert.match(lateVerdict({ ...good, frozen: true })[0], /frozen/);
  assert.match(lateVerdict({ ...good, drawn: false })[0], /never drew/);
  assert.match(lateVerdict({ ...good, walletCalls: MAX_WALLET_CALLS + 1 })[0], /being rebuilt/);
  assert.match(lateVerdict({ ...good, walletCalls: 0 })[0], /no connected wallet was tested/);
  assert.match(lateVerdict({ ...good, held: false })[0], /nothing was tested/);
});

test("it holds back real page files, by the build's own graph, and CI runs it", () => {
  for (const f of Object.values(LATE_ROUTES)) assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), f);
  assert.equal(chunkOf({ chunks: { "assets/a.js": { src: ["x"] }, "assets/b.js": { src: ["y"] } } }, "y"), "/assets/b.js");
  assert.equal(chunkOf({ chunks: {} }, "y"), null);
  assert.match(read(".github/workflows/viewport-360.yml"), /node tools\/viewport\/lateChunk\.mjs/);
});
