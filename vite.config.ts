import { defineConfig, Plugin, type Rollup } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { cjsInterop } from "vite-plugin-cjs-interop";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { isOrderlyHooksDist, patchAmplitudeInit, AUTOCAPTURE_IMPORTER } from "./tools/amplitudeOptOut.mjs";
import { bundleGraphPlugin } from "./tools/perf/bundleGraph.mjs";

function loadConfigTitle(): string {
  try {
    const configPath = path.join(__dirname, "public/config.js");
    if (!fs.existsSync(configPath)) {
      return "Orderly Network";
    }

    const configText = fs.readFileSync(configPath, "utf-8");
    const jsonText = configText
      .replace(/window\.__RUNTIME_CONFIG__\s*=\s*/, "")
      .replace(/;$/, "")
      .trim();

    const config = JSON.parse(jsonText);
    return config.VITE_ORDERLY_BROKER_NAME || "Orderly Network";
  } catch (error) {
    console.warn("Failed to load title from config.js:", error);
    return "Orderly Network";
  }
}

// public/404.html for Cloudflare Pages: an unmatched path is served this file WITH a 404 status
// (Search Console flagged 200 app shells as Soft 404s). It's the built index.html, so the app
// still boots and shows its own "Not found" screen. Real routes are 200-rewritten in
// public/_redirects (checked against app/main.tsx by app/lib/appRoutes.test.mjs). Build only.
function notFoundPage(): Plugin {
  let outDir = "build/client";
  return {
    name: "nexus-404-page",
    apply: "build",
    configResolved(c) { outDir = c.build.outDir; },
    writeBundle() {
      const index = path.resolve(outDir, "index.html");
      if (!fs.existsSync(index)) throw new Error("notFoundPage: build has no index.html");
      fs.copyFileSync(index, path.resolve(outDir, "404.html"));
    },
  };
}

function htmlTitlePlugin(): Plugin {
  const title = loadConfigTitle();
  console.log(`Using title from config.js: ${title}`);

  return {
    name: "html-title-transform",
    transformIndexHtml(html) {
      // Only sync the <title> from config.js. OG/Twitter meta is
      // authoritative in index.html (embed-mini.png) — do NOT
      // inject a second og:image/twitter:image here or crawlers get two
      // conflicting cards (this used to point at the stale preview.png).
      return html.replace(/<title>.*?<\/title>/, `<title>${title}</title>`);
    },
  };
}

// One long-lived "vendor" chunk for every library the ENTRY loads up front. Hashed files are
// cached forever (public/_headers), so a deploy that only touches app code re-downloads the
// small app chunk, not the ~3 MB SDK tree. Only modules STATICALLY reachable from the entry
// qualify: a catch-all node_modules rule would drag lazy-only packages (WooFi, XMTP, …) into
// the first load. Rollup's virtual helpers (\0commonjsHelpers, the preload helper) ride
// along so the vendor chunk never imports back from app code (no chunk cycle).
export function vendorChunk(): Rollup.ManualChunksOption {
  let fromEntry: Set<string> | null = null;
  return (id, { getModuleIds, getModuleInfo }) => {
    if (!fromEntry) {
      fromEntry = new Set();
      const stack = [...getModuleIds()].filter((m) => getModuleInfo(m)?.isEntry);
      while (stack.length) {
        const m = stack.pop() as string;
        if (fromEntry.has(m)) continue;
        fromEntry.add(m);
        for (const dep of getModuleInfo(m)?.importedIds ?? []) stack.push(dep);
      }
    }
    if (fromEntry.has(id) && (id.includes("/node_modules/") || id.startsWith("\0"))) return "vendor";
    return undefined;
  };
}

