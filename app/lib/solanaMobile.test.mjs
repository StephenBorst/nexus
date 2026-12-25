import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { HIDDEN_SOLANA_WALLETS_GLOBAL, MWA, PHANTOM_LABEL, SOLANA_TILE_GLOBAL, hiddenSolanaWallets, isPreviewHost, phantomBrowseUrl, solanaTile, watchMwaBoxes } from "./solanaMobile.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36" };
const at = (href, more = {}) => ({ navigator: ANDROID, location: { href }, ...more });
const ETH = "https://trade.nexustradinglabs.com/perp/PERP_ETH_USDC";

test("Mobile Wallet Adapter is offered on PR previews and nowhere else", () => {
  for (const h of ["pr-1026.nexus-trading-lab.pages.dev", "681f328d.nexus-trading-lab.pages.dev"]) { assert.ok(isPreviewHost(h), h); assert.deepEqual(hiddenSolanaWallets(h), []); }
  for (const h of ["trade.nexustradinglabs.com", "nexus-trading-lab.pages.dev", "pr-1.evil.com", "pr-1.nexus-trading-lab.pages.dev.evil.com", "x.pr-1.nexus-trading-lab.pages.dev", "", undefined]) { assert.ok(!isPreviewHost(h), String(h)); assert.deepEqual(hiddenSolanaWallets(h), [MWA]); }
  assert.match(read("app/utils/walletConfig.ts"), /isPreviewHost\(window\.location\.hostname\) \? \[getMwa\(networkId\)\] : \[\]/);
  assert.match(read("app/components/orderlyProvider/privyConnector.tsx"), /isPreviewHost\(window\.location\.hostname\) \? lazy\(\(\) => import\('\.\/MwaPanel'\)\) : null/);
});

test("Open in Phantom opens the page on screen, market and all, read at the tap", () => {
  const win = at(ETH), tile = solanaTile("Phantom", win);
  assert.equal(tile.label, PHANTOM_LABEL);
  win.location.href = ETH.replace("ETH", "SOL"); // the market changed after the list was drawn
  tile.open();
  const link = new URL(win.location.href);
  assert.equal(link.origin, "https://phantom.app");
  assert.equal(decodeURIComponent(link.pathname.replace("/ul/browse/", "")), ETH.replace("ETH", "SOL"));
  assert.equal(link.searchParams.get("ref"), "https://trade.nexustradinglabs.com");
});

test("the link keeps the page's own query and drops a login code", () => {
  const page = (href) => decodeURIComponent(new URL(phantomBrowseUrl(href)).pathname.replace("/ul/browse/", ""));
  assert.equal(page("https://x.dev/lab?tab=thesis&call=BTC#a"), "https://x.dev/lab?tab=thesis&call=BTC#a");
  assert.equal(page("https://x.dev/perp?privy_oauth_code=secret&privy_oauth_state=s&a=1"), "https://x.dev/perp?a=1");
});

