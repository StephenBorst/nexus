// Per-route cold-load JS budget (borst 2026-12-18). For each route below: the JavaScript a cold load must download
// before that route can draw = the entry chunk + everything it imports statically + the route's own lazy chunks
// (layout + page) + everything THEY import statically. Lazy-only code (Lab tabs, the wallet stack, the copilot, the
// coin drawer) isn't counted, because nothing waits for it to draw. Sizes = the built files' raw bytes and gzip
// (level 9), read from build/client. The graph comes from build/bundle-graph.json (tools/perf/bundleGraph.mjs).
//
//   yarn build && node tools/perf/bundleBudget.mjs              # check against tools/perf/bundleBudget.json
//   node tools/perf/bundleBudget.mjs --write                    # take the current build as the new baseline, on purpose
//   node tools/perf/bundleBudget.mjs --write --room 20          # the same, plus 20 KB gzip a route on top of the tolerance
//   node tools/perf/bundleBudget.mjs --breakdown /lab           # what /lab pays for, by package (estimate)
//
// A route fails when it grows past its baseline by more than the tolerance (the larger of a % and a byte floor), on
// raw OR gzip. Shrinking never fails; it says so and suggests --write so the win is locked in.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GRAPH_FILE } from "./bundleGraph.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const BUDGET_FILE = join(ROOT, "tools/perf/bundleBudget.json");
export const BUILD_DIR = join(ROOT, "build");

/** Route → the source modules its lazy() loaders import (layout first, then the page, then its view). */
export const ROUTES = {
  "/lab": ["app/pages/lab/Layout.tsx", "app/pages/lab/index.tsx"],
  "/proof": ["app/pages/proof/Layout.tsx", "app/pages/proof/index.tsx"],
  "/intel": ["app/pages/intel/Layout.tsx", "app/pages/intel/index.tsx"],
  // Trade opens on one of two views (app/pages/perp/views.ts): Simple is the default and never downloads Pro.
  "/perp": ["app/pages/perp/Layout.tsx", "app/pages/perp/Symbol.tsx", "app/pages/perp/SimpleView.tsx"],
  "/perp pro": ["app/pages/perp/Layout.tsx", "app/pages/perp/Symbol.tsx", "app/pages/perp/ProView.tsx"],
  // Spot, Arena and Feed joined 2026-12-23 (pass 4): shared links land on them cold, so their
  // first-load JS gets the same budget as Lab/Proof/Trade instead of growing unwatched.
  "/token": ["app/pages/token/Layout.tsx", "app/pages/token/Index.tsx"],
  "/arena": ["app/pages/arena/Layout.tsx", "app/pages/arena/index.tsx"],
  "/feed": ["app/pages/feed/Layout.tsx", "app/pages/feed/index.tsx"],
};

/**
 * Growth allowed before a route fails: the larger of `pct` % of the baseline and the byte floor. 0.6 % = 6 to 8 KB gzip a
 * route (borst 2026-12-22; 1.5 % let 16 to 20 KB through). The same source builds two ways, ~2 KB gzip apart on /perp pro
 * (a shared chunk lands on one side or the other), so a baseline is the LARGER of its builds: --write takes only the one
 * on disk, compare it with the PR check's numbers before committing it.
 */
export const TOLERANCE = { pct: 0.6, minGzip: 4 * 1024, minRaw: 16 * 1024 };

/** Every file reachable from `start` through static imports (dynamic imports are not followed). */
export function staticClosure(graph, start) {
  const seen = new Set();
  const stack = [...start];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    const c = graph.chunks[f];
    if (!c) throw new Error(`bundleBudget: chunk ${f} is imported but missing from the graph`);
    seen.add(f);
    for (const d of c.imports) stack.push(d);
  }
  return seen;
}