// First-load trims (2026-10-11). Two libraries the SDK loads up front ship far more than it uses:
// - Node `crypto`: three first-load modules import it for one SHA-256 hash (and brorand for random
//   bytes it never asks for in a browser), which pulled all of crypto-browserify (~1 MB raw) into
//   the first download. They get app/lib/nodeCryptoLite.mjs (tested against node:crypto); every
//   other importer, all in lazy wallet chunks, keeps the full polyfill.
// - lodash: Orderly's hooks import only `debounce` (and its wallet connector `merge`), but lodash is
//   CommonJS, so the whole library (~565 KB raw) shipped. Those two ESM importers get lodash-es,
//   which tree-shakes to the functions they name.
// - Amplitude's click-capture plugin (2026-10-23): imported up front, never built (see AUTOCAPTURE_IMPORTERS).
// - jsqr (2026-12-18, ~44 KB gzip on every route): ui-scaffold's QR decoder for the link-device camera dialog. It
//   gets app/lib/jsqrLazy.mjs, which loads the real decoder on the dialog's first frame (see JSQR_LAZY_IMPORTERS).
// - Orderly's Solana stack (2026-12-18, ~125 KB gzip on every route): hooks build a DefaultSolanaWalletAdapter at
//   startup and core imports web3.js's PublicKey for one byte conversion. Hooks get a stand-in that loads the real
//   adapter when a Solana wallet connects (app/lib/solanaAdapterLazy.mjs), core a 32-byte base58 PublicKey
//   (app/lib/solanaPublicKeyLite.mjs). See SOLANA_ADAPTER_LAZY_IMPORTERS / SOLANA_PUBKEY_LITE_IMPORTERS.
// All are allowlists by importer path: a new SDK version that imports more needs a look here.
export const LITE_CRYPTO_IMPORTERS = [
  /node_modules\/@layerzerolabs\/lz-solana-sdk-v2\/dist\/index\.mjs$/,
  /node_modules\/@solana\/spl-type-length-value\/lib\/esm\/splDiscriminate\.js$/,
  /node_modules\/brorand\/index\.js$/,
];
// Amplitude's browser client imports its click-capture plugin up front but only builds it when
// `autocapture` asks for element interactions, which Orderly never sets: it gets a no-op stand-in.
// The TOP-LEVEL copy only (AUTOCAPTURE_IMPORTER, tools/amplitudeOptOut.mjs): WooFi's lazy widget
// bundles a newer Amplitude that imports more from the plugin and may use it.
export const AUTOCAPTURE_IMPORTERS = [AUTOCAPTURE_IMPORTER];
export const LODASH_ES_IMPORTERS = [
  /node_modules\/@orderly\.network\/hooks\/dist\/index\.mjs$/,
  /node_modules\/@orderly\.network\/wallet-connector\/dist\/index\.mjs$/,
];
// Only ui-scaffold's copy: the stand-in itself imports "jsqr" and must reach the real package.
export const JSQR_LAZY_IMPORTERS = [
  /node_modules\/@orderly\.network\/ui-scaffold\/dist\/index\.mjs$/,
];
// Only hooks' copy: the stand-in imports the real package and must reach it.
export const SOLANA_ADAPTER_LAZY_IMPORTERS = [
  /node_modules\/@orderly\.network\/hooks\/dist\/index\.mjs$/,
];
// Only core's copy: it uses PublicKey for nothing but `new PublicKey(address).toBytes()`.
export const SOLANA_PUBKEY_LITE_IMPORTERS = [
  /node_modules\/@orderly\.network\/core\/dist\/index\.mjs$/,
];
const isNodeCrypto = (s: string) => s === "crypto" || s === "node:crypto" || /crypto-browserify(\/index\.js)?$/.test(s);
export function firstLoadTrims(): Plugin {
  const lite = fileURLToPath(new URL("./app/lib/nodeCryptoLite.mjs", import.meta.url));
  const autocaptureOff = fileURLToPath(new URL("./app/lib/amplitudeAutocaptureOff.mjs", import.meta.url));
  const jsqrLazy = fileURLToPath(new URL("./app/lib/jsqrLazy.mjs", import.meta.url));
  const solanaAdapterLazy = fileURLToPath(new URL("./app/lib/solanaAdapterLazy.browser.mjs", import.meta.url));
  const solanaPubkeyLite = fileURLToPath(new URL("./app/lib/solanaPublicKeyLite.mjs", import.meta.url));
  return {
    name: "nexus-first-load-trims",
    enforce: "pre",
    apply: "build",
    async resolveId(source, importer) {
      if (!importer) return null;
      const from = importer.split("?")[0];
      if (isNodeCrypto(source) && LITE_CRYPTO_IMPORTERS.some((r) => r.test(from))) return lite;
      if (source === "@amplitude/plugin-autocapture-browser" && AUTOCAPTURE_IMPORTERS.some((r) => r.test(from))) return autocaptureOff;
      if (source === "jsqr" && JSQR_LAZY_IMPORTERS.some((r) => r.test(from))) return jsqrLazy;
      if (source === "@orderly.network/default-solana-adapter" && SOLANA_ADAPTER_LAZY_IMPORTERS.some((r) => r.test(from))) return solanaAdapterLazy;
      if (source === "@solana/web3.js" && SOLANA_PUBKEY_LITE_IMPORTERS.some((r) => r.test(from))) return solanaPubkeyLite;
      if (source === "lodash" && LODASH_ES_IMPORTERS.some((r) => r.test(from))) {
        return this.resolve("lodash-es", importer, { skipSelf: true });
      }
      return null;
    },
  };
}

// Orderly's SDK starts Amplitude with every automatic capture on and no option to change it.
// The production build turns that off (see tools/amplitudeOptOut.mjs for what still flows) and
// fails if the SDK's init call ever changes shape.
export function amplitudeOptOut(): Plugin {
  return {
    name: "nexus-amplitude-opt-out",
    enforce: "pre",
    apply: "build",
    transform(code, id) {
      if (!isOrderlyHooksDist(id) || !code.includes("amplitude.init(")) return null;
      return { code: patchAmplitudeInit(code), map: null };
    },
  };
}

export default defineConfig(() => {
  const basePath = process.env.PUBLIC_PATH || "/";

  return {
    server: {
      open: true,
      host: true,
    },
    base: basePath,
    plugins: [
      firstLoadTrims(),
      amplitudeOptOut(),
      react(),
      tsconfigPaths(),
      htmlTitlePlugin(),
      notFoundPage(),
      bundleGraphPlugin(),
      cjsInterop({
        dependencies: ["bs58", "@coral-xyz/anchor", "lodash"],
      }),
      nodePolyfills({
        include: ["buffer", "crypto", "stream"],
      }),
    ],
    build: {
      outDir: "build/client",
      rollupOptions: { output: { manualChunks: vendorChunk() } },
    },
    optimizeDeps: {
      exclude: ["@xmtp/wasm-bindings", "@xmtp/browser-sdk"],
      include: ["react", "react-dom", "react-router-dom"],
    },
  };
});