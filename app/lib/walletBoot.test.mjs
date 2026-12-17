// Phone first load, Phase 2: who boots the wallet stack, pinned against the installed SDKs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  RETURNING_KEYS, CONNECTOR_KEY, WAGMI_STORE, PRIVY_COOKIES, OAUTH_PARAM_PREFIX, INJECTED_GLOBALS,
  STUB_CONTEXT_KEYS, LAZY_WALLET_FLAG, walletAtBoot, returningSignal, hasPrivyCookie, hasOAuthReturn, isPhone,
  WALLET_PILL_LOADING, WALLET_PILL_FAILED,
} from "./walletBoot.mjs";

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const nm = (p) => read(join("node_modules", p));

function store(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null) };
}
const PHONE = { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36", maxTouchPoints: 5 };
const DESKTOP = { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36", maxTouchPoints: 0 };
const base = (over = {}) => ({ flag: "true", storage: store(), cookie: "", search: "", win: {}, nav: PHONE, ...over });

test("cold visits defer: phone browser, TWA / dApp Store first visit, desktop", () => {
  assert.deepEqual(walletAtBoot(base()), { atBoot: false, reason: "deferred" });
  assert.equal(walletAtBoot(base({ nav: DESKTOP })).atBoot, false);
  // what a main-era visit leaves behind without ever connecting still defers
  const leftovers = store({
    "wagmi.store": JSON.stringify({ state: { connections: { __type: "Map", value: [] }, chainId: 42161, current: null }, version: 2 }),
    "orderly:connectorKey": '""', "privy:connections": "[]", "privy:caid": '"abc"', "walletName": "null",
  });
  assert.equal(walletAtBoot(base({ storage: leftovers })).atBoot, false);
});

test("the kill switch: anything but \"true\" boots the wallet as before", () => {
  for (const flag of ["false", undefined, "", "TRUE", "1"]) assert.deepEqual(walletAtBoot(base({ flag })), { atBoot: true, reason: "lazy wallet off" });
  assert.equal(LAZY_WALLET_FLAG, "VITE_LAZY_WALLET");
  assert.match(read("public/config.js"), /"VITE_LAZY_WALLET": "true"/);
});

test("every returning-session key boots the wallet", () => {
  for (const k of RETURNING_KEYS) {
    const r = walletAtBoot(base({ storage: store({ [k]: k.startsWith("orderly_") && k.endsWith("address") ? "0xabc" : '"x"' }) }));
    assert.equal(r.atBoot, true, k);
    assert.equal(r.reason, `returning: ${k}`);
  }
  assert.equal(returningSignal(store({ [CONNECTOR_KEY]: '"EVM"' })), CONNECTOR_KEY);
  assert.equal(returningSignal(store({ [CONNECTOR_KEY]: '""' })), null);
  const wagmiOn = JSON.stringify({ state: { connections: { __type: "Map", value: [["u", {}]] }, current: "u" } });
  assert.equal(returningSignal(store({ [WAGMI_STORE]: wagmiOn })), WAGMI_STORE);
  assert.equal(returningSignal(store({ [WAGMI_STORE]: "{not json" })), WAGMI_STORE, "unreadable = assume a session");
});

test("unreadable storage, Privy cookies and OAuth returns boot the wallet", () => {
  const throwing = { getItem() { throw new Error("SecurityError"); } };
  assert.deepEqual(walletAtBoot(base({ storage: throwing })), { atBoot: true, reason: "storage unreadable" });
  assert.deepEqual(walletAtBoot(base({ storage: null })), { atBoot: true, reason: "storage unreadable" });
  for (const c of PRIVY_COOKIES) assert.equal(walletAtBoot(base({ cookie: `a=1; ${c}=x; b=2` })).atBoot, true, c);
  assert.equal(hasPrivyCookie("my-privy-token=1"), false);
  assert.equal(walletAtBoot(base({ search: "?privy_oauth_code=x&privy_oauth_state=y" })).reason, "oauth return");
  assert.equal(hasOAuthReturn("?ref=privy_oauth_code"), false);
});

test("phone in-app wallet browsers boot the wallet; desktop extensions defer", () => {
  for (const g of INJECTED_GLOBALS) {
    assert.equal(walletAtBoot(base({ win: { [g]: {} } })).reason, `in-app wallet browser: ${g}`);
    assert.equal(walletAtBoot(base({ win: { [g]: {} }, nav: DESKTOP })).atBoot, false, g);
  }
  assert.equal(isPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }), true, "iPadOS");
  assert.equal(isPhone({ userAgent: "x", userAgentData: { mobile: true } }), true);
});