/** The chunk that holds a source module (its own chunk, or one it was merged into). */
export function chunkOf(graph, src) {
  const hits = Object.entries(graph.chunks).filter(([, c]) => c.src.includes(src)).map(([f]) => f);
  if (!hits.length) throw new Error(`bundleBudget: ${src} is in no chunk (renamed or moved? update ROUTES)`);
  return hits.sort()[0];
}

export function entryFiles(graph) {
  const e = Object.entries(graph.chunks).filter(([, c]) => c.entry).map(([f]) => f).sort();
  if (!e.length) throw new Error("bundleBudget: the graph has no entry chunk");
  return e;
}

/** The files a cold load of `route` downloads before it draws. */
export function routeFiles(graph, route, routes = ROUTES) {
  const mods = routes[route];
  if (!mods) throw new Error(`bundleBudget: unknown route ${route}`);
  return staticClosure(graph, [...entryFiles(graph), ...mods.map((m) => chunkOf(graph, m))]);
}

/** { raw, gzip, files } for each route, sizes from `sizeOf(file) → { raw, gzip }`. */
export function measure(graph, sizeOf, routes = ROUTES) {
  const out = {};
  for (const route of Object.keys(routes)) {
    const files = [...routeFiles(graph, route, routes)].sort();
    let raw = 0, gzip = 0;
    for (const f of files) { const s = sizeOf(f); raw += s.raw; gzip += s.gzip; }
    out[route] = { raw, gzip, files: files.length };
  }
  return out;
}

const allowed = (base, pct, min) => Math.max(Math.round((base * pct) / 100), min);

/** Compare a measurement with the stored baseline. Returns { ok, rows } (one row per route, in ROUTES order). */
export function checkBudget(measured, budget, tol = TOLERANCE) {
  const rows = [];
  for (const route of Object.keys(measured)) {
    const m = measured[route];
    const b = budget?.routes?.[route];
    if (!b) { rows.push({ route, status: "NO_BASELINE", m }); continue; }
    const rawMax = b.raw + allowed(b.raw, tol.pct, tol.minRaw);
    const gzMax = b.gzip + allowed(b.gzip, tol.pct, tol.minGzip);
    const over = m.raw > rawMax || m.gzip > gzMax;
    const under = m.raw < b.raw - allowed(b.raw, tol.pct, tol.minRaw) || m.gzip < b.gzip - allowed(b.gzip, tol.pct, tol.minGzip);
    rows.push({ route, status: over ? "OVER" : under ? "SHRUNK" : "OK", m, b, rawMax, gzMax });
  }
  for (const route of Object.keys(budget?.routes || {})) {
    if (!(route in measured)) rows.push({ route, status: "STALE_BASELINE" });
  }
  return { ok: rows.every((r) => r.status === "OK" || r.status === "SHRUNK"), rows };
}

/**
 * Package breakdown of a route's files: each chunk's gzip split between its packages by their share of the chunk's
 * rendered (pre-minify) bytes. An estimate, labelled so; the route total is exact.
 */
export function breakdown(graph, files, sizeOf) {
  const byPkg = {};
  for (const f of files) {
    const c = graph.chunks[f];
    const total = Object.values(c.pkgs).reduce((a, b) => a + b, 0);
    const s = sizeOf(f);
    for (const [pkg, len] of Object.entries(c.pkgs)) {
      const share = total ? len / total : 0;
      const row = (byPkg[pkg] ||= { raw: 0, gzip: 0 });
      row.raw += s.raw * share;
      row.gzip += s.gzip * share;
    }
  }
  return Object.entries(byPkg)
    .map(([pkg, v]) => ({ pkg, raw: Math.round(v.raw), gzip: Math.round(v.gzip) }))
    .sort((a, b) => b.gzip - a.gzip);
}

export const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

function fileSizer(clientDir) {
  const cache = new Map();
  return (f) => {
    if (!cache.has(f)) {
      const buf = readFileSync(join(clientDir, f));
      cache.set(f, { raw: buf.length, gzip: gzipSync(buf, { level: 9 }).length });
    }
    return cache.get(f);
  };
}

