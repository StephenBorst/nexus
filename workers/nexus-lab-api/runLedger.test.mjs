// The permanent trade ledger (app/lib/runLedger.mjs + ./runLedger.mjs): backfill, growth past 50 and 500 trades, the
// chain-log repair, and no failed read ever turned into a lost row. Fake KV; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runLedger, readLedgerRows, withFullRecord, ledgerWallets, LEDGER_MANIFEST_KEY } from "./runLedger.mjs";
import { ledgerChunkKey, ledgerRowKey, withLedgerRows, needsLedger, LEDGER_CHUNK } from "../../app/lib/runLedger.mjs";
import { nextPaperHead, verifyPaperLog, paperSeqKey, GENESIS_HEAD } from "../../app/lib/paperLedger.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS } from "../../app/lib/housePaper.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { handlePaperRun, buildPaperCounts } from "./routes-paperrun.mjs";
import { liveJudgment } from "./paperJudge.mjs";

const H = 3600000, T0 = Date.UTC(2026, 10, 20, 1);
const READ = "session_fade", W = HOUSE_PAPER_IDS[READ], SK = `agent:state:${W}`;
const lock = (_k, fn) => fn();
function kv() {
  const m = new Map(), puts = [];
  return { m, puts, fail: null, reads: 0,
    async get(k) { this.reads++; if (this.fail && k.startsWith(this.fail)) throw new Error("kv 500"); return m.get(k) ?? null; },
    async put(k, v) { if (this.failPut && k.startsWith(this.failPut)) throw new Error("kv 429"); puts.push(k); m.set(k, v); } };
}
const iso = (t) => new Date(t).toISOString();
const row = (n) => ({ id: `paper_${n}`, symbol: "PERP_ETH_USDC", direction: n % 2 ? "LONG" : "SHORT", entry_price: 100, exit_price: n % 3 ? 98 : 103, qty: 1,
  pnl: n % 3 ? -2 : 3, reason: n % 3 ? "SL" : "TP", opened_at: iso(T0 + n * 2 * H), closed_at: iso(T0 + (n * 2 + 1) * H), sl_percent: 2, tp_percent: 3 });
/** exec's state after `n` closed trades: the last 50, newest first, and the lifetime count. */
const stateAt = (n, over = {}) => ({ started_at: T0, paper_seq: n, paper_agg: { trades: n, wins: Math.floor(n / 3) }, current_position: null,
  paper_trades: Array.from({ length: Math.min(50, n) }, (_, i) => row(n - i)), ...over });
const envOf = () => ({ NEXUS_AGENT: kv(), LAB_STORE: kv() });
const setState = (env, s) => env.NEXUS_AGENT.m.set(SK, JSON.stringify(s));
const ids = (rows) => rows.map((r) => Number(r.id?.slice(6)));
const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

test("the first run stores everything the window holds; a run with nothing new writes nothing", async () => {
  const env = envOf(); setState(env, stateAt(36));
  const r = await runLedger(env, { lock });
  assert.deepEqual([r.ok, r.added, r.short], [true, 36, []]);
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(36), "every row, oldest first, whole");
  assert.deepEqual((await readLedgerRows(env, W))[0], row(1), "the full row: stop and target distances included");
  const n = env.LAB_STORE.puts.length;
  assert.equal((await runLedger(env, { lock })).added, 0);
  assert.equal(env.LAB_STORE.puts.length, n);
  assert.deepEqual(env.NEXUS_AGENT.puts, [], "exec's state is never written");
});

test("past 50, past a full chunk: nothing dropped, a full chunk never written again", async () => {
  const env = envOf();
  for (let n = 20; n <= 1230; n += 30) { setState(env, stateAt(n)); assert.equal((await runLedger(env, { lock })).ok, true); }
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(1220));
  assert.equal(JSON.parse(env.LAB_STORE.m.get(ledgerChunkKey(W, 0))).length, LEDGER_CHUNK);
  const before = env.LAB_STORE.puts.length;
  setState(env, stateAt(1225)); await runLedger(env, { lock });
  assert.deepEqual(env.LAB_STORE.puts.slice(before), [ledgerChunkKey(W, 2), LEDGER_MANIFEST_KEY]);
});

