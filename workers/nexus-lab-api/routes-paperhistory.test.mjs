// GET /intel/paper-history/:coin: the coin drawer's history is /proof's money, cut by coin. Fake KV; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePaperHistory, composePaperHistory, PAPER_HISTORY_KEY } from "./routes-paperhistory.mjs";
import { composeStory } from "./routes-story.mjs";
import { paperHistory, coinHistoryReply } from "../../app/lib/paperHistory.mjs";
import { historyOk, historyUrl } from "../../app/lib/feedSources.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";

const H = 3_600_000, NOW = Date.UTC(2026, 11, 24, 12), iso = (t) => new Date(t).toISOString();
const COINS = ["BTC", "ETH", "SOL"], sym = (c) => `PERP_${c}_USDC`;
const walletOf = (r) => (r.paperWallet || HOUSE_PAPER_IDS[r.axis]).toLowerCase();
const kv = () => { const m = new Map(), puts = []; return { m, puts, fail: () => false, async get(k) { if (this.fail(k)) throw new Error("kv 500"); return m.get(k) ?? null; }, async put(k, v) { puts.push(k); m.set(k, v); }, async delete(k) { m.delete(k); } }; };
function envOf(rowsOf = () => []) {
  const env = { NEXUS_AGENT: kv(), LAB_STORE: kv(), PAPER_TAKER_FEE_BPS: "2.5" };
  for (const r of REGISTERED_READS) {
    const rows = rowsOf(r.axis);
    env.NEXUS_AGENT.m.set(`agent:state:${walletOf(r)}`, JSON.stringify({ started_at: NOW - 40 * 24 * H, paper_trades: rows, paper_agg: { trades: rows.length }, current_position: null }));
  }
  for (const c of COINS) env.NEXUS_AGENT.m.set(`oi:hist:${sym(c)}`, JSON.stringify(Array.from({ length: 1200 }, (_, i) => ({ t: NOW - (1200 - i) * H, price: 100, funding: 0.0004, fp: 8 }))));
  return env;
}
const row = (c, side, exit, closedH, holdH = 8, more = {}) => ({ symbol: sym(c), direction: side, entry_price: 100, exit_price: exit, sl_percent: 2, qty: 1, pnl: 0, reason: exit > 100 === (side === "LONG") ? "TP" : "SL", opened_at: iso(NOW - (closedH + holdH) * H), closed_at: iso(NOW - closedH * H), ...more });
const ask = (env, coin, deps = {}) => handlePaperHistory(["intel", "paper-history", coin], new Request(`https://og.nexustradinglabs.com/intel/paper-history/${coin}`), env, { now: NOW, ...deps });

test("one trade by hand: move, both taker legs, funding, over its stop", async () => {
  // +3% on a 2% stop = +1.50R gross. Fees 2.5 bps × (1 + 1.03) = 5.075 bps; a long held 8h pays 4 bps. (300 − 9.075) ÷ 200.
  const h = await (await ask(envOf((a) => (a === "session_fade" ? [row("BTC", "LONG", 103, 24)] : [])), "BTC")).json();
  assert.ok(historyOk(h));
  assert.deepEqual([h.head, h.summary], ["1 closed · 1 strategy", { closed: "1 closed", record: "1 won · 0 lost", net: "+1.45R", tone: "up" }]);
  assert.equal(h.strategies[0].name, "NY open fade");
  assert.match(h.strategies[0].trades[0].line, /^long · target · 8h · Dec 23 · vol\u00a0unread$/);
  assert.match(h.note, /after taker fees and funding/);
  // A move too small to cover its costs is a LOSS, though its price moved the right way.
  const thin = await (await ask(envOf((a) => (a === "session_fade" ? [row("BTC", "LONG", 100.05, 24)] : [])), "BTC")).json();
  assert.deepEqual([thin.summary.record, thin.summary.net, thin.summary.tone], ["0 won · 1 lost", "−0.02R", "down"]);
});

