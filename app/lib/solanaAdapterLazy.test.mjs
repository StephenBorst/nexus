// The Solana first-load trim (vite.config.ts firstLoadTrims): hooks get a stand-in adapter that loads Orderly's
// real Solana adapter on first use, core gets a 32-byte base58 PublicKey. These tests pin both halves of the
// boundary against the INSTALLED SDK, so an Orderly upgrade that changes what the stand-in relies on fails here
// instead of breaking Solana wallets in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  makeLazySolanaAdapter,
  SOLANA_ASYNC_METHODS,
  SOLANA_SYNC_MEMBERS,
} from "./solanaAdapterLazy.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8");
const HOOKS = "node_modules/@orderly.network/hooks/dist/index.mjs";
const CORE = "node_modules/@orderly.network/core/dist/index.mjs";
const ADAPTER = "node_modules/@orderly.network/default-solana-adapter/dist/index.mjs";

// The real adapter's class body, from the installed package.
function realClassBody() {
  const src = read(ADAPTER);
  const start = src.indexOf("var DefaultSolanaWalletAdapter = class extends BaseWalletAdapter {");
  assert.ok(start >= 0, "the Solana adapter is still a class extending core's BaseWalletAdapter");
  const end = src.indexOf("\n};", start);
  return src.slice(start, end);
}

