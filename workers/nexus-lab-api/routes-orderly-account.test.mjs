import { test } from "node:test";
import assert from "node:assert/strict";
import {
  handleSmart, orderlyAccountPayload, normalizeOrderlyAddress, fetchOrderlyAccountState,
} from "./routes-smart.mjs";

const W = "0xc33fefd77012cbcf61f63e9c4745cadaadbe12f3";
const SOL = "DYw8jCTfwHNRJhhmFcbXvVDTqWMEVFBX6ZKUmG5CNSKK";

function kv() {
  const m = new Map();
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); }, async list() { return { keys: [] }; } };
}
const req = (path, method = "GET") => new Request(`https://og.nexustradinglabs.com${path}`, { method });
const env = () => ({ LAB_STORE: kv() });

// Live shape, from the 2026-12-09 check against the real top trader.
const LIVE_BODY = {
  success: true,
  data: {
    address: W,
    accounts: [
      {
        broker_id: "orderly", account_id: "0x02ea988d71446491137396a776b3dc14104b602d17cbabdca3791c213fcdd665",
        account_type: "main", account_value: "324", total_collateral_value: "324",
        free_collateral: "-2916", margin_ratio: "10",
        total_unrealized_pnl: "0", total_unsettled_pnl: "0", total_pnl_24_h: "0", positions: [],
      },
      {
        broker_id: "orderly", account_id: "0xab5306558388f890e32f19751e6cd0118f3a525f3aed34877732b5babaea1a1d",
        account_type: "sub", account_value: "5492550.60616800003", total_collateral_value: "5597798.77902",
        free_collateral: "1858069.77032495898348066", margin_ratio: "0.668071353817",
        total_unrealized_pnl: "-105248.17285199997", total_unsettled_pnl: "-105248.17285199997",
        total_pnl_24_h: "61199.462107609994",
        positions: [
          {
            symbol: "PERP_1000BONK_USDC", side: "SHORT", position_qty: "-11464130",
            notional: "22389.44589", average_open_price: "0.00304055", mark_price: "0.001953",
            unrealized_pnl: "-103.17717", est_liq_price: "0.4608289", leverage: 10, margin_mode: "CROSS",
            opened_at: 1784950422329, updated_at: 1796827620692,
          },
          {
            symbol: "PERP_ETH_USDC", side: "LONG", position_qty: "12.5",
            notional: "50000", average_open_price: "4000", mark_price: "4100",
            unrealized_pnl: "1250", est_liq_price: "2000", leverage: 5, margin_mode: "CROSS",
            opened_at: 1784950422329, updated_at: 1796827620692,
          },
        ],
      },
    ],
  },
  ts: 1796827823399,
};

function withFetch(impl) {
  const real = globalThis.fetch;
  globalThis.fetch = impl;
  return () => { globalThis.fetch = real; };
}

test("normalizeOrderlyAddress: EVM lowercases, Solana passes through as given, junk is null", () => {
  assert.equal(normalizeOrderlyAddress("0xC33FEFD77012CBCF61F63E9C4745CADAADBE12F3"), W);
  assert.equal(normalizeOrderlyAddress(SOL), SOL);
  assert.equal(normalizeOrderlyAddress("0xnope"), null);
  assert.equal(normalizeOrderlyAddress(""), null);
});

test("payload: main + sub totals aggregate, positions flatten with stripped coins, numbers not strings", () => {
  const p = orderlyAccountPayload(W, LIVE_BODY);
  assert.equal(p.found, true);
  assert.equal(p.accounts.length, 2);
  assert.ok(Math.abs(p.totalAccountValue - 5492874.606168) < 0.001);
  assert.ok(Math.abs(p.totalPnl24h - 61199.462107609994) < 0.001);
  assert.ok(Math.abs(p.totalUnrealizedPnl - (-105248.17285199997)) < 0.001);
  assert.equal(p.positions.length, 2);
  // Biggest notional first.
  assert.equal(p.positions[0].coin, "ETH");
  assert.equal(p.positions[0].side, "LONG");
  assert.equal(p.positions[1].coin, "1000BONK");
  assert.equal(p.positions[1].side, "SHORT");
  assert.equal(p.positions[1].account_type, "sub");
  assert.equal(typeof p.positions[0].notional, "number");
  assert.equal(typeof p.accounts[1].account_value, "number");
  assert.equal(p.positions[1].est_liq_price, 0.4608289);
});

