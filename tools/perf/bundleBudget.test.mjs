// tools/perf/bundleBudget.mjs + bundleGraph.mjs on a made-up chunk graph (no build needed), plus the lazy boundary
// the budget relies on: each budgeted route's modules are lazy() in app/main.tsx, never imported statically.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  ROUTES, TOLERANCE, BUDGET_FILE, staticClosure, chunkOf, entryFiles, routeFiles, measure, checkBudget, breakdown,
} from "./bundleBudget.mjs";
import { moduleOwner, shapeGraph } from "./bundleGraph.mjs";

const chunk = (o) => ({ entry: false, imports: [], dynamicImports: [], src: [], pkgs: {}, ...o });
const GRAPH = {
  v: 1,
  chunks: {
    "index.js": chunk({ entry: true, imports: ["vendor.js"], dynamicImports: ["lab.js", "labTab.js", "wallet.js"], src: ["app/main.tsx"], pkgs: { "(app)": 100 } }),
    "vendor.js": chunk({ src: [], pkgs: { react: 300, "@orderly.network/hooks": 700 } }),
    "lab.js": chunk({ imports: ["shared.js"], dynamicImports: ["labTab.js"], src: ["app/pages/lab/Layout.tsx", "app/pages/lab/index.tsx"], pkgs: { "(app)": 50 } }),
    "shared.js": chunk({ src: ["app/lib/x.mjs"], pkgs: { "(app)": 10 } }),
    "labTab.js": chunk({ src: ["app/pages/lab/ThesisView.tsx"], pkgs: { "(app)": 999 } }),
    "wallet.js": chunk({ src: [], pkgs: { "@privy-io/react-auth": 9999 } }),
  },
};
const SIZES = { "index.js": [1000, 300], "vendor.js": [10000, 3000], "lab.js": [500, 150], "shared.js": [100, 40], "labTab.js": [7000, 2000], "wallet.js": [90000, 30000] };
const sizeOf = (f) => ({ raw: SIZES[f][0], gzip: SIZES[f][1] });
const LAB = { "/lab": ["app/pages/lab/Layout.tsx", "app/pages/lab/index.tsx"] };

test("static closure follows imports only, never dynamic imports", () => {
  assert.deepEqual([...staticClosure(GRAPH, ["index.js"])].sort(), ["index.js", "vendor.js"]);
  assert.throws(() => staticClosure({ chunks: { "a.js": chunk({ imports: ["gone.js"] }) } }, ["a.js"]), /missing from the graph/);
});

test("a route = entry closure + its lazy modules' closure; lazy-only tabs and the wallet are not counted", () => {
  assert.deepEqual([...routeFiles(GRAPH, "/lab", LAB)].sort(), ["index.js", "lab.js", "shared.js", "vendor.js"]);
  const m = measure(GRAPH, sizeOf, LAB)["/lab"];
  assert.deepEqual(m, { raw: 11600, gzip: 3490, files: 4 });
});

test("a module merged into another chunk is still found; a moved module fails loudly", () => {
  assert.equal(chunkOf(GRAPH, "app/pages/lab/index.tsx"), "lab.js");
  assert.throws(() => chunkOf(GRAPH, "app/pages/nope.tsx"), /in no chunk/);
  assert.throws(() => entryFiles({ chunks: { "a.js": chunk({}) } }), /no entry/);
  assert.throws(() => routeFiles(GRAPH, "/nope", LAB), /unknown route/);
});

test("budget: within tolerance OK, over fails, shrink passes and is flagged, missing baselines are named", () => {
  const base = { routes: { "/lab": { raw: 1_000_000, gzip: 300_000 } } };
  const tol = { pct: 1.5, minGzip: 4096, minRaw: 16384 };
  // gzip allowance = max(4500, 4096) = 4500
  assert.equal(checkBudget({ "/lab": { raw: 1_000_000, gzip: 304_500 } }, base, tol).ok, true);
  const over = checkBudget({ "/lab": { raw: 1_000_000, gzip: 304_501 } }, base, tol);
  assert.equal(over.ok, false);
  assert.equal(over.rows[0].status, "OVER");
  // raw alone over also fails (allowance max(15000, 16384) = 16384)
  assert.equal(checkBudget({ "/lab": { raw: 1_016_385, gzip: 300_000 } }, base, tol).rows[0].status, "OVER");
  const shrunk = checkBudget({ "/lab": { raw: 900_000, gzip: 250_000 } }, base, tol);
  assert.equal(shrunk.ok, true);
  assert.equal(shrunk.rows[0].status, "SHRUNK");
  // the byte floor applies to small routes
  assert.equal(checkBudget({ "/lab": { raw: 10_000, gzip: 5_000 } }, { routes: { "/lab": { raw: 10, gzip: 1 } } }, tol).ok, false);
  assert.equal(checkBudget({ "/lab": { raw: 10_000, gzip: 4_000 } }, { routes: { "/lab": { raw: 1, gzip: 1 } } }, { ...tol, minRaw: 20_000 }).ok, true);
  const none = checkBudget({ "/lab": { raw: 1, gzip: 1 } }, null, tol);
  assert.equal(none.ok, false);
  assert.equal(none.rows[0].status, "NO_BASELINE");
  const stale = checkBudget({}, base, tol);
  assert.equal(stale.ok, false);
  assert.equal(stale.rows[0].status, "STALE_BASELINE");
});