test("the drawer's money IS /proof's: every strategy's net R across coins = its All time ÷ $100, same trades, same wins", async () => {
  let x = 11; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const book = new Map(REGISTERED_READS.map((r) => [r.axis, Date.parse(r.registeredAt) > NOW - 20 * 24 * H ? [] : Array.from({ length: Math.floor(rnd() * 12) }, () =>
    row(COINS[Math.floor(rnd() * 3)], rnd() > 0.5 ? "LONG" : "SHORT", 97 + rnd() * 6, 1 + Math.floor(rnd() * 300), 1 + Math.floor(rnd() * 60), rnd() > 0.95 ? { sl_percent: null } : {}))]));
  const env = envOf((a) => book.get(a));
  const story = await composeStory(env, { now: NOW });
  const replies = await Promise.all(COINS.map(async (c) => (await ask(env, c)).json()));
  const num = (s) => Number(s.replace("−", "-").replace("R", ""));
  let checked = 0;
  for (const b of story.board.rows) {
    const mine = replies.flatMap((r) => r.strategies.filter((s) => s.axis === b.axis));
    const [w, l] = mine.reduce((s, m) => { const [a, c] = m.record.split("-").map(Number); return [s[0] + a, s[1] + c]; }, [0, 0]);
    assert.equal(w + l, b.closed, `${b.axis}: the same trades`);
    if (!b.closed) continue;
    checked++;
    assert.ok(Math.abs(mine.reduce((s, m) => s + num(m.net), 0) - b.sort.all / 100) <= 0.005 * mine.length + 1e-9, `${b.axis}: the same money`);
    if (b.sort.win != null) assert.ok(b.rate.startsWith(`${Math.round((100 * w) / (w + l))}% won`), `${b.axis}: the same win rate`);
  }
  assert.ok(checked > 10, "a real book");
  for (const r of replies) {
    const nets = r.strategies.map((s) => num(s.net));
    assert.deepEqual(nets, [...nets].sort((a, b) => b - a), "best net R first");
    assert.ok(Math.abs(nets.reduce((a, b) => a + b, 0) - num(r.summary.net)) <= 0.005 * (nets.length + 1) + 1e-9, "the summary is its rows");
  }
});

test("unread is said: a cost, a strategy, the claims; none closed is only said when everything was read", async () => {
  const one = (a) => (a === "session_fade" ? [row("BTC", "LONG", 103, 24)] : []);
  const cost = envOf(one); cost.NEXUS_AGENT.fail = (k) => k.startsWith("oi:hist:") || k.startsWith("histarc:");
  const c = await (await ask(cost, "BTC")).json();
  assert.deepEqual([c.summary, c.head, c.leftOut], [null, "none read", "1 trade left out: a cost couldn’t be read."], "never priced as if funding were free");
  const bot = envOf(one); bot.NEXUS_AGENT.fail = (k) => k === `agent:state:${walletOf(REGISTERED_READS.find((r) => r.axis === "level_reclaim"))}`;
  assert.match((await (await ask(bot, "BTC")).json()).unread, /^1 strategy couldn’t be read/);
  assert.equal((await (await ask(bot, "SOL")).json()).head, "none read");
  assert.equal((await (await ask(envOf(one), "SOL")).json()).head, "none closed yet");
  const claims = envOf(one); claims.LAB_STORE.fail = (k) => k.includes("paperwallets");
  assert.equal((await ask(claims, "BTC")).status, 503);
});

test("one stored build answers every coin, made-up ones too; a mostly unread build is never stored", async () => {
  const env = envOf((a) => (a === "session_fade" ? [row("BTC", "LONG", 103, 24)] : []));
  let reads = 0; const get = env.NEXUS_AGENT.get; env.NEXUS_AGENT.get = function (k) { reads++; return get.call(this, k); };
  await ask(env, "BTC"); const built = reads;
  for (const c of ["ETH", "NOPE", "perp_btc_usdc", "%F0%9F%90%B8"]) assert.equal((await ask(env, c)).status, 200);
  assert.equal(reads, built, "no second build");
  assert.deepEqual([env.LAB_STORE.puts, env.NEXUS_AGENT.puts], [[PAPER_HISTORY_KEY], []]);
  assert.equal((await (await ask(env, "PERP_BTC_USDC")).json()).summary.closed, "1 closed");
  const bad = envOf(); bad.NEXUS_AGENT.fail = (k) => k.startsWith("agent:state:");
  assert.equal((await ask(bad, "BTC")).status, 200);
  assert.deepEqual(bad.LAB_STORE.puts, []);
  assert.equal(await handlePaperHistory(["intel", "paper-history"], new Request("https://x.y/"), env), null);
  assert.equal(historyUrl(""), null);
});

test("the lists are capped and say so; vol only when it wasn't normal", async () => {
  const env = envOf((a) => (a === "session_fade" ? Array.from({ length: 16 }, (_, i) => row("BTC", "SHORT", 97, i * 10 + 1)) : []));
  const h = coinHistoryReply(await composePaperHistory(env, { now: NOW }), "BTC");
  assert.deepEqual([h.trades.length, h.tradesNote, h.strategies[0].trades.length, h.strategies[0].link], [12, "Newest 12 of 16.", 5, "Newest 5 of 16. See them all"]);
  assert.equal(h.strategies[0].lastAt, iso(NOW - H));
  const line = (v) => paperHistory({ bots: [{ axis: "session_fade", rows: [row("BTC", "SHORT", 97, 24)] }], fundingBySymbol: { [sym("BTC")]: new Map(Array.from({ length: 60 }, (_, i) => [Math.round(NOW / H) - i, 0])) }, feeBps: 2.5, volAt: () => v, now: NOW }).coins.BTC?.trades[0].line;
  assert.equal(line("NORMAL"), "short · target · 8h · Dec 23");
  assert.equal(line("EXTREME"), "short · target · 8h · Dec 23 · vol\u00a0EXTREME");
});
