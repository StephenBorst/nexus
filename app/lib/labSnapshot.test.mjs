// The Lab snapshot's shared rules (Live Spine S3): the slim board, each part's pick, etags, 304 / unchanged parts, unread
// parts kept and named, and the feed speaking the conditional protocol. No network: fetch is injected.
import test from "node:test";
import assert from "node:assert/strict";
import {
  slimBoard, PICK, pickJudge, judgeReads, parseHave, etagOf, snapshotReply, snapshotRequest, mergeSnapshot, snapshotOk,
  partData, partStale, SNAPSHOT_VERSION, JUDGE_PREFIX,
} from "./labSnapshot.mjs";
import { shelfRows } from "./strategyShelf.mjs";
import { readLabels, paperRows } from "./agentShowcase.mjs";
import { readBlock } from "./readBlock.mjs";
import { createLabFeed } from "./labFeed.mjs";
import { GRADED_EXIT_AXIS as WATCHED_EXIT_AXIS } from "./pipelineWatch.mjs";
import { GRADED_EXIT_AXIS } from "./labSnapshot.mjs";

test("the graded-exit axis the slim board keeps whole is the watcher's own", () => {
  assert.equal(GRADED_EXIT_AXIS, WATCHED_EXIT_AXIS);
});

const NOW = Date.parse("2026-12-11T12:00:00Z");
const BOARD = {
  asOf: "2026-12-11T11:53:00Z",
  config: { big: "x".repeat(2000) },
  coins: Array.from({ length: 50 }, (_, i) => ({ coin: `C${i}`, series: Array(40).fill(i) })),
  regimeWindow: { regime: { counts: { UP: 12, DOWN: 9, FLAT: 3 } } },
  axes: [
    { name: "btc_lead_lag", label: "BTC leads, alts follow", verdict: "PROMISING", horizons: Array(30).fill({ h: 4 }) },
    { name: "level_reclaim", label: "Level reclaim", verdict: "NOISE", oos: { r: { hitRate: 0.5 } } },
    { name: "basis_x_cvd", label: "Basis × CVD", verdict: "PREDICTIVE", exitGraded: { oos: { samples: 12, netBps: 8 } }, random: { bySide: { LONG: { pctBeaten: 70 } } }, regimeWindow: { trades: 4 } },
  ],
  holdout: { axes: [{ name: "basis_x_cvd", regimeWindow: { trades: 2 } }, { name: "btc_lead_lag", huge: Array(100).fill(1) }] },
  pipeline: {
    reads: [
      { axis: "btc_lead_lag", stage: "PAPER", next: "30 closed paper trades", registeredAt: "2026-11-08T00:00:00Z", numbers: { events: 198, meanR: 0.3 }, paperWallet: "0x1f74" },
      { axis: "level_reclaim", stage: "REGISTERED", next: "5 more out-of-sample events", registeredAt: "2026-10-17T00:00:00Z", numbers: { events: 40 } },
      { axis: "funding_basis_split", stage: "REGISTERED", next: "mean R > 0", registeredAt: "2026-11-08T00:00:00Z", numbers: { events: 60 } },
    ],
    rules: { leadMinEvents: 30 },
  },
};
const COUNTS = { runs: { btc_lead_lag: { count: 14, target: 30, wins: 6 }, level_reclaim: { count: 28, target: 30 }, funding_basis_split: { count: 30, target: 30 } } };

test("the slim board: a tenth of the bytes, the same Shelf rows, names and read blocks", () => {
  const slim = slimBoard(BOARD);
  assert.ok(JSON.stringify(slim).length < JSON.stringify(BOARD).length / 2);
  assert.deepEqual(shelfRows(slim, NOW), shelfRows(BOARD, NOW));
  assert.deepEqual(readLabels(slim), readLabels(BOARD));
  for (const r of BOARD.pipeline.reads) {
    assert.deepEqual(readBlock({ read: r.axis, reads: slim.pipeline.reads, paper: COUNTS.runs[r.axis] }),
      readBlock({ read: r.axis, reads: BOARD.pipeline.reads, paper: COUNTS.runs[r.axis] }));
  }
  assert.deepEqual(slim.axes.find((a) => a.name === "basis_x_cvd"), BOARD.axes[2], "the graded-exit axis is kept whole");
  assert.deepEqual(slim.axes.find((a) => a.name === "btc_lead_lag"), { name: "btc_lead_lag", label: "BTC leads, alts follow" });
  assert.equal(slimBoard({ axes: [] }), null, "no pipeline rows = not a board (unread), never an empty shelf");
  assert.equal(slimBoard(null), null);
});

