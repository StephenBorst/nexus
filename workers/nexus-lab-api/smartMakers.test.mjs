// Market makers don't vote on the Smart screens, and no strategy's input moves. No network: fetch is stubbed.
// Run: node --test workers/nexus-lab-api/smartMakers.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { warmBoard, handleSmart } from "./routes-smart.mjs";
import { COUNTED_KEY, MAKERS_KEY, MAKERS_MAX_AGE_MS, leanByCoin, readMakers, storeMakers } from "./smartMakers.mjs";
import { runOrderlyCrowd, CROWD_STATE_KEY, TRADERS_OI_URL } from "./orderlyCrowd.mjs";
import { countedWallets, tagMakers, wideWallets, MAKER_MIN_MARKETS, MAKER_RULE } from "../../app/lib/smartMakers.mjs";
import { consensusFromBoard } from "../../app/lib/smartConsensus.mjs";
import { marketSnapshot, marketTransitions } from "../../app/lib/marketAlerts.mjs";

console.error = () => {};
const T0 = Date.UTC(2027, 0, 1, 8, 17);
const kv = (m = {}) => ({ m, puts: [], down: false,
  async get(k) { if (this.down === k) throw new Error("kv down"); return m[k] ?? null; },
  async put(k, v) { this.puts.push(k); m[k] = v; } });
const ORD = ["a", "b", "c", "d"].map((c) => `0x${c.repeat(40)}`), SEED = Array.from({ length: 10 }, (_, i) => ({ a: `0x${String(i).repeat(40)}`, p: 1000 - i, r: 0.1 }));
const coins = (n) => Array.from({ length: n }, (_, i) => `C${i}`);
const held = (address, n, o = {}) => coins(n).map((c) => ({ address, symbol: `PERP_${c}_USDC`, side: "LONG", notional: "50", mark_price: "1", ...o }));
const envOf = (lab = {}) => ({ NEXUS_AGENT: kv(), LAB_STORE: kv({ "sm:watch": JSON.stringify({ seed: SEED }), "sm:orderly_coins": JSON.stringify(["BTC", ...coins(40)]), ...lab }) });
const makersRec = (wallets, at = T0) => ({ [MAKERS_KEY]: JSON.stringify({ at, wallets }) });

/** The board: every Orderly wallet short BTC. Hyperliquid wallet 0 is in `hlWide` markets and long BTC; wallets 1 and 2 are long BTC. */
async function build(env, at = T0, { hlWide = 20 } = {}) {
  const real = globalThis.fetch, now = Date.now; Date.now = () => at;
  const res = (b) => new Response(JSON.stringify(b));
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("orderly-dashboard")) return res({ data: { rows: ORD.map((a, i) => ({ address: a, account_id: `x${i}`, symbol: "PERP_BTC_USDC", holding: -1, holding_value: -90000, total_realized_pnl: "9", average_entry_price: "1" })) } });
    const i = SEED.findIndex((s) => s.a === JSON.parse(init.body).user);
    const list = i === 0 ? ["BTC", ...coins(hlWide - 1)] : i < 3 ? ["BTC"] : [];
    // All but BTC are under the $1,000 a screen shows: a market maker's small quotes still count as markets it is in.
    return res({ marginSummary: { accountValue: "1" }, assetPositions: list.map((c) => ({ position: { coin: c, szi: "1", positionValue: c === "BTC" ? "5000" : "10", entryPx: "1" } })) });
  };
  try { return await warmBoard(env, { sleep: async () => {}, now: at }); } finally { globalThis.fetch = real; Date.now = now; }
}
const ask = async (env, path) => { const r = await handleSmart(path.split("/"), new Request(`https://x/${path}`), env, { waitUntil() {} }); return { status: r.status, body: await r.json() }; };