test("the stand-in serves every member of the installed adapter, and the async ones are still async", () => {
  const lines = realClassBody().split("\n");
  const members = new Map();
  lines.forEach((line, i) => {
    const m = /^  (?:(get|set) )?([A-Za-z_]\w*)\(.*\) \{$/.exec(line);
    if (!m || m[2] === "constructor") return;
    members.set(m[2], { accessor: !!m[1], next: lines[i + 1] || "" });
  });
  const covered = new Set([...SOLANA_ASYNC_METHODS, ...SOLANA_SYNC_MEMBERS]);
  for (const name of members.keys()) assert.ok(covered.has(name), `adapter member "${name}" is not handled by the stand-in`);
  for (const name of covered) assert.ok(members.has(name), `stand-in lists "${name}", which the adapter no longer has`);
  for (const name of SOLANA_ASYNC_METHODS) {
    assert.match(members.get(name).next, /^\s+return __async\(this, null, function\* \(\) \{$/, `${name} must stay async`);
  }
});

test("the real adapter's state is the three fields setConfig writes (the stand-in mirrors exactly these)", () => {
  const body = realClassBody();
  const setConfig = body.slice(body.indexOf("  setConfig(config) {"), body.indexOf("  lifecycleName("));
  assert.match(setConfig, /this\._address = config\.address;/);
  assert.match(setConfig, /this\._chainId = config\.chain\.id;/);
  assert.match(setConfig, /if \(config\.provider\) \{\s+this\._provider = config\.provider;/);
  assert.equal((setConfig.match(/this\._\w+ =/g) || []).length, 3);
  assert.match(body, /__publicField\(this, "chainNamespace", ChainNamespace\.solana\)/);
  // active / update / deactivate only set config + log: the stand-in does the same without the code.
  assert.match(body, /  active\(config\) \{\s+this\.setConfig\(config\);\s+this\.lifecycleName\("active", config\);\s+\}/);
  assert.match(body, /  update\(config\) \{\s+this\.lifecycleName\("update", config\);\s+this\.setConfig\(config\);\s+\}/);
  assert.match(body, /  deactivate\(\) \{\s+this\.lifecycleName\("deactivate", \{\}\);\s+\}/);
});

test("core's BaseWalletAdapter still gives the sync helpers the stand-in inherits", () => {
  const src = read(CORE);
  const start = src.indexOf("var BaseWalletAdapter = class {");
  assert.ok(start >= 0);
  const base = src.slice(start, src.indexOf("\n};", start));
  for (const m of ["signMessageByOrderlyKey(", "generateSecretKey()", "parseUnits(", "formatUnits("]) assert.ok(base.includes(m), m);
  // The Solana class's generateSecretKey is the base's algorithm: 32 random bytes, base58, until 44 chars.
  assert.match(base, /privateKey = utils\.randomPrivateKey\(\);\s+secretKey = \(0, import_bs582\.encode\)\(privateKey\);\s+\} while \(secretKey\.length !== 44\);/);
  assert.match(realClassBody(), /privKey = ed\.utils\.randomPrivateKey\(\);\s+secretKey = bs58encode\(privKey\);\s+\} while \(secretKey\.length !== 44\);/);
  assert.match(src, /export \{[^}]*\bBaseWalletAdapter\b/);
});

test("hooks import the adapter once, by name, and only construct it", () => {
  const src = read(HOOKS);
  const imports = src.match(/import[^;]*from ['"]@orderly\.network\/default-solana-adapter['"];/g) || [];
  assert.deepEqual(imports, ["import { DefaultSolanaWalletAdapter } from '@orderly.network/default-solana-adapter';"]);
  const uses = src.match(/DefaultSolanaWalletAdapter/g) || [];
  assert.equal(uses.length, 2, "import + one `new DefaultSolanaWalletAdapter()`");
  assert.match(src, /new DefaultSolanaWalletAdapter\(\)/);
  // No other Orderly package imports it (they would pull it back into the first download).
  for (const pkg of ["core", "ui", "ui-scaffold", "ui-connector", "ui-transfer", "wallet-connector", "wallet-connector-privy", "react-app"]) {
    let s = "";
    try { s = read(`node_modules/@orderly.network/${pkg}/dist/index.mjs`); } catch { continue; }
    assert.ok(!/default-solana-adapter/.test(s), `${pkg} imports the Solana adapter`);
  }
});

test("core imports only PublicKey from web3.js and uses it only as new PublicKey(this.address).toBytes()", () => {
  const src = read(CORE);
  const imports = src.match(/import[^;]*from ["']@solana\/web3\.js["'];/g) || [];
  assert.deepEqual(imports, ['import { PublicKey } from "@solana/web3.js";']);
  const uses = src.match(/\bPublicKey\b/g) || [];
  assert.equal(uses.length, 2, "import + one use");
  assert.match(src, /const userAccount = new PublicKey\(this\.address\);\s+const decodedUserAccount = import_buffer\.Buffer\.from\(userAccount\.toBytes\(\)\);/);
});

test("vite hands the stand-ins to hooks and core only", () => {
  const cfg = read("vite.config.ts");
  assert.match(cfg, /SOLANA_ADAPTER_LAZY_IMPORTERS = \[\s+\/node_modules\\\/@orderly\\\.network\\\/hooks\\\/dist\\\/index\\\.mjs\$\/,\s+\];/);
  assert.match(cfg, /SOLANA_PUBKEY_LITE_IMPORTERS = \[\s+\/node_modules\\\/@orderly\\\.network\\\/core\\\/dist\\\/index\\\.mjs\$\/,\s+\];/);
  assert.match(cfg, /source === "@orderly\.network\/default-solana-adapter" && SOLANA_ADAPTER_LAZY_IMPORTERS\.some\(\(r\) => r\.test\(from\)\)\) return solanaAdapterLazy;/);
  assert.match(cfg, /source === "@solana\/web3\.js" && SOLANA_PUBKEY_LITE_IMPORTERS\.some\(\(r\) => r\.test\(from\)\)\) return solanaPubkeyLite;/);
  const browser = read("app/lib/solanaAdapterLazy.browser.mjs");
  assert.match(browser, /import\("@orderly\.network\/default-solana-adapter"\)/);
  assert.match(browser, /import \{ BaseWalletAdapter \} from "@orderly\.network\/core";/);
});

// ---- behaviour, on a fake base + a fake real adapter shaped like the installed one ----

class FakeBase {
  generateSecretKey() { return "base-secret"; }
  parseUnits(a) { return `p${a}`; }
}
function fakeRealModule(log) {
  class Real {
    constructor() { this.chainNamespace = "SOLANA"; log.push("new"); }
    get address() { return this._address; }
    get chainId() { return this._chainId; }
    set chainId(v) { this._chainId = v; }
    get connection() { return { rpc: this._provider?.rpcUrl }; }
    setConfig(c) { this._address = c.address; this._chainId = c.chain.id; if (c.provider) this._provider = c.provider; }
    generateSecretKey() { return "real-secret"; }
  }
  for (const name of SOLANA_ASYNC_METHODS) {
    Real.prototype[name] = async function (...args) { log.push(name); return { name, args, address: this._address, chainId: this._chainId, provider: this._provider }; };
  }
  return { DefaultSolanaWalletAdapter: Real };
}
const silence = (fn) => async () => {
  const orig = console.log;
  console.log = () => {};
  try { await fn(); } finally { console.log = orig; }
};

test("constructing loads nothing; the sync surface answers before the code is in", silence(async () => {
  let loads = 0;
  const { DefaultSolanaWalletAdapter } = makeLazySolanaAdapter(FakeBase, "SOLANA", () => { loads++; return new Promise(() => {}); });
  const a = new DefaultSolanaWalletAdapter();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(loads, 0);
  assert.equal(a.chainNamespace, "SOLANA");
  a.setConfig({ address: "Wallet1", chain: { id: 901901901 }, provider: { rpcUrl: "x" } });
  assert.equal(a.address, "Wallet1");
  assert.equal(a.chainId, 901901901);
  a.chainId = 5;
  assert.equal(a.chainId, 5);
  assert.equal(a.generateSecretKey(), "base-secret");
  assert.equal(a.parseUnits("1"), "p1");
  assert.equal(a.uint8ArrayToHexString(new Uint8Array([0, 15, 255])), "000fff");
  assert.throws(() => a.connection, /still loading/);
  assert.equal(loads, 0, "setConfig alone never downloads");
}));

test("active starts the download; async calls wait for it and run on the real adapter with the same state", silence(async () => {
  const log = [];
  let loads = 0;
  const { DefaultSolanaWalletAdapter } = makeLazySolanaAdapter(FakeBase, "SOLANA", async () => { loads++; return fakeRealModule(log); });
  const a = new DefaultSolanaWalletAdapter();
  const provider = { rpcUrl: "https://rpc" };
  a.active({ address: "Wallet1", chain: { id: 900 }, provider });
  a.chainId = 901;
  const r = await a.generateAddOrderlyKeyMessage({ k: 1 });
  assert.deepEqual(r, { name: "generateAddOrderlyKeyMessage", args: [{ k: 1 }], address: "Wallet1", chainId: 901, provider });
  assert.equal(loads, 1);
  // Later changes reach the real adapter.
  a.update({ address: "Wallet2", chain: { id: 902 } });
  const b = await a.getBalance();
  assert.equal(b.address, "Wallet2");
  assert.equal(b.chainId, 902);
  assert.equal(b.provider, provider, "a config without provider keeps the old one, as setConfig does");
  assert.deepEqual(a.connection, { rpc: "https://rpc" });
  assert.equal(a.generateSecretKey(), "real-secret");
  assert.equal(log.filter((x) => x === "new").length, 1, "one real adapter per stand-in");
}));

test("every async method delegates, and parallel first calls share one download", silence(async () => {
  const log = [];
  let loads = 0;
  const { DefaultSolanaWalletAdapter } = makeLazySolanaAdapter(FakeBase, "SOLANA", async () => { loads++; return fakeRealModule(log); });
  const a = new DefaultSolanaWalletAdapter();
  a.setConfig({ address: "W", chain: { id: 1 } });
  const results = await Promise.all(SOLANA_ASYNC_METHODS.map((m) => a[m]("x")));
  results.forEach((r, i) => assert.equal(r.name, SOLANA_ASYNC_METHODS[i]));
  assert.equal(loads, 1);
  assert.equal(log.filter((x) => x === "new").length, 1);
}));

test("a failed download rejects that call and is retried on the next one", silence(async () => {
  const log = [];
  let attempts = 0;
  const { DefaultSolanaWalletAdapter, preload } = makeLazySolanaAdapter(FakeBase, "SOLANA", async () => {
    attempts++;
    if (attempts === 1) throw new Error("offline");
    return fakeRealModule(log);
  });
  const a = new DefaultSolanaWalletAdapter();
  a.setConfig({ address: "W", chain: { id: 1 } });
  await assert.rejects(a.signMessage("m"), /offline/);
  const r = await a.signMessage("m");
  assert.equal(r.name, "signMessage");
  assert.equal(attempts, 2);
  await preload();
  assert.equal(attempts, 2, "a loaded module is never fetched again");
}));

test("a module without the class is a failed load, not a broken adapter", silence(async () => {
  const { DefaultSolanaWalletAdapter } = makeLazySolanaAdapter(FakeBase, "SOLANA", async () => ({}));
  const a = new DefaultSolanaWalletAdapter();
  a.setConfig({ address: "W", chain: { id: 1 } });
  await assert.rejects(a.getBalance(), /no DefaultSolanaWalletAdapter/);
}));
