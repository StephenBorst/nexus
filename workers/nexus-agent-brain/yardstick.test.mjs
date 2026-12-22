// The deployed brain, one whole tick, with a fake KV and no network: the coin flip and the family-agreement bot get their
// signals from what the engines hold, nobody else does, and the brain writes only signals.
import { test } from "node:test";
import assert from "node:assert/strict";
import brain from "./index.js";
import { YARDSTICK_IDS, HOUSE_PAPER_IDS, yardstickConfig, housePaperConfig } from "../../app/lib/housePaper.mjs";
import { coinFlipAt } from "../../app/lib/yardstickBots.mjs";

const { coin_flip: FLIP, family_agreement: AGREE } = YARDSTICK_IDS;
async function tick(agents) {
  const m = new Map([["agent:users", JSON.stringify(Object.keys(agents))]]), puts = [];
  for (const [w, [config, position]] of Object.entries(agents)) {
    m.set(`agent:config:${w}`, JSON.stringify(config));
    m.set(`agent:state:${w}`, JSON.stringify({ active: true, current_position: position || null }));
  }
  const kv = { get: async (k) => m.get(k) ?? null, put: async (k, v) => { puts.push(k); m.set(k, v); } };
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 404 });
  try { await brain.scheduled({}, { NEXUS_AGENT: kv }, { waitUntil() {} }); } finally { globalThis.fetch = real; }
  return { signal: (w) => JSON.parse(m.get(`agent:signal:${w}`) || "null"), puts };
}
const held = (side, minAgo) => ({ paper: true, symbol: "PERP_SOL_USDC", direction: side, opened_at: Date.now() - minAgo * 60_000 });
const engine = (read, side, minAgo) => ({ [HOUSE_PAPER_IDS[read]]: [housePaperConfig(read), held(side, minAgo)] });

test("one tick: both yardsticks signal, a stranger on the same mode doesn't, no agent state is written", { timeout: 60_000 }, async () => {
  const stranger = "0x" + "2".repeat(40);
  const r = await tick({ ...engine("bb_rsi_momentum", "SHORT", 90), ...engine("session_fade", "SHORT", 12), [FLIP]: [yardstickConfig("coin_flip")], [AGREE]: [yardstickConfig("family_agreement")], [stranger]: [yardstickConfig("coin_flip")] });
  const f = r.signal(FLIP), pick = coinFlipAt(f.timestamp), a = r.signal(AGREE);
  assert.deepEqual([f.symbol, f.direction, f.sourceT], [`PERP_${pick.coin}_USDC`, pick.side, pick.t]);
  assert.deepEqual([a.symbol, a.direction, a.confidence], ["PERP_SOL_USDC", "SHORT", 70]);
  assert.ok(Date.now() - a.sourceT < 13 * 60_000, "stamped with the trade that made it two families");
  assert.equal(r.signal(stranger).direction, "NONE");
  assert.deepEqual(r.puts.filter((k) => k.startsWith("agent:") && !k.startsWith("agent:signal:")), []);
});

test("a yardstick that holds a trade gets no new signal; one family alone is no agreement", { timeout: 60_000 }, async () => {
  const r = await tick({ ...engine("session_fade", "SHORT", 12), [FLIP]: [yardstickConfig("coin_flip"), held("LONG", 5)], [AGREE]: [yardstickConfig("family_agreement")] });
  assert.equal(r.signal(FLIP), null);
  assert.equal(r.signal(AGREE).direction, "NONE", "the coin flip's own long is not counted either");
});