test("15 markets is the line; small positions count, closed ones and a second account don't add up twice", () => {
  const rows = [...held("0xAA", 15), ...held("0xbb", 14), ...held("0xAA", 3, { side: "SHORT" }), ...held("0xcc", 20, { notional: "0" }), ...held("SoLanaKey", 16), ...held(null, 15, { account_id: "acct" })];
  assert.deepEqual(wideWallets(rows), { "0xaa": 15, SoLanaKey: 16, acct: 15 });
  assert.deepEqual(wideWallets(null), {});
  assert.equal(MAKER_MIN_MARKETS, 15);
  const t = tagMakers([{ source: "orderly", address: "0xAA", positions: [1] }, { source: "hl", address: "0xh", markets: 15, positions: [1] }, { source: "hl", address: "0xi", positions: Array(14) }], { "0xaa": 62 });
  assert.deepEqual(t.map((x) => x.maker), [62, 15, undefined]);
});

test("the screens' list leaves them out; the strategies' list and history don't move by one wallet", async () => {
  const wide = { [ORD[0]]: 62, [ORD[1]]: 101, [ORD[2]]: 29 };
  const plain = envOf(), env = envOf(makersRec(wide));
  await build(plain); const board = await build(env);
  for (const k of ["sm:consensus", "sm:hist:BTC"]) assert.equal(env.NEXUS_AGENT.m[k], plain.NEXUS_AGENT.m[k], `${k}: byte for byte what it was`);
  assert.deepEqual(JSON.parse(env.NEXUS_AGENT.m["sm:consensus"]).BTC, { side: "SHORT", count: 4, long: 3, short: 4 });
  const { status, body } = await ask(env, "smart/consensus");
  assert.equal(status, 200);
  assert.deepEqual(body, { consensus: { BTC: { side: "LONG", count: 2, long: 2, short: 1 } }, rule: MAKER_RULE, leftOut: 4, minMarkets: 15, updatedAt: T0 });
  // Still on the board, tagged, with everything else about them.
  assert.equal(board.traders.length, 14);
  assert.deepEqual(board.traders.filter((t) => t.maker).map((t) => t.maker), [62, 101, 29, 20]);
  assert.equal(countedWallets(board).length, 10);
  assert.deepEqual(consensusFromBoard(countedWallets(board)).rows.map((r) => [r.sym, r.side, r.count, r.against]), [["BTC", "LONG", 2, 1]], "the Smart tab works out the same answer");
});

test("nobody could say who the market makers are: unread, never the unfiltered count and never 'nobody holds it'", async () => {
  for (const lab of [{}, makersRec({}, T0 - MAKERS_MAX_AGE_MS - 1), { [MAKERS_KEY]: "{" }]) {
    const env = envOf(lab), board = await build(env);
    assert.equal(board.makerRule, undefined); assert.equal(countedWallets(board), null);
    assert.ok(!env.LAB_STORE.m[COUNTED_KEY]);
    assert.ok(env.NEXUS_AGENT.m["sm:hist:BTC"], "the strategies' history is recorded all the same");
    assert.deepEqual(await ask(env, "smart/consensus"), { status: 503, body: { error: "unread" } });
  }
  assert.deepEqual(await readMakers(kv(makersRec({}, T0 - MAKERS_MAX_AGE_MS)), T0), {}, "a day old still reads; an empty list is an answer");
  assert.equal(countedWallets({ traders: [], makerRule: "under-99" }), null, "another rule's tags aren't ours");
});

test("2 against 2 leans nowhere on a screen", async () => {
  const env = envOf(makersRec({ [ORD[0]]: 62, [ORD[1]]: 62 }));
  await build(env);
  assert.deepEqual((await ask(env, "smart/consensus")).body.consensus.BTC, { side: null, count: 2, long: 2, short: 2 });
  assert.equal(leanByCoin([{ address: "a", positions: [{ sym: "X", side: "LONG" }] }]).X, undefined);
});