test("payload: no accounts → found:false, never an error shape", () => {
  const p = orderlyAccountPayload(W, { success: true, data: { address: W, accounts: [] } });
  assert.equal(p.found, false);
  assert.deepEqual(p.accounts, []);
  assert.deepEqual(p.positions, []);
  const p2 = orderlyAccountPayload(W, null);
  assert.equal(p2.found, false);
});

test("route: live body served, then cached 60s — second hit makes no fetch", async () => {
  let calls = 0;
  const restore = withFetch(async (url, opts) => {
    calls++;
    assert.equal(url, "https://api.orderly.org/v1/public/query");
    const body = JSON.parse(opts.body);
    assert.deepEqual(body, { type: "accountState", address: W });
    return { status: 200, ok: true, json: async () => LIVE_BODY };
  });
  try {
    const e = env();
    const a = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), e, {});
    assert.equal(a.status, 200);
    const pa = await a.json();
    assert.equal(pa.found, true);
    assert.ok(Math.abs(pa.totalAccountValue - 5492874.606168) < 0.001);
    const b = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), e, {});
    assert.equal((await b.json()).found, true);
    assert.equal(calls, 1, "second hit served from the 60s KV cache");
  } finally { restore(); }
});

test("route: KV cache TTL respects the Cloudflare 60s minimum", async () => {
  // A 30s TTL shipped in #617 and 500d live: KV requires expiration_ttl >= 60.
  const puts = [];
  const store = {
    m: new Map(),
    async get(k) { return this.m.has(k) ? this.m.get(k) : null; },
    async put(k, v, opts) { puts.push(opts); this.m.set(k, v); },
    async list() { return { keys: [] }; },
  };
  const restore = withFetch(async () => ({ status: 200, ok: true, json: async () => LIVE_BODY }));
  try {
    const r = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), { LAB_STORE: store }, {});
    assert.equal(r.status, 200);
    assert.equal(puts.length, 1);
    assert.ok((puts[0]?.expirationTtl ?? 0) >= 60, "KV expirationTtl must be at least 60");
  } finally { restore(); }
});

test("route: 404 and ADDRESS_NOT_FOUND both answer a clean {found:false} with HTTP 200", async () => {
  const restore404 = withFetch(async () => ({ status: 404, ok: false, json: async () => ({}) }));
  try {
    const r = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), env(), {});
    assert.equal(r.status, 200);
    assert.equal((await r.json()).found, false);
  } finally { restore404(); }
  const restoreCode = withFetch(async () => ({
    status: 200, ok: true, json: async () => ({ success: false, code: "ADDRESS_NOT_FOUND", message: "address not found" }),
  }));
  try {
    const r = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), env(), {});
    assert.equal(r.status, 200);
    assert.equal((await r.json()).found, false);
  } finally { restoreCode(); }
});

test("route: upstream 500 → 502, never a silent empty book", async () => {
  const restore = withFetch(async () => ({ status: 500, ok: false, json: async () => ({ success: false, message: "boom" }) }));
  try {
    const r = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`), env(), {});
    assert.equal(r.status, 502);
  } finally { restore(); }
});

test("route: bad address → 400; POST → null (falls through); Solana address passes through un-lowercased", async () => {
  const e = env();
  assert.equal((await handleSmart(["smart", "orderly-account"], req("/smart/orderly-account?address=0xnope"), e, {})).status, 400);
  assert.equal(await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${W}`, "POST"), e, {}), null);
  let seenBody = null;
  const restore = withFetch(async (_url, opts) => {
    seenBody = JSON.parse(opts.body);
    return { status: 200, ok: true, json: async () => ({ success: true, data: { address: SOL, accounts: [] } }) };
  });
  try {
    const r = await handleSmart(["smart", "orderly-account"], req(`/smart/orderly-account?address=${SOL}`), e, {});
    assert.equal(r.status, 200);
    assert.equal((await r.json()).found, false);
    assert.equal(seenBody.address, SOL, "Solana base58 is case-sensitive — never lowercased");
  } finally { restore(); }
});

test("fetchOrderlyAccountState: posts accountState, 404 → null, other failures throw", async () => {
  const ok = await fetchOrderlyAccountState(W, {
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => LIVE_BODY }),
  });
  assert.equal(ok.success, true);
  const notFound = await fetchOrderlyAccountState(W, {
    fetchImpl: async () => ({ status: 404, ok: false, json: async () => ({}) }),
  });
  assert.equal(notFound, null);
  await assert.rejects(
    fetchOrderlyAccountState(W, { fetchImpl: async () => ({ status: 500, ok: false, json: async () => ({ success: false }) }) }),
    /orderly accountState 500/,
  );
});