test("breakdown splits each chunk's size by package share and sums to the route total", () => {
  const files = routeFiles(GRAPH, "/lab", LAB);
  const rows = breakdown(GRAPH, files, sizeOf);
  assert.equal(rows[0].pkg, "@orderly.network/hooks");
  assert.equal(rows[0].gzip, 2100);
  assert.equal(rows.reduce((a, r) => a + r.gzip, 0), 3490);
  assert.ok(!rows.some((r) => r.pkg === "@privy-io/react-auth"));
});

test("moduleOwner + shapeGraph: packages by name (scoped too), our files relative, helpers virtual", () => {
  const root = "/repo";
  assert.deepEqual(moduleOwner("/repo/node_modules/@orderly.network/ui/dist/index.mjs", root), { pkg: "@orderly.network/ui" });
  assert.deepEqual(moduleOwner("/repo/node_modules/.store/x/node_modules/react/index.js?commonjs", root), { pkg: "react" });
  assert.deepEqual(moduleOwner("/repo/app/pages/lab/index.tsx", root), { pkg: "(app)", src: "app/pages/lab/index.tsx" });
  assert.deepEqual(moduleOwner("\0commonjsHelpers.js", root), { pkg: "(virtual)" });
  const g = shapeGraph({
    "a.js": { type: "chunk", fileName: "a.js", isEntry: true, imports: ["b.js"], dynamicImports: [], modules: {
      "/repo/app/main.tsx": { renderedLength: 10 }, "/repo/node_modules/react/index.js": { renderedLength: 20 },
    } },
    "b.js": { type: "chunk", fileName: "b.js", isEntry: false, imports: [], dynamicImports: [], modules: {} },
    "a.css": { type: "asset", fileName: "a.css" },
  }, root);
  assert.deepEqual(Object.keys(g.chunks).sort(), ["a.js", "b.js"]);
  assert.deepEqual(g.chunks["a.js"], { entry: true, imports: ["b.js"], dynamicImports: [], src: ["app/main.tsx"], pkgs: { "(app)": 10, react: 20 } });
});

test("lazy boundary: every budgeted route module exists and is loaded with import() in app/main.tsx or the Trade views, never statically", () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
  // the Trade views are named from their own folder ("./ProView"); main.tsx spreads their loaders into its own
  const main = read("app/main.tsx") + read("app/pages/perp/views.ts").replaceAll('import("./', 'import("./pages/perp/') + read("app/pages/perp/Symbol.tsx").replaceAll('from "./', 'from "./pages/perp/');
  for (const [route, mods] of Object.entries(ROUTES)) {
    for (const m of mods) {
      assert.ok(existsSync(new URL(`../../${m}`, import.meta.url)), `${route}: ${m} exists`);
      const spec = "./" + m.replace(/^app\//, "").replace(/\.tsx?$/, "").replace(/\/index$/, "");
      const esc = spec.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      assert.match(main, new RegExp(`import\\(['"]${esc}['"]\\)`), `${route}: ${spec} is loaded with import()`);
      assert.doesNotMatch(main, new RegExp(`from ['"]${esc}['"]`), `${route}: ${spec} is not imported statically`);
    }
  }
});

test("the stored baseline covers exactly the budgeted routes, and the tolerance stays tight", () => {
  const b = JSON.parse(readFileSync(BUDGET_FILE, "utf8"));
  assert.deepEqual(Object.keys(b.routes).sort(), Object.keys(ROUTES).sort());
  for (const v of Object.values(b.routes)) assert.ok(v.raw > v.gzip && v.gzip > 0);
  // the working room on each route, in gzip bytes: about 5 to 8 KB, never the 16 to 20 KB that 1.5 % gave
  for (const [route, v] of Object.entries(b.routes)) {
    const room = checkBudget({ [route]: v }, { routes: { [route]: v } }).rows[0].gzMax - v.gzip;
    assert.ok(room >= TOLERANCE.minGzip && room <= 8.5 * 1024, `${route}: ${room} bytes of room`);
  }
  assert.ok(TOLERANCE.minGzip <= 8 * 1024);
});