test("inside Phantom, on a computer and for any other wallet the tile is Orderly's own", () => {
  assert.equal(solanaTile("Phantom", at(ETH, { phantom: { solana: { isPhantom: true } } })), null);
  assert.equal(solanaTile("Phantom", at(ETH, { solana: { isPhantom: true } })), null);
  assert.equal(solanaTile("Phantom", { ...at(ETH), navigator: { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0" } }), null);
  assert.equal(solanaTile("Solflare", at(ETH)), null);
  assert.equal(solanaTile("Phantom", undefined), null);
});

test("the floating notice is gone from the whole app", () => {
  let found = "";
  // git grep exits 1 when nothing matches
  try { found = execFileSync("git", ["grep", "-liE", "temporarily unavailable on mobile|SolanaMobileNotice|nx-solana-mobile-notice", "--", "app", "public", ":!app/lib/solanaMobile.test.mjs"], { cwd: new URL("../../", import.meta.url), encoding: "utf8" }); } catch (e) { assert.equal(e.status, 1); }
  assert.equal(found, "");
});

test("SDK contract: the installed connector reads both globals and waits for the wallet's answer", () => {
  const spec = JSON.parse(read("package.json")).dependencies["@orderly.network/wallet-connector-privy"];
  assert.match(spec, /^patch:@orderly\.network\/wallet-connector-privy@npm%3A3\.5\.0#~\/\.yarn\/patches\//);
  for (const f of ["index.js", "index.mjs"]) {
    const src = read(`node_modules/@orderly.network/wallet-connector-privy/dist/${f}`), n = (s) => src.split(s).length - 1;
    assert.equal(n(`globalThis.${HIDDEN_SOLANA_WALLETS_GLOBAL}`), 1, f);
    assert.equal(n(`globalThis.${SOLANA_TILE_GLOBAL}`), 1, f);
    assert.equal(n("nxSolanaTile(item.adapter)?.label ?? item.adapter.name"), 2, `${f}: both lists`);
    assert.equal(n("nxSolanaTile(item.adapter)?.open"), 2, `${f}: both lists`);
    assert.equal(n("await nxSolanaKey("), 1, f);
  }
});

// The patched wait, lifted out of the installed file and run
const nxSolanaKey = (() => {
  const src = read("node_modules/@orderly.network/wallet-connector-privy/dist/index.mjs"), a = src.indexOf("var nxSolanaKey = "), b = src.indexOf("var useSolanaWalletStore = ");
  return new Function(`${src.slice(a, b)}; return nxSolanaKey;`)();
})();
const fake = () => { const on = new Set(); return { on: (_e, f) => on.add(f), off: (_e, f) => on.delete(f), fail: (e) => [...on].forEach((f) => f(e)), on_: on }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("a slow approval connects; a refusal says why; a dropped wallet is a cancel; another pick is left alone", async () => {
  const slow = fake(); let m = { walletSolana: { adapter: slow }, publicKey: null };
  const ok = nxSolanaKey(slow, () => m); await wait(150); m = { ...m, publicKey: "k" }; await ok;
  assert.equal(slow.on_.size, 0);
  const no = fake(), refused = nxSolanaKey(no, () => ({ walletSolana: { adapter: no } })); no.fail(new Error("User rejected the request."));
  await assert.rejects(refused, /User rejected/);
  await assert.rejects(nxSolanaKey(fake(), () => ({ walletSolana: null })), /Wallet not connected/);
  const old = fake(); let settled = false; nxSolanaKey(old, () => ({ walletSolana: { adapter: fake() } })).finally(() => { settled = true; });
  await wait(250); assert.equal(settled, false); assert.equal(old.on_.size, 0);
});

test("the wallet library's own boxes take taps while Orderly's dialog has them switched off", () => {
  let seen; const div = (more) => ({ tagName: "DIV", id: "", className: "", style: {}, on: [], addEventListener(k) { this.on.push(k); }, querySelector: () => ({}), ...more });
  const body = {}; watchMwaBoxes({ document: { body }, MutationObserver: class { constructor(f) { seen = f; } observe(el, o) { assert.equal(el, body); assert.deepEqual(o, { childList: true }); } } });
  const box = div(), other = div({ querySelector: () => null }), named = div({ className: "oui-sheet" });
  seen([{ addedNodes: [box, other, named, { nodeType: 3 }] }]);
  assert.equal(box.style.pointerEvents, "auto"); assert.deepEqual(box.on, ["pointerdown", "focusin"]);
  assert.equal(other.style.pointerEvents, undefined); assert.equal(named.style.pointerEvents, undefined);
  // the shape it looks for, in the installed library
  const lib = read("node_modules/@solana-mobile/wallet-standard-mobile/lib/esm/index.browser.js");
  assert.match(lib, /const fonts = `\s*<link[^`]+fonts\.g/); assert.match(lib, /host\.innerHTML = fonts;/); assert.match(lib, /document\.body\.appendChild\(host\)/);
});