test("each part's pick: a failed or odd reply is unread (null), never an empty list", () => {
  assert.equal(PICK.counts(503, { ok: false, error: "claims_unread" }), null);
  assert.equal(PICK.counts(200, { ok: true, runs: [] }), null, "a list where a map belongs is not a read");
  assert.deepEqual(PICK.counts(200, { ok: true, asOf: "t", runs: { a: { count: 1 } } }), { runs: { a: { count: 1 } } }, "asOf left out");
  assert.equal(PICK.halt(500, { halted: false }), null);
  assert.equal(PICK.halt(200, {}), null);
  assert.deepEqual(PICK.halt(200, { halted: false }), { halted: false });
  assert.deepEqual(PICK.halt(200, { halted: true, since: 5, reason: "drill" }), { halted: true, since: 5, reason: "drill" });
  assert.equal(PICK.live(200, { count: 2, positions: [], unread: ["humans"] }), null, "a list it couldn't read = unread");
  assert.deepEqual(PICK.live(200, { count: 2, positions: [{ mark: 1 }] }), { count: 2 }, "a count only: the marks move every call");
  assert.equal(PICK.board(503, { error: "scoreboard_unavailable" }), null);
});

test("a judgment part: the 404 'no judgment page' body is a read, anything else that failed is not; asOf left out", () => {
  assert.deepEqual(pickJudge(404, { ok: false, error: "no_judgment", axis: "x" }), { ok: false, error: "no_judgment", axis: "x" });
  assert.equal(pickJudge(404, { error: "other" }), null);
  assert.equal(pickJudge(500, { ok: true }), null);
  assert.deepEqual(pickJudge(200, { ok: true, asOf: "t", verdict: "PENDING", count: 30 }), { ok: true, verdict: "PENDING", count: 30 });
});

test("the judged reads: the Shelf's own rule (Tradeable / Paper, or 30+ paper trades); counts unread = stage only", () => {
  const slim = slimBoard(BOARD);
  assert.deepEqual(judgeReads(slim, COUNTS), ["btc_lead_lag", "funding_basis_split"]);
  assert.deepEqual(judgeReads(slim, null), ["btc_lead_lag"]);
  assert.deepEqual(judgeReads(null, COUNTS), []);
});

test("have: name:etag pairs; anything malformed is ignored (that part is then sent whole)", () => {
  const h = parseHave("board:0123456789abcdef,counts:zz,judge.btc_lead_lag:abcdef0123456789,:aa,bad");
  assert.deepEqual([...h], [["board", "0123456789abcdef"], ["judge.btc_lead_lag", "abcdef0123456789"]]);
  assert.equal(parseHave("").size, 0);
  assert.equal(parseHave(null).size, 0);
});

test("unchanged parts come back bodiless; all unchanged = 304; an unread part is never 'not modified'", async () => {
  const parts = { board: { data: slimBoard(BOARD) }, counts: { data: COUNTS }, halt: { data: { halted: false } } };
  const first = await snapshotReply(parts);
  assert.equal(first.notModified, false);
  assert.equal(first.body.v, SNAPSHOT_VERSION);
  assert.deepEqual(first.body.parts.counts.data, COUNTS);
  const have = new Map(Object.entries(first.body.parts).map(([n, p]) => [n, p.etag]));
  const again = await snapshotReply(parts, have);
  assert.equal(again.notModified, true, "nothing moved: 304");
  assert.equal(again.etag, first.etag);

  const moved = await snapshotReply({ ...parts, counts: { data: { runs: { ...COUNTS.runs, x: { count: 1 } } } } }, have);
  assert.equal(moved.notModified, false);
  assert.deepEqual(moved.body.parts.board, { unchanged: true, etag: have.get("board") }, "no body for what the client holds");
  assert.ok(moved.body.parts.counts.data, "the changed part comes whole");

  const broken = await snapshotReply({ ...parts, halt: { unread: true, reason: "answered 500" } }, have);
  assert.equal(broken.notModified, false, "a part that didn't read is said, never hidden behind a 304");
  assert.deepEqual(broken.body.parts.halt, { unread: true, reason: "answered 500" });
  assert.equal(broken.body.parts.board.unchanged, true);

  const fewer = await snapshotReply({ board: parts.board, counts: parts.counts }, have);
  assert.equal(fewer.notModified, false, "a part the client holds that's no longer served = a 200 that drops it");
  assert.equal(await etagOf({ a: 1 }), await etagOf({ a: 1 }));
  assert.notEqual(await etagOf({ a: 1 }), await etagOf({ a: 2 }));
});