export function loadBuild(buildDir = BUILD_DIR) {
  const gp = join(buildDir, GRAPH_FILE);
  if (!existsSync(gp)) throw new Error(`bundleBudget: ${gp} not found; run \`yarn build\` first`);
  return { graph: JSON.parse(readFileSync(gp, "utf8")), sizeOf: fileSizer(join(buildDir, "client")) };
}

function main(argv) {
  const { graph, sizeOf } = loadBuild();
  const bi = argv.indexOf("--breakdown");
  if (bi >= 0) {
    const route = argv[bi + 1] || "/lab";
    const files = routeFiles(graph, route);
    const rows = breakdown(graph, files, sizeOf);
    const tot = measure(graph, sizeOf, { [route]: ROUTES[route] })[route];
    console.log(`${route}: ${kb(tot.raw)} raw · ${kb(tot.gzip)} gzip · ${tot.files} files (package split is an estimate)`);
    for (const r of rows.slice(0, Number(argv[bi + 2]) || 40)) console.log(`  ${kb(r.gzip).padStart(10)} gz  ${kb(r.raw).padStart(10)} raw  ${r.pkg}`);
    return 0;
  }
  const measured = measure(graph, sizeOf);
  if (argv.includes("--write")) {
    // Room after a big trim (borst 2026-12-25: "comfortable headroom"): the limit still comes down, the next features fit under it.
    const ri = argv.indexOf("--room"), room = ri >= 0 ? Number(argv[ri + 1]) * 1024 : 0;
    if (!(room >= 0 && room <= 32 * 1024)) throw new Error("bundleBudget: --room takes 0 to 32 (KB gzip)");
    const routes = Object.fromEntries(Object.entries(measured).map(([r, m]) => [r, { raw: Math.round(m.raw + (room * m.raw) / m.gzip), gzip: m.gzip + room }]));
    writeFileSync(BUDGET_FILE, JSON.stringify({ note: "Baseline for tools/perf/bundleBudget.mjs. Rewrite on purpose with --write.", routes }, null, 2) + "\n");
    console.log(`bundleBudget: baseline written (${BUDGET_FILE})`);
    for (const [r, m] of Object.entries(measured)) console.log(`  ${r.padEnd(12)} ${kb(m.raw).padStart(10)} raw  ${kb(m.gzip).padStart(10)} gzip  ${m.files} files`);
    return 0;
  }
  const budget = existsSync(BUDGET_FILE) ? JSON.parse(readFileSync(BUDGET_FILE, "utf8")) : null;
  const { ok, rows } = checkBudget(measured, budget);
  for (const r of rows) {
    if (!r.m) { console.log(`  ${r.route.padEnd(12)} ${r.status} (in the baseline, not measured: drop it with --write)`); continue; }
    const delta = r.b ? `  (${r.m.gzip >= r.b.gzip ? "+" : "−"}${kb(Math.abs(r.m.gzip - r.b.gzip))} gzip vs baseline, max ${kb(r.gzMax)})` : "";
    console.log(`  ${r.route.padEnd(12)} ${kb(r.m.raw).padStart(10)} raw  ${kb(r.m.gzip).padStart(10)} gzip  ${r.status}${delta}  (${r.m.raw} / ${r.m.gzip} bytes)`);
  }
  if (rows.some((r) => r.status === "SHRUNK")) console.log("bundleBudget: a route shrank. Lock the win in: node tools/perf/bundleBudget.mjs --write");
  if (!ok) {
    console.error("bundleBudget: FAIL. A route's cold-load JS grew past its budget. See what it pays for with --breakdown <route>;");
    console.error("if the growth is intended, rewrite the baseline on purpose: node tools/perf/bundleBudget.mjs --write");
    return 1;
  }
  console.log("bundleBudget: OK");
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