test("a run cut short before the manifest is repeated without doubling a row, across a chunk edge", async () => {
  const env = envOf();
  for (let n = 40; n <= 480; n += 40) { setState(env, stateAt(n)); await runLedger(env, { lock }); }
  setState(env, stateAt(510));
  env.LAB_STORE.failPut = LEDGER_MANIFEST_KEY;
  await assert.rejects(runLedger(env, { lock }));
  env.LAB_STORE.failPut = null;
  setState(env, stateAt(515));
  assert.equal((await runLedger(env, { lock })).ok, true);
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(515));
});

test("a chunk that can't be read is an error, never an empty ledger written over it", async () => {
  const env = envOf(); setState(env, stateAt(45)); await runLedger(env, { lock });
  const stored = env.LAB_STORE.m.get(ledgerChunkKey(W, 0));
  setState(env, stateAt(48)); env.LAB_STORE.fail = "pledger:v1:";
  const r = await runLedger(env, { lock });
  assert.equal(r.ok, false); assert.equal(r.failed.length, 1);
  assert.equal(env.LAB_STORE.m.get(ledgerChunkKey(W, 0)), stored);
  env.LAB_STORE.fail = "pledger:manifest";
  await assert.rejects(runLedger(env, { lock }), /series_unread/);
  env.LAB_STORE.fail = null; await runLedger(env, { lock });
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(48));
});

async function chainLog(env, n) {
  let head = GENESIS_HEAD;
  for (let seq = 1; seq <= n; seq++) {
    head = await nextPaperHead(head, seq, row(seq));
    env.NEXUS_AGENT.m.set(paperSeqKey(W, seq), JSON.stringify({ seq, row: row(seq), head }));
  }
}

test("rows that rolled out of the window unseen come back from exec's chain log; ones it lacks are named", async () => {
  const env = envOf(); setState(env, stateAt(30)); await runLedger(env, { lock });
  await chainLog(env, 110);
  setState(env, stateAt(110));
  const r = await runLedger(env, { lock });
  assert.deepEqual([r.ok, r.short], [true, []]);
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(110));
  const gap = envOf(); setState(gap, stateAt(60)); // no chain log at all
  const g = await runLedger(gap, { lock });
  assert.deepEqual(g.short, [W], "10 rows missing: said, not hidden");
});

test("the chain log's extra fields change no head: old and new rows verify as one chain", async () => {
  const { sl_percent: _s, tp_percent: _t, id: _i, ...old } = row(1);
  assert.equal(await nextPaperHead(GENESIS_HEAD, 1, old), await nextPaperHead(GENESIS_HEAD, 1, row(1)));
  const h1 = await nextPaperHead(GENESIS_HEAD, 1, old), h2 = await nextPaperHead(h1, 2, row(2));
  assert.equal((await verifyPaperLog([{ seq: 1, row: old, head: h1 }, { seq: 2, row: row(2), head: h2 }])).ok, true);
});

test("a reset keeps what came before in the ledger and out of the new record", async () => {
  const env = envOf(); setState(env, stateAt(12)); await runLedger(env, { lock });
  const at = T0 + 12 * 2 * H + 1.5 * H;
  const s = { ...stateAt(14), paper_trades: [row(14), row(13)], paper_agg: { trades: 2 }, paper_reset_at: at };
  setState(env, s); await chainLog(env, 14); await runLedger(env, { lock });
  assert.deepEqual(ids(await readLedgerRows(env, W)), upTo(14));
  assert.equal(needsLedger(s), false, "the new record fits the window");
});