test("the client: asks with what it holds, keeps a held part on 'unchanged', keeps + marks one that went unread", async () => {
  assert.equal(snapshotRequest("https://x/lab/snapshot", null), "https://x/lab/snapshot");
  const first = await snapshotReply({ board: { data: slimBoard(BOARD) }, counts: { data: COUNTS }, halt: { unread: true, reason: "answered 500" } });
  const s1 = mergeSnapshot(null, 200, first.body);
  assert.ok(snapshotOk(s1));
  assert.deepEqual(partData(s1, "counts"), COUNTS);
  assert.equal(partData(s1, "halt"), null, "unread with nothing held = null (the screen says unread)");
  const url = snapshotRequest("https://x/lab/snapshot", s1);
  assert.match(url, /\?have=/);
  const have = parseHave(new URL(url).searchParams.get("have"));
  assert.deepEqual([...have.keys()].sort(), ["board", "counts"], "only parts held with data are named");

  assert.equal(mergeSnapshot(s1, 304, null), s1, "304 = the very same object");
  assert.equal(mergeSnapshot(null, 304, null), null, "a 304 with nothing held is a failed read");

  const second = await snapshotReply({ board: { data: slimBoard(BOARD) }, counts: { unread: true, reason: "answered 503" }, halt: { data: { halted: true, since: 1, reason: "drill" } } }, have);
  const s2 = mergeSnapshot(s1, 200, second.body);
  assert.equal(s2.parts.board, s1.parts.board, "unchanged = the held part, same object (nothing re-renders for it)");
  assert.deepEqual(partData(s2, "counts"), COUNTS, "a part that went unread keeps its last good data…");
  assert.equal(partStale(s2, "counts"), true, "…marked, so the screen says it couldn't refresh");
  assert.equal(s2.parts.counts.reason, "answered 503");
  assert.deepEqual(partData(s2, "halt"), { halted: true, since: 1, reason: "drill" });

  const third = await snapshotReply({ board: { data: slimBoard(BOARD) } }, parseHave(new URL(snapshotRequest("https://x", s2)).searchParams.get("have")));
  assert.deepEqual(Object.keys(mergeSnapshot(s2, 200, third.body).parts), ["board"], "parts no longer served are dropped");

  assert.equal(mergeSnapshot(s1, 200, { v: 99, parts: {} }), null, "another version = a failed read");
  assert.equal(mergeSnapshot(s1, 500, null), null);
  assert.equal(partData(undefined, "board"), undefined, "still reading");
  assert.equal(partData(null, "board"), null, "the whole snapshot unread");
  assert.equal(partData(s1, `${JUDGE_PREFIX}nope`), null);
});

test("the preview's lines from snapshot parts: unread says unread, never a count of 0", () => {
  assert.equal(paperRows(null).unread, true);
  assert.equal(paperRows({ runs: COUNTS.runs }, ["btc_lead_lag"]).unread, false);
});

// ── the feed speaking the protocol ──────────────────────────────────────────────────────────────────────────────────
function harness(replies) {
  const calls = [];
  let t = NOW;
  const timers = [];
  const feed = createLabFeed({
    fetchImpl: async (url) => { calls.push(url); const r = replies.shift(); if (r instanceof Error) throw r; return r; },
    now: () => t,
    storage: null,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
    isHidden: () => false,
  });
  return { feed, calls, tick: (ms) => { t += ms; }, timers };
}
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const opts = {
  everyMs: 120_000,
  request: (held) => snapshotRequest("https://og/lab/snapshot", held),
  merge: (held, status, body) => mergeSnapshot(held, status, body),
  valid: snapshotOk,
};

test("the feed: first read whole, then a 304 keeps the data (same object) as a fresh good read", async () => {
  const first = await snapshotReply({ board: { data: slimBoard(BOARD) }, counts: { data: COUNTS } });
  const h = harness([res(200, first.body), res(304, null)]);
  h.feed.watch("https://og/lab/snapshot", opts);
  await h.feed.refresh("https://og/lab/snapshot");
  const e1 = h.feed.get("https://og/lab/snapshot");
  assert.equal(h.calls[0], "https://og/lab/snapshot", "nothing held: no have");
  assert.deepEqual(partData(e1.data, "counts"), COUNTS);
  h.tick(120_000);
  await h.feed.refresh("https://og/lab/snapshot");
  const e2 = h.feed.get("https://og/lab/snapshot");
  assert.match(h.calls[1], /have=board%3A[0-9a-f]{16}%2Ccounts%3A[0-9a-f]{16}/);
  assert.equal(e2.data, e1.data, "304 = the same data object");
  assert.equal(e2.receivedAt, NOW + 120_000, "and it counts as a good read (the age says 'updated now')");
  assert.equal(e2.failedAt, null);
});

test("the feed: a failed snapshot read keeps everything held and says it couldn't refresh", async () => {
  const first = await snapshotReply({ board: { data: slimBoard(BOARD) } });
  const h = harness([res(200, first.body), res(502, null), new Error("offline")]);
  h.feed.watch("https://og/lab/snapshot", opts);
  await h.feed.refresh("https://og/lab/snapshot");
  const held = h.feed.get("https://og/lab/snapshot").data;
  for (let i = 0; i < 2; i++) {
    h.tick(120_000);
    await h.feed.refresh("https://og/lab/snapshot");
    const e = h.feed.get("https://og/lab/snapshot");
    assert.equal(e.data, held, "never replaced by a failure");
    assert.ok(e.failedAt > e.receivedAt);
  }
});

test("the feed: one request and one timer for every component on the page that reads the snapshot", async () => {
  const first = await snapshotReply({ board: { data: slimBoard(BOARD) } });
  const h = harness([res(200, first.body)]);
  const stop1 = h.feed.watch("https://og/lab/snapshot", opts);
  h.feed.watch("https://og/lab/snapshot", opts);
  h.feed.watch("https://og/lab/snapshot", opts);
  await h.feed.refresh("https://og/lab/snapshot");
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.feed._timers(), { "https://og/lab/snapshot": 120_000 });
  stop1();
});
