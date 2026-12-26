// A closed live trade always reaches the ledger (tradeLog.mjs). No network: the database is a function.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { saveTrade, alreadySaved, resendUnsaved, queueUnsaved, UNSAVED_ALERT_TRIES, UNSAVED_MAX } from "./tradeLog.mjs";
import { REASON_FALLBACK, restoreReason } from "../../app/lib/tradeReason.mjs";

const ROW = { wallet_address: "0xaa", symbol: "PERP_ETH_USDC", direction: "LONG", pnl: -1, reason: "NO_STOP", strategy: "SWING · FUNDING_ONLY", closed_at: "2026-12-24T12:00:00.000Z", entry_order_id: 1, close_order_id: 2 };
const no = (code, status = 400) => ({ ok: false, status, text: JSON.stringify({ code, message: "x" }) }), YES = { ok: true, status: 201, text: "" };
const table = (rule) => { const rows = []; return { rows, req: async (m, p, b) => { if (m === "GET") return { ok: true, status: 200, text: JSON.stringify(rows.length ? [{ id: 1 }] : []) }; const r = rule(b); if (r.ok) rows.push(b); return r; } }; };

test("a table that takes the word gets the row exactly as it is", async () => {
  const t = table(() => YES); assert.deepEqual(await saveTrade(ROW, t.req), { saved: true, as: "full" }); assert.deepEqual(t.rows, [ROW]);
});

test("a check constraint, an enum or a short column refuses the word: whole row, known word, real reason kept", async () => {
  for (const code of ["23514", "22P02", "22001"]) {
    const t = table((b) => (b.reason === REASON_FALLBACK ? YES : no(code)));
    assert.equal((await saveTrade(ROW, t.req)).as, "mapped");
    assert.deepEqual(t.rows, [{ ...ROW, reason: REASON_FALLBACK, strategy: "SWING · FUNDING_ONLY · NO_STOP" }]);
    assert.deepEqual(restoreReason(t.rows[0]), ROW, "read back as the forced close it was");
  }
});

test("a missing column AND a refused word: the core row still lands", async () => {
  const t = table((b) => ("strategy" in b ? no("PGRST204") : b.reason === REASON_FALLBACK ? YES : no("23514")));
  assert.equal((await saveTrade(ROW, t.req)).as, "core_mapped"); assert.equal(t.rows.length, 1);
});

test("down, limited, a bad key or no answer: nothing else is tried, the row is for the queue", async () => {
  for (const r of [no("", 503), no("", 429), no("42501", 401), null]) {
    let n = 0; const req = async () => { n++; if (!r) throw new Error("timeout"); return r; };
    assert.equal((await saveTrade(ROW, req)).saved, false); assert.equal(n, 1);
  }
});

test("the queue: asks before it sends, says it once, slows down, keeps what isn't saved, and never sends blind", async () => {
  const down = async () => { throw new Error("down"); };
  let list = queueUnsaved(undefined, ROW), said = 0, asked = 0;
  for (let i = 0; i < 60; i++) { const r = await resendUnsaved(list, async () => { asked++; return down(); }); list = r.left; said += r.alert.length; }
  assert.equal(list.length, 1); assert.equal(said, 1); assert.ok(asked <= UNSAVED_ALERT_TRIES + 2, `${asked}`);
  const there = table(() => YES); there.rows.push(ROW);
  assert.deepEqual(await resendUnsaved(queueUnsaved([], ROW), there.req), { left: [], saved: 1, alert: [] }); assert.equal(there.rows.length, 1);
  let posts = 0; await resendUnsaved(queueUnsaved([], ROW), async (m) => { if (m === "POST") posts++; return no("", 500); }); assert.equal(posts, 0);
  assert.equal(await alreadySaved(ROW, async () => ({ ok: true, status: 200, text: "<html>" })), null);
  assert.equal(Array.from({ length: 80 }).reduce((l) => queueUnsaved(l, ROW), []).length, UNSAVED_MAX);
});

test("already on the record? the closing order says so; the closing time only for a row stored without one", async () => {
  const db = (rows, noColumn = false) => async (m, path) => {
    const q = [...new URL(`https://x${path}`).searchParams].filter(([k]) => !["select", "limit"].includes(k));
    if (noColumn && q.some(([k]) => k === "close_order_id")) return no("42703");
    return { ok: true, status: 200, text: JSON.stringify(rows.filter((r) => q.every(([k, v]) => (v === "is.null" ? r[k] == null : v === `eq.${r[k]}`)))) };
  };
  const mine = { ...ROW, close_order_id: 7 };
  assert.equal(await alreadySaved({ ...mine, closed_at: "2026-12-24T12:00:09.000Z" }, db([mine])), true, "same order, another clock");
  assert.equal(await alreadySaved(mine, db([{ ...mine, close_order_id: 8 }])), false, "same instant, another order");
  assert.equal(await alreadySaved(mine, db([{ ...mine, close_order_id: null }])), true, "stored without its order id");
  assert.equal(await alreadySaved(mine, db([{ ...mine, wallet_address: "0xbb" }])), false);
  assert.equal(await alreadySaved(mine, db([ROW], true)), true); assert.equal(await alreadySaved(mine, db([], true)), false);
  assert.equal(await alreadySaved({ ...ROW, close_order_id: null }, db([ROW])), true, "no order id at all: its time");
  for (const r of [no("", 503), no("", 400)]) assert.equal(await alreadySaved(mine, async () => r), null, "never a guess");
});

test("no reason the agent books can be lost to a fixed list: only index.js's one path writes the table", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.includes("rest/v1/agent_trades"), false); assert.equal(src.match(/saveTrade\(/g).length, 1); assert.equal(src.match(/await logAgentTrade\(address, state, env,/g).length, 2); assert.equal(src.match(/return logAgentTrade\(address, state, env, row\)/g).length, 1);
});
