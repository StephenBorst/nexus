// GET /signals/strategies: both sources come from this worker's own routes; what can't be read is said. No network.
import test from "node:test";
import assert from "node:assert/strict";
import { handleStrategies } from "./routes-strategies.mjs";
import { marketStory } from "../../app/lib/marketStory.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

const story = marketStory({ bots: REGISTERED_READS.map((r) => ({ axis: r.axis, name: r.axis.replaceAll("_", " "), direction: r.side, rows: [], open: null, since: 1 })), fundingBySymbol: {}, feeBps: 2.5, pairs: [], now: 1_798_000_000_000 });
const board = { pipeline: { reads: [{ axis: "rsi_reset_deep", numbers: { beatsRandomPct: 61.2, events: 9 } }] }, axes: [] };
const ask = async (answers, { method = "GET", path = "signals/strategies", periods = async () => ({ PERP_BTC_USDC: 8 }) } = {}) => {
  const asked = [];
  const dispatch = async (p) => { asked.push(p); const a = answers[p]; return a ? Response.json(a) : Response.json({ error: "x" }, { status: 503 }); };
  const res = await handleStrategies(path.split("/"), new Request(`https://og.nexustradinglabs.com/${path}`, { method }), {}, { dispatch, cache: null, periods });
  return { res, asked, body: res && await res.json() };
};

test("reads /proof's two sources, and any site may read it", async () => {
  const { res, asked, body } = await ask({ "/signals/story": story, "/intel/axis-backtest": board });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(asked, ["/signals/story", "/intel/axis-backtest"]);
  assert.deepEqual([body.builtAt, body.unread], [story.builtAt, []]);
  const rsi = body.strategies.find((s) => s.id === "rsi_reset_deep");
  assert.deepEqual([rsi.record.signalsBeatRandomPct, rsi.setup.coinsWatched], [61, ["BTC"]]);
});

test("the comparison or the market list unread: the list still serves and names them", async () => {
  const { res, body } = await ask({ "/signals/story": story }, { periods: async () => null });
  assert.equal(res.status, 200);
  assert.deepEqual(body.unread, ["signalsBeatRandomPct", "coinsNotListedNow"]);
});

test("the records unread: 503, never an empty list; other paths and methods aren't ours", async () => {
  const { res, body } = await ask({ "/intel/axis-backtest": board });
  assert.deepEqual([res.status, body.error, body.strategies], [503, "strategies_unread", undefined]);
  assert.equal((await ask({}, { path: "signals/strategies/x" })).res, null);
  assert.equal((await ask({}, { method: "POST" })).res, null);
});
