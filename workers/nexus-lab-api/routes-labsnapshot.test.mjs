// GET /lab/snapshot (routes-labsnapshot.mjs, Live Spine S3). Run: node --test workers/nexus-lab-api/routes-labsnapshot.test.mjs
// No network: every source is the injected dispatch; the per-location cache is a Map.
import test from "node:test";
import assert from "node:assert/strict";
import { handleLabSnapshot, readPart, SNAPSHOT_SOURCES } from "./routes-labsnapshot.mjs";
import { parseHave, mergeSnapshot, partData, partStale, snapshotRequest, PICK } from "../../app/lib/labSnapshot.mjs";

const ORIGIN = "https://trade.nexustradinglabs.com";
const req = (path, method = "GET") => new Request(`https://og.nexustradinglabs.com${path}`, { method, headers: { origin: ORIGIN } });
const reply = (status, body) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const BOARD = {
  asOf: "2026-12-11T11:53:00Z",
  axes: [{ name: "btc_lead_lag", label: "BTC leads", big: Array(50).fill(1) }],
  pipeline: { reads: [
    { axis: "btc_lead_lag", stage: "PAPER", registeredAt: "2026-11-08T00:00:00Z", numbers: { events: 198 } },
    { axis: "level_reclaim", stage: "REGISTERED", registeredAt: "2026-10-17T00:00:00Z", numbers: { events: 40 } },
  ] },
};
const SOURCES = () => ({
  "/intel/axis-backtest": () => reply(200, BOARD),
  "/signals/paper-counts": () => reply(200, { ok: true, asOf: new Date().toISOString(), runs: { btc_lead_lag: { count: 14, target: 30 }, level_reclaim: { count: 31, target: 30 } } }),
  "/ops/halt": () => reply(200, { halted: false }),
  "/agents/live": () => reply(200, { count: 1, positions: [{ mark_price: Math.random() }] }),
  "/signals/paper-judge/btc_lead_lag": () => reply(200, { ok: true, asOf: new Date().toISOString(), recorded: false, verdict: "PENDING", count: 14 }),
  "/signals/paper-judge/level_reclaim": () => reply(404, { ok: false, error: "no_judgment", axis: "level_reclaim" }),
});
function setup(over = {}) {
  const src = { ...SOURCES(), ...over };
  const asked = [];
  const dispatch = async (path) => { asked.push(path); const f = src[path]; if (!f) return reply(404, { error: "not found" }); return f(); };
  return { asked, dispatch };
}
const memCache = () => {
  const m = new Map();
  return { m, match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined), put: async (k, r) => { m.set(k, await r.text()); } };
};
const get = (deps, have) => handleLabSnapshot(["lab", "snapshot"], req(`/lab/snapshot${have ? `?have=${encodeURIComponent(have)}` : ""}`), {}, { cache: null, ...deps });
const haveOf = (body) => Object.entries(body.parts).filter(([, p]) => p.etag).map(([n, p]) => `${n}:${p.etag}`).join(",");

test("not our route → null; only GET", async () => {
  const { dispatch } = setup();
  assert.equal(await handleLabSnapshot(["lab", "0xabc"], req("/lab/0xabc"), {}, { dispatch, cache: null }), null);
  assert.equal(await handleLabSnapshot(["lab", "snapshot", "x"], req("/lab/snapshot/x"), {}, { dispatch, cache: null }), null);
  const post = await handleLabSnapshot(["lab", "snapshot"], req("/lab/snapshot", "POST"), {}, { dispatch, cache: null });
  assert.equal(post.status, 405);
});

test("first read: every part whole, each with its etag; judgments only for reads whose block needs one", async () => {
  const { dispatch, asked } = setup();
  const r = await get({ dispatch });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.match(r.headers.get("ETag"), /^"[0-9a-f]{16}"$/);
  const body = await r.json();
  assert.deepEqual(Object.keys(body.parts).sort(), ["board", "counts", "halt", "judge.btc_lead_lag", "judge.level_reclaim", "live"]);
  for (const p of Object.values(body.parts)) assert.match(p.etag, /^[0-9a-f]{16}$/);
  assert.deepEqual(body.parts.live.data, { count: 1 });
  assert.equal(body.parts.board.data.axes[0].big, undefined, "the board is slimmed");
  assert.deepEqual(body.parts["judge.level_reclaim"].data, { ok: false, error: "no_judgment", axis: "level_reclaim" }, "no judgment page is a read, not a failure");
  assert.equal(body.parts["judge.btc_lead_lag"].data.asOf, undefined);
  assert.deepEqual(asked.filter((p) => !p.startsWith("/signals/paper-judge")).sort(), Object.values(SNAPSHOT_SOURCES).sort());
});

test("nothing changed: 304, no body, CORS + ETag kept (asOf and live marks moving doesn't count as a change)", async () => {
  const { dispatch } = setup();
  const first = await (await get({ dispatch })).json();
  const r = await get({ dispatch }, haveOf(first));
  assert.equal(r.status, 304);
  assert.equal(await r.text(), "");
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(r.headers.get("ETag"), `"${first.etag}"`);
});