test("pill words", () => {
  assert.equal(WALLET_PILL_LOADING, "Loading wallet…");
  assert.match(WALLET_PILL_FAILED, /tap to retry/);
});

// ── Pinned to the installed SDKs: a bump that renames a key fails here, not in production. ──
const PRIVY_PROVIDER = readdirSync(join(ROOT, "node_modules/@privy-io/react-auth/dist/esm")).filter((f) => f.endsWith(".mjs"))
  .map((f) => nm(`@privy-io/react-auth/dist/esm/${f}`)).join("\n");
const ORDERLY_PRIVY = nm("@orderly.network/wallet-connector-privy/dist/index.mjs");

test("session keys exist in the SDKs that write them", () => {
  const core = nm("@orderly.network/core/dist/index.mjs");
  assert.ok(core.includes("return `orderly_${this.networkId}_`;"), "keystore prefix");
  assert.ok(core.includes("localStorage.setItem(`${this.keyPrefix}address`, address)"), "keystore address key");
  const app = nm("@orderly.network/react-app/dist/index.mjs");
  for (const k of ["orderly:wallet-info", "orderly_link_device"]) assert.ok(app.includes(`"${k}"`), k);
  assert.ok(nm("@orderly.network/types/dist/index.mjs").includes(`ConnectorKey = "${CONNECTOR_KEY}"`));
  assert.ok(ORDERLY_PRIVY.includes('"orderly:privy-oauth-connect-intent"'));
  assert.ok(ORDERLY_PRIVY.includes('key: "wagmi"'), "wagmi storage prefix");
  const wagmi = nm("wagmi/node_modules/@wagmi/core/dist/esm/createStorage.js");
  assert.ok(wagmi.includes("`${prefix}.${key}`"));
  assert.ok(nm("wagmi/node_modules/@wagmi/core/dist/esm/createConfig.js").includes("name: 'store'"));
  assert.ok(nm("wagmi/node_modules/@wagmi/core/dist/esm/actions/reconnect.js").includes("getItem('recentConnectorId')"));
  for (const k of ["privy:token", "privy:refresh_token", "privy:connections"]) assert.ok(PRIVY_PROVIDER.includes(k), k);
  for (const c of PRIVY_COOKIES) assert.ok(PRIVY_PROVIDER.includes(c), c);
  assert.ok(PRIVY_PROVIDER.includes(OAUTH_PARAM_PREFIX));
  assert.ok(nm("@solana/wallet-adapter-react/lib/esm/WalletProvider.js").includes("localStorageKey = 'walletName'"));
  assert.ok(nm("@solana-mobile/wallet-standard-mobile/lib/esm/index.browser.js").includes("SolanaMobileWalletAdapterDefaultAuthorizationCache"));
  assert.ok(RETURNING_KEYS.includes("SolanaMobileWalletAdapterDefaultAuthorizationCache"));
});

test("why the stand-in reports undefined, never null: Orderly disconnects a stored account on a null wallet", () => {
  const app = nm("@orderly.network/react-app/dist/index.mjs");
  assert.ok(app.includes("if (connectedWallet === null && accountState.status > AccountStatusEnum.NotConnected && !accountState.validating) {"));
  const src = read("app/components/orderlyProvider/deferredWallet.tsx");
  assert.match(src, /wallet: undefined as unknown as null,/);
});

