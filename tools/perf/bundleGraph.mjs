// The build's chunk graph, written next to (never inside) the deployed folder: build/bundle-graph.json.
// Read by tools/perf/bundleBudget.mjs to work out, per route, the JavaScript a cold load must download before the route
// can draw. vite.config.ts calls `bundleGraphPlugin()`; the shaping below is pure so it is tested without a build.
import fs from "node:fs";
import path from "node:path";

/** A module id → "app/…" for our source, the package name for node_modules, "(virtual)" for rollup helpers. */
export function moduleOwner(id, root) {
  const clean = String(id).replace(/\?.*$/, "");
  if (clean.startsWith("\0")) return { pkg: "(virtual)" };
  const nm = clean.lastIndexOf("/node_modules/");
  if (nm >= 0) {
    const rest = clean.slice(nm + "/node_modules/".length).split("/");
    return { pkg: rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0] };
  }
  const rel = path.relative(root, clean).split(path.sep).join("/");
  return { pkg: "(app)", src: rel };
}

/**
 * Rollup's output bundle → { chunks: { [fileName]: { entry, imports, dynamicImports, src, pkgs } } }.
 * `src` = our own source files in the chunk (how a route finds its chunk), `pkgs` = rendered (pre-minify) bytes per
 * package (only used to split a chunk's measured size between packages in the breakdown).
 */
export function shapeGraph(bundle, root) {
  const chunks = {};
  for (const out of Object.values(bundle)) {
    if (out.type !== "chunk") continue;
    const src = [];
    const pkgs = {};
    for (const [id, m] of Object.entries(out.modules || {})) {
      const o = moduleOwner(id, root);
      if (o.src) src.push(o.src);
      pkgs[o.pkg] = (pkgs[o.pkg] || 0) + (m.renderedLength || 0);
    }
    chunks[out.fileName] = {
      entry: !!out.isEntry,
      imports: [...(out.imports || [])].sort(),
      dynamicImports: [...(out.dynamicImports || [])].sort(),
      src: src.sort(),
      pkgs,
    };
  }
  return { v: 1, chunks };
}

export const GRAPH_FILE = "bundle-graph.json";

/**
 * Vite plugin (build only): writes build/bundle-graph.json beside build/client, so it is never deployed.
 * @returns {import("vite").Plugin}
 */
export function bundleGraphPlugin() {
  let outDir = "build/client";
  let root = process.cwd();
  let graph = null;
  return {
    name: "nexus-bundle-graph",
    apply: "build",
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); root = c.root; },
    generateBundle(_opts, bundle) { graph = shapeGraph(bundle, root); },
    writeBundle() {
      if (!graph) return;
      fs.writeFileSync(path.resolve(outDir, "..", GRAPH_FILE), JSON.stringify(graph));
    },
  };
}