test("the hourly position read hands its list over, asks Orderly nothing more, and a failed hand-over costs the recording nothing", async () => {
  const rows = [...held("0xAA", 30), ...["BTC", "ETH"].map((c) => ({ address: "0xbb", account_id: "b", symbol: `PERP_${c}_USDC`, side: "SHORT", notional: "5", mark_price: "1" }))];
  let calls = 0;
  const fetchImpl = async (url) => { calls++; return new Response(JSON.stringify(url === TRADERS_OI_URL ? { success: true, data: { rows: [{ symbol: "PERP_BTC_USDC", long_oi: 1, short_oi: -1 }] } } : { success: true, data: { rows, total_positions: rows.length } })); };
  const go = (env, onPositions) => runOrderlyCrowd(env, { lock: (_k, fn) => fn(), coins: ["BTC"], clock: () => T0, fetchImpl, sleep: async () => {}, onPositions });
  const env = envOf();
  assert.equal((await go(env, (r, t) => storeMakers(env.LAB_STORE, r, t))).ok, true);
  assert.equal(calls, 2);
  assert.deepEqual(JSON.parse(env.LAB_STORE.m[MAKERS_KEY]), { at: T0, wallets: { "0xaa": 30 } });
  const bad = envOf();
  assert.equal((await go(bad, () => { throw new Error("kv down"); })).ok, true);
  assert.ok(bad.NEXUS_AGENT.m[CROWD_STATE_KEY]);
  assert.match(readFileSync(new URL("./index.js", import.meta.url), "utf8"), /runOrderlyCrowd\(env, \{[^\n]*onPositions: \(rows, t\) => storeMakers\(env\.LAB_STORE, rows, t\)/);
});

test("the switch to the filtered list alerts nobody; a real flip after it still does", () => {
  const snap = (long, short, rule) => marketSnapshot("ETH", { smart: { consensus: { ETH: { long, short } }, ...(rule ? { rule } : {}) } });
  const a = marketTransitions("ETH", marketTransitions("ETH", null, snap(2, 9)).seen, snap(4, 1, MAKER_RULE));
  assert.deepEqual(a.events, []);
  assert.deepEqual([a.seen.smartSide, a.seen.smartRule], ["LONG", MAKER_RULE]);
  const unread = marketTransitions("ETH", a.seen, marketSnapshot("ETH", {}));
  assert.deepEqual([unread.events, unread.seen.smartRule], [[], MAKER_RULE]);
  assert.deepEqual(marketTransitions("ETH", unread.seen, snap(1, 5, MAKER_RULE)).events.map((e) => e.kind), ["CONSENSUS_FLIPPED"]);
});

test("the Smart tab with market makers unread: both agreement lines say so, neither says nobody agrees", () => {
  const src = readFileSync(new URL("../../app/pages/lab/SmartMoneyView.tsx", import.meta.url), "utf8");
  assert.match(src, /counted \? NO_CONSENSUS_LINE : "unread right now"/);
  assert.match(src, /board && !counted && <div[^\n]*MAKERS_UNREAD_LINE/);
  for (const fn of ["consensusFromBoard", "scoredWalletConsensus"]) assert.match(src, new RegExp(`${fn}\\(counted`), fn);
});

test("who reads what: strategies, graders and agents never touch the filtered list; no screen reads the unfiltered one", () => {
  const root = new URL("../../", import.meta.url);
  const files = ["app", "workers"].flatMap((d) => readdirSync(new URL(d, root), { recursive: true }).map((f) => `${d}/${f}`)).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !/node_modules|\.test\.mjs$/.test(f));
  const code = (f) => readFileSync(new URL(f, root), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
  const using = (re) => files.filter((f) => re.test(code(f))).map((f) => f.split("/").at(-1)).sort();
  assert.deepEqual(using(/["'`]sm:consensus["'`]/), ["index.js", "routes-smart.mjs"]);
  assert.match(code("workers/nexus-agent-brain/index.js"), /"sm:consensus"/, "the agents' own filter, as before");
  assert.doesNotMatch(code("workers/nexus-lab-api/index.js"), /"sm:consensus"/);
  assert.deepEqual(using(/smartMakers\.mjs/), ["SmartMoneyView.tsx", "assistantTools.ts", "index.js", "marketTable.mjs", "publishLens.mjs", "routes-smart.mjs", "smartMakers.mjs", "thesisRead.mjs"]);
});