test("the stand-in fills exactly Orderly's WalletConnectorContext shape", () => {
  const dts = nm("@orderly.network/hooks/dist/index.d.ts");
  const body = dts.slice(dts.indexOf("interface WalletConnectorContextState {"));
  const fields = body.slice(0, body.indexOf("\n}")).split("\n").slice(1)
    .map((l) => /^ {4}(\w+)\??:/.exec(l)?.[1]).filter(Boolean);
  assert.deepEqual([...fields].sort(), [...STUB_CONTEXT_KEYS].sort());
  // the Privy connector's own value carries the same fields
  const i = ORDERLY_PRIVY.indexOf("const memoizedValue = useMemo(\n    () => ({");
  const value = ORDERLY_PRIVY.slice(i, ORDERLY_PRIVY.indexOf("}),", i));
  const keys = [...value.matchAll(/^\s+(\w+)(?::|,|$)/gm)].map((m) => m[1]);
  assert.deepEqual([...new Set(keys)].sort(), [...STUB_CONTEXT_KEYS].sort());
  const src = read("app/components/orderlyProvider/deferredWallet.tsx");
  const stub = src.slice(src.indexOf("const stub = useMemo"), src.indexOf("}), [phase, start]);"));
  for (const k of STUB_CONTEXT_KEYS) assert.match(stub, new RegExp(`\\n    ${k}:`), k);
});

test("the replayed tap hits the header button Privy's account menu renders", () => {
  const sel = /HEADER_CONNECT_SELECTOR = '\[data-testid="([^"]+)"\]'/.exec(read("app/components/orderlyProvider/deferredWallet.tsx"))[1];
  assert.ok(ORDERLY_PRIVY.includes(`"data-testid": "${sel}"`), "Privy's RenderUserCenter");
  assert.ok(ORDERLY_PRIVY.includes('positions: [ExtensionPositionEnum.AccountMenu]'));
  assert.ok(ORDERLY_PRIVY.includes('positions: [ExtensionPositionEnum.MobileAccountMenu]'));
});

test("wiring: decided once at first render, deferred only on the Privy path, swapped inside flushSync", () => {
  const prov = read("app/components/orderlyProvider/index.tsx");
  assert.match(prov, /const \[walletAtBoot\] = useState\(\(\) => walletAtBootHere\(getRuntimeConfig\(LAZY_WALLET_FLAG\)\)\.atBoot\);/);
  assert.match(prov, /\? \(walletAtBoot\s*\? <PrivyConnector networkId=\{networkId\}>\{appProvider\}<\/PrivyConnector>\s*: <DeferredPrivy networkId=\{networkId\}>\{appProvider\}<\/DeferredPrivy>\)/);
  assert.match(prov, /<WalletIntentSlot \/>/);
  const dw = read("app/components/orderlyProvider/deferredWallet.tsx");
  assert.match(dw, /flushSync\(\(\) => \{ setPrivy\(\(\) => Comp\); setPhase\("idle"\); \}\);/);
  assert.match(dw, /import\("\.\/privyConnector"\)/);
  assert.doesNotMatch(dw, /from ["']@orderly\.network\/wallet-connector-privy["']|from ["']wagmi|@privy-io/);
});

test("no app file outside the connectors imports the wallet stack statically", () => {
  const STACK = /from ["'](@orderly\.network\/wallet-connector(-privy)?|@privy-io\/[^"']+|wagmi[^"']*|@reown\/[^"']+|@walletconnect\/[^"']+|@web3-onboard\/[^"']+|@solana\/wallet-adapter-[^"']+|@solana-mobile\/[^"']+)["']|["']@\/utils\/walletConfig["']|["']\.\.\/\.\.\/utils\/walletConfig["']/;
  const allowed = new Set(["app/components/orderlyProvider/privyConnector.tsx", "app/components/orderlyProvider/walletConnector.tsx", "app/utils/walletConfig.ts"]);
  const bad = [];
  const walk = (d) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|mjs|jsx?)$/.test(e.name) && !/\.test\./.test(e.name) && !allowed.has(p) && STACK.test(read(p))) bad.push(p);
    }
  };
  walk("app");
  assert.deepEqual(bad, []);
  const pc = read("app/components/orderlyProvider/privyConnector.tsx");
  assert.match(pc, /<PrivySolanaBridge>\{children\}<\/PrivySolanaBridge>/);
  assert.match(read("app/pages/token/Index.tsx"), /usePrivySolana\(\)/);
});
