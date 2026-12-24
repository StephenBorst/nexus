// GET /intel/open-interest/:coin over the real recorders' key shapes. Run: node --test workers/nexus-lab-api/routes-venueoi.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { handleVenueOi } from "./routes-venueoi.mjs";
import { GPOS_STATE_KEY, hlKey } from "./globalPositioning.mjs";
import { okxOiKey, OKX_OI_COINS } from "./okxOi.mjs";
import { VENUE_OI_COINS } from "../../app/lib/venueOi.mjs";

const H = 3600_000, T = Date.UTC(2026, 11, 26, 12, 20);
const store = (m) => ({ m, puts: 0, async get(k) { return m[k] ?? null; }, async put() { this.puts++; } });
const hours = (n, f) => Array.from({ length: n }, (_, i) => f(T - (n - 1 - i) * H, i));
const full = () => {
  const hl = hours(25, (t, i) => ({ t: t - 17 * 60_000, oi: i ? 220 : 200, mark: 10, funding: 0, premium: 0, vol: 1 }));
  return {
    "oi:hist:PERP_BTC_USDC": JSON.stringify(hours(25, (t, i) => ({ t: t - 19 * 60_000, price: 10, oi: i ? 90 : 100, funding: 0 }))),
    [hlKey("BTC", "2026Q4")]: JSON.stringify(hl),
    [GPOS_STATE_KEY]: JSON.stringify({ at: T, hl: { coins: { BTC: { chunks: { "2026Q4": 25 }, last: hl.at(-1) } } }, okxFunding: {} }),
    [okxOiKey("BTC")]: JSON.stringify(hours(25, (t, i) => ({ t: t - 20 * 60_000 - H, coin: i ? 303 : 300, usd: 3000 }))),
  };
};
const get = async (kv, path = "BTC", method = "GET") => {
  const res = await handleVenueOi(["intel", "open-interest", path], new Request("https://og.nexustradinglabs.com/x", { method }), { NEXUS_AGENT: kv }, { now: T });
  return res && { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
};

test("three venues, each from its own recording and with its own change; OKX is dated by its bar's end; nothing is written", async () => {
  const kv = store(full()), r = await get(kv, "btc");
  assert.deepEqual([r.status, r.cache, r.body.unread], [200, "public, max-age=60", []]);
  assert.deepEqual(r.body.venues, {
    orderly: { at: T - 19 * 60_000, coins: 90, usd: 900, changePct: -10 },
    hyperliquid: { at: T - 17 * 60_000, coins: 220, usd: 2200, changePct: 10 },
    okx: { at: T - 20 * 60_000, coins: 303, usd: 3000, changePct: 1 },
  });
  assert.equal(kv.puts, 0);
});

test("one unread series is named and the others serve; all unread = 503; neither is cached", async () => {
  const kv = store(full()), read = kv.get.bind(kv);
  kv.get = async (k) => { if (k === GPOS_STATE_KEY) throw new Error("kv down"); return read(k); };
  const one = await get(kv);
  assert.deepEqual([one.status, one.cache, one.body.unread, one.body.venues.hyperliquid, one.body.venues.okx.coins], [200, null, ["hyperliquid"], null, 303]);
  kv.get = async () => { throw new Error("kv down"); };
  const none = await get(kv);
  assert.deepEqual([none.status, none.cache], [503, null]);
});

test("nothing recorded yet = null, not unread and not zero; an Orderly 0 is unread; another coin is 404", async () => {
  assert.deepEqual((await get(store({}))).body.venues, { orderly: null, hyperliquid: null, okx: null });
  const zero = await get(store({ "oi:hist:PERP_BTC_USDC": JSON.stringify([{ t: T - H, price: 10, oi: 7 }, { t: T, price: 10, oi: 0 }]) }));
  assert.deepEqual(zero.body.venues.orderly, { at: T - H, coins: 7, usd: 70, changePct: null });
  assert.equal((await get(store({}), "NOPE")).status, 404);
  assert.equal(await get(store({}), "BTC", "POST"), null);
});

test("the panel's coin list is the recorders' own", () => {
  assert.deepEqual([...VENUE_OI_COINS].sort(), [...OKX_OI_COINS].sort());
});
