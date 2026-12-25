// The on-demand Solana adapter (solanaAdapterLazy.mjs) must be Orderly's own adapter, only later: the same bytes reach the
// wallet, the same messages come back, and a wallet that changed while it loaded is never asked to sign.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as RealModule from "@orderly.network/default-solana-adapter";
import { BaseWalletAdapter } from "@orderly.network/core";
import { makeLazySolanaAdapter, PASS_THROUGH, WALLET_CHANGED, LOAD_FAILED } from "./solanaAdapterLazy.mjs";

// Orderly asks the browser whether this wallet is a Ledger; here it never is.
globalThis.window ??= { localStorage: { getItem: () => null, setItem() {} } };
const Real = RealModule.DefaultSolanaWalletAdapter;
const A = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", B = "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T";
const wallet = (address, chain = 900900900) => {
  const seen = [];
  return { seen, config: { address, chain: { id: chain }, provider: { network: "mainnet-beta", signMessage: async (m) => { seen.push(Buffer.from(m).toString("hex")); return new Uint8Array(64).fill(7); } } } };
};
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const quiet = async (fn) => { const log = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = log; } };

const T = 1766600000000;
Date.now = () => T; // Orderly stamps a withdrawal with its own clock
const CALLS = {
  generateRegisterAccountMessage: { brokerId: "nexus", registrationNonce: 42, timestamp: T },
  generateAddOrderlyKeyMessage: { publicKey: "ed25519:" + A, brokerId: "nexus", expiration: 365, scope: "read,trading", timestamp: T, tag: "x" },
  generateWithdrawMessage: { receiver: A, token: "USDC", brokerId: "nexus", amount: "1000000", nonce: 3, timestamp: T, verifyContract: "0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203", chainId: 900900900 },
  generateSettleMessage: { settlePnlNonce: "5", brokerId: "nexus", timestamp: T, verifyContract: "0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203", chainId: 900900900 },
};

test("every message is signed on the same bytes and comes back the same, before and after the load", () => quiet(async () => {
  for (const [name, input] of Object.entries(CALLS)) {
    const w0 = wallet(A), w1 = wallet(A);
    const real = new Real(); real.active(w0.config);
    const lazy = new (makeLazySolanaAdapter(async () => RealModule))(); lazy.active(w1.config);
    const want = await real[name](input);
    assert.deepEqual(await lazy[name](input), want, `${name} while loading`);
    assert.deepEqual(await lazy[name](input), want, `${name} loaded`);
    assert.equal(w0.seen.length, 1);
    assert.deepEqual(w1.seen, [w0.seen[0], w0.seen[0]], `${name}: the wallet saw the same bytes`);
  }
}));

test("what Orderly reads at once is there at once, and a chain set by hand sticks", () => quiet(async () => {
  const g = gate();
  const a = new (makeLazySolanaAdapter(() => g.p))();
  assert.ok(a instanceof BaseWalletAdapter);
  assert.equal(a.chainNamespace, new Real().chainNamespace);
  assert.equal(a.address, undefined);
  a.active(wallet(A).config);
  assert.equal(a.address, A);
  a.chainId = 901901901;
  assert.equal(a.chainId, 901901901);
  const s = a.generateSecretKey();
  assert.equal(s.length, 44, "a new trading key needs no download");
  assert.notEqual(s, a.generateSecretKey());
  g.open(RealModule);
  const w = wallet(A, 901901901), r = new Real(); r.active(w.config);
  assert.deepEqual(await a.generateSettleMessage(CALLS.generateSettleMessage), await r.generateSettleMessage(CALLS.generateSettleMessage));
}));

test("a wallet that changes during the load is never asked to sign the other one's message", () => quiet(async () => {
  const g = gate(), one = wallet(A), two = wallet(B);
  const a = new (makeLazySolanaAdapter(() => g.p))();
  a.active(one.config);
  const asked = a.generateRegisterAccountMessage(CALLS.generateRegisterAccountMessage);
  a.update(two.config);
  g.open(RealModule);
  await assert.rejects(asked, { message: WALLET_CHANGED });
  assert.deepEqual([one.seen, two.seen], [[], []]);
  await a.generateRegisterAccountMessage(CALLS.generateRegisterAccountMessage);
  assert.deepEqual([one.seen.length, two.seen.length], [0, 1], "the next ask goes to the wallet that is connected");
}));

test("a switch after the load reaches Orderly's adapter, and a config with no provider keeps the last one", () => quiet(async () => {
  const one = wallet(A), two = wallet(B);
  const a = new (makeLazySolanaAdapter(async () => RealModule))();
  a.active(one.config); await a.signMessage(new Uint8Array([1]));
  a.update(two.config); await a.signMessage(new Uint8Array([2]));
  a.update({ address: B, chain: { id: 1 } }); await a.signMessage(new Uint8Array([3]));
  assert.deepEqual([one.seen, two.seen], [["01"], ["02", "03"]]);
}));

test("one download; a failed one says so, signs nothing and is tried again", () => quiet(async () => {
  let n = 0;
  const a = new (makeLazySolanaAdapter(async () => { if (++n < 3) throw new Error("offline"); return RealModule; }))();
  const w = wallet(A);
  a.active(w.config); // try 1, fails quietly
  await new Promise((r) => setTimeout(r));
  await assert.rejects(a.signMessage(new Uint8Array([1])), { message: LOAD_FAILED });
  assert.deepEqual(w.seen, []);
  await Promise.all([a.signMessage(new Uint8Array([1])), a.signMessage(new Uint8Array([2]))]);
  assert.equal(n, 3);
  assert.deepEqual(w.seen, ["01", "02"]);
}));

test("nothing is downloaded until a Solana wallet connects", () => {
  let n = 0;
  new (makeLazySolanaAdapter(async () => { n++; return RealModule; }))();
  assert.equal(n, 0);
});

test("SDK contract: the stand-in covers all of Orderly's adapter, and hooks imports only that one name", () => {
  const own = Object.getOwnPropertyNames(Real.prototype);
  const local = ["constructor", "address", "chainId", "connection", "active", "deactivate", "update", "generateSecretKey"];
  const inside = ["setConfig", "lifecycleName", "uint8ArrayToHexString"]; // private to Orderly's adapter: nothing else calls them
  assert.deepEqual(own.filter((n) => !local.includes(n) && !inside.includes(n)).sort(), [...PASS_THROUGH].sort(), "an SDK bump changed the adapter: re-check solanaAdapterLazy.mjs");
  const at = (p) => readFileSync(new URL(`../../node_modules/@orderly.network/${p}/dist/index.mjs`, import.meta.url), "utf8");
  const hooks = at("hooks");
  assert.deepEqual([...hooks.matchAll(/import ([^;]+) from ['"]@orderly\.network\/default-solana-adapter['"]/g)].map((m) => m[1]), ["{ DefaultSolanaWalletAdapter }"]);
  assert.equal([...hooks.matchAll(/DefaultSolanaWalletAdapter/g)].length, 2, "imported once, built once");
  for (const p of ["hooks", "core"]) assert.doesNotMatch(at(p), /walletAdapter\??\.(connection|setConfig|lifecycleName|uint8ArrayToHexString)\b/);
  const cfg = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  assert.match(cfg, /source === "@orderly\.network\/default-solana-adapter" && SOLANA_ADAPTER_IMPORTERS/);
});