test("readers: no extra read under 50; past it the run page, the counts and the judge see every trade", async () => {
  const env = envOf();
  for (const n of [40, 80]) { setState(env, stateAt(n)); await runLedger(env, { lock }); }
  const small = stateAt(50); const reads = env.LAB_STORE.reads;
  assert.equal(await withFullRecord(env, W, small), small);
  assert.equal(env.LAB_STORE.reads, reads);
  const body = await (await handlePaperRun(["signals", "paper-run", READ], new Request("https://x/"), env)).json();
  assert.deepEqual([body.count, body.trades.length, body.windowed, body.trades[0].n], [80, 80, false, 1]);
  assert.equal(body.tally.win + body.tally.loss, 80);
  const counts = await buildPaperCounts(env);
  assert.equal(counts[READ].exits.target + counts[READ].exits.stop, 80);
  const j = await liveJudgment(env, READ, { eventsFor: async () => [], nowMs: T0 + 400 * H });
  assert.notEqual(j.verdict, "LOST", "the first 30 are read from the ledger");
  env.LAB_STORE.fail = "pledger:v1:";
  const w = await (await handlePaperRun(["signals", "paper-run", READ], new Request("https://x/"), env)).json();
  assert.deepEqual([w.count, w.windowed, w.exits], [80, true, null], "unread: the window, marked partial");
  await assert.rejects(liveJudgment(env, READ, { eventsFor: async () => [], nowMs: T0 + 400 * H }), /series_unread/);
});

test("the window's own copy of a row wins and nothing is doubled", () => {
  const s = stateAt(60), merged = withLedgerRows(s, upTo(60).map((n) => ({ ...row(n), id: undefined })));
  assert.equal(merged.paper_trades.length, 60);
  assert.equal(merged.paper_trades[0].id, "paper_60");
  assert.equal(new Set(merged.paper_trades.map(ledgerRowKey)).size, 60);
});

test("every bot is kept: own wallets, claims, house and wide runs; the job runs before the judge", () => {
  const all = new Set(ledgerWallets({ x: { wallet: "0xABC" } }));
  for (const w of [...Object.values(HOUSE_PAPER_IDS), ...Object.values(HOUSE_PAPER_WIDE_IDS), ...REGISTERED_READS.map((r) => r.paperWallet).filter(Boolean), "0xabc"]) assert.ok(all.has(w.toLowerCase()));
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /if \(minute === LEDGER_RUN_MINUTE\)[\s\S]{0,500}if \(r\.ok\) await stampJob\(env, "ledger"\)/);
});

test("a person's own paper agent is kept too; repairs share one read budget and wait their turn, never half-stored", async () => {
  const env = envOf(), U = "0x" + "a".repeat(40), V = "0x" + "b".repeat(40);
  env.NEXUS_AGENT.m.set("agent:users", JSON.stringify([U, V]));
  env.NEXUS_AGENT.m.set(`agent:state:${U}`, JSON.stringify(stateAt(30)));
  assert.equal((await runLedger(env, { lock })).ok, true);
  assert.deepEqual(ids(await readLedgerRows(env, U)), upTo(30));
  // both rolled past rows the ledger never saw; together they need more log reads than one run allows
  for (const [w, n] of [[U, 330], [V, 260]]) {
    env.NEXUS_AGENT.m.set(`agent:state:${w}`, JSON.stringify(stateAt(n)));
    for (const i of upTo(n)) env.NEXUS_AGENT.m.set(paperSeqKey(w, i), JSON.stringify({ row: row(i) }));
  }
  const first = await runLedger(env, { lock });
  assert.deepEqual([first.ok, first.deferred.length, first.short], [true, 1, []]);
  const waiting = first.deferred[0];
  assert.equal((await readLedgerRows(env, waiting)).length, waiting === U ? 30 : 0, "nothing half-written");
  const second = await runLedger(env, { lock });
  assert.deepEqual([second.deferred, second.short], [[], []]);
  assert.deepEqual(ids(await readLedgerRows(env, U)), upTo(330));
  assert.deepEqual(ids(await readLedgerRows(env, V)), upTo(260));
});
