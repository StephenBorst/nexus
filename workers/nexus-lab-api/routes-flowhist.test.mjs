// Run: node --test workers/nexus-lab-api/routes-flowhist.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleFlowHistory, FLOW_SERIES } from "./routes-flowhist.mjs";

const kv = (m) => ({ get: async (k) => (k in m ? m[k] : null) });
const req = (p) => new Request(`https://og.nexustradinglabs.com${p}`);
const call = async (p, env) => { const parts = p.split("/").filter(Boolean); const r = await handleFlowHistory(parts, req(p), env); return r && { status: r.status, body: await r.json() }; };

test("serves only the four flow series, by coin, read-only", async () => {
  const env = { NEXUS_AGENT: kv({ "sm:hist:ETH": JSON.stringify([{ t: 1, side: "LONG", long: 4, short: 1 }]), "agent:key:0xabc": "secret" }) };
  assert.deepEqual((await call("/agent/flow-history/sm/ETH", env)).body, { series: "sm", coin: "ETH", points: [{ t: 1, side: "LONG", long: 4, short: 1 }] });
  assert.deepEqual((await call("/agent/flow-history/sm/PERP_ETH_USDC", env)).body.coin, "ETH");
  assert.deepEqual((await call("/agent/flow-history/cvd/BTC", env)).body.points, [], "nothing recorded = an empty list");
  assert.equal((await call("/agent/flow-history/key/0xabc", env)).status, 400, "no other key can be named");
  assert.equal((await call("/agent/flow-history/sm/..%2Fx", env)).status, 400);
  assert.equal((await call("/agent/flow-history/sm/ETH", { NEXUS_AGENT: { get: async () => { throw new Error("down"); } } })).status, 503, "unread, never an empty series");
  assert.equal(await handleFlowHistory(["agent", "oi-history", "x"], req("/agent/oi-history/x"), env), null);
  assert.deepEqual(Object.keys(FLOW_SERIES), ["cvd", "spotcvd", "liq", "sm"]);
});

test("index.js routes it", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /handleFlowHistory\(parts, request, env\)/);
});