test("one part moved: 200 with only that part's body; the rest come back { unchanged }", async () => {
  const s1 = setup();
  const first = await (await get({ dispatch: s1.dispatch })).json();
  const s2 = setup({ "/ops/halt": () => reply(200, { halted: true, since: 5, reason: "drill" }) });
  const body = await (await get({ dispatch: s2.dispatch }, haveOf(first))).json();
  assert.deepEqual(body.parts.halt.data, { halted: true, since: 5, reason: "drill" });
  for (const n of ["board", "counts", "live", "judge.btc_lead_lag", "judge.level_reclaim"]) assert.equal(body.parts[n].unchanged, true, n);
  assert.equal(body.parts.board.data, undefined, "no body for what the client holds");
  const merged = mergeSnapshot(mergeSnapshot(null, 200, first), 200, body);
  assert.deepEqual(partData(merged, "board"), first.parts.board.data);
  assert.equal(partData(merged, "halt").halted, true);
});

test("a slice whose store read fails is named unread — never an empty list, never dropped — and the rest still serve", async () => {
  const { dispatch } = setup({
    "/signals/paper-counts": () => reply(503, { ok: false, error: "claims_unread" }),
    "/ops/halt": () => { throw new Error("KV down"); },
    "/agents/live": () => reply(200, { count: 0, positions: [], unread: ["humans"] }),
  });
  const r = await get({ dispatch });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.deepEqual(body.parts.counts, { unread: true, reason: "answered 503" });
  assert.deepEqual(body.parts.halt, { unread: true, reason: "didn’t answer" });
  assert.deepEqual(body.parts.live, { unread: true, reason: "answered with something unexpected" }, "a list it couldn't read = the part is unread, never a 0");
  assert.ok(body.parts.board.data, "the board still serves");
  assert.deepEqual(Object.keys(body.parts).filter((n) => n.startsWith("judge.")), ["judge.btc_lead_lag"], "counts unread: judged by stage alone");
  for (const p of Object.values(body.parts)) assert.ok(p.data != null || p.unread, "every part is data or unread");
});

test("a part that goes unread after a good read: 200 (never a 304), and the client keeps its last data, marked", async () => {
  const s1 = setup();
  const first = await (await get({ dispatch: s1.dispatch })).json();
  const held = mergeSnapshot(null, 200, first);
  const s2 = setup({ "/signals/paper-counts": () => reply(503, { ok: false }) });
  const r = await get({ dispatch: s2.dispatch }, new URL(snapshotRequest("https://og.nexustradinglabs.com/lab/snapshot", held)).searchParams.get("have"));
  assert.equal(r.status, 200);
  const next = mergeSnapshot(held, 200, await r.json());
  assert.deepEqual(partData(next, "counts"), first.parts.counts.data);
  assert.equal(partStale(next, "counts"), true);
  assert.equal(next.parts.board, held.parts.board, "unchanged parts keep the same object");
});

test("the board unread: the judgments this device holds are still read and said, never dropped with the board", async () => {
  const s1 = setup();
  const first = await (await get({ dispatch: s1.dispatch })).json();
  const s2 = setup({ "/intel/axis-backtest": () => reply(503, { error: "scoreboard_unavailable" }) });
  const body = await (await get({ dispatch: s2.dispatch }, haveOf(first))).json();
  assert.deepEqual(body.parts.board, { unread: true, reason: "answered 503" });
  assert.equal(body.parts["judge.btc_lead_lag"].unchanged, true);
  assert.equal(body.parts["judge.level_reclaim"].unchanged, true);
});

test("a slow source: the part says 'too slow' now, and its good read lands in the cache for the next request", async () => {
  const cache = memCache();
  let release;
  const gate = new Promise((r) => { release = r; });
  const waits = [];
  const { dispatch } = setup({ "/signals/paper-judge/btc_lead_lag": async () => { await gate; return reply(200, { ok: true, verdict: "PENDING" }); } });
  const r = await handleLabSnapshot(["lab", "snapshot"], req("/lab/snapshot"), {}, { dispatch, cache, timeoutMs: 20, waitUntil: (p) => waits.push(p) });
  const body = await r.json();
  assert.deepEqual(body.parts["judge.btc_lead_lag"], { unread: true, reason: "too slow this time" });
  release();
  await Promise.all(waits);
  const again = await (await handleLabSnapshot(["lab", "snapshot"], req("/lab/snapshot"), {}, { dispatch: async () => { throw new Error("should read the cache"); }, cache, timeoutMs: 20 })).json();
  assert.deepEqual(again.parts["judge.btc_lead_lag"].data, { ok: true, verdict: "PENDING" });
  assert.ok(again.parts.board.data, "every good part was shared from the cache");
});

test("a failed read is never cached: the next request reads the source again", async () => {
  const cache = memCache();
  let n = 0;
  const pick = PICK.halt;
  const dispatch = async () => { n++; return n === 1 ? reply(500, { error: "x" }) : reply(200, { halted: false }); };
  assert.deepEqual(await readPart("halt", "/ops/halt", pick, { dispatch, cache }), { unread: true, reason: "answered 500" });
  assert.equal(cache.m.size, 0);
  assert.deepEqual(await readPart("halt", "/ops/halt", pick, { dispatch, cache }), { data: { halted: false } });
  assert.equal(cache.m.size, 1);
  assert.deepEqual(await readPart("halt", "/ops/halt", pick, { dispatch: async () => { throw new Error("cached"); }, cache }), { data: { halted: false } });
});

test("have is bounded and malformed pairs are ignored", () => {
  const many = Array.from({ length: 200 }, (_, i) => `judge.r${i}:0123456789abcdef`).join(",");
  assert.equal(parseHave(many).size, 64);
});
