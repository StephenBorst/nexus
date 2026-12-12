// GET /signals/wide-stop/:read (routes-widestop.mjs). Fake KV, no network. Run: node --test workers/nexus-lab-api/routes-widestop.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleWideStop } from "./routes-widestop.mjs";
import { PJUDGE_WIDE_KEY } from "./paperJudge.mjs";
import { HOUSE_PAPER_WIDE_IDS } from "../../app/lib/housePaper.mjs";

const KEY = "axisbt:test:min20";
const kv = (init = {}) => { const m = new Map(Object.entries(init)); return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } }; };
const row = { axis: "btc_lead_lag", since: "2026-12-13T00:00:00.000Z", fired: 2, scored: 1, pending: 1, leftOut: { noLevels: 0, gap: 0 },
  house: { n: 1, meanR: -1.02, meanNetBps: -245, exits: { TP: 0, SL: 1, TIMEOUT: 0 }, random: { runs: 0, beatPct: null, minEvents: 5 } },
  wide: { n: 1, meanR: 1.49, meanNetBps: 595, exits: { TP: 1, SL: 0, TIMEOUT: 0 }, random: { runs: 0, beatPct: null, minEvents: 5 } },
  paired: { n: 1, meanDiffBps: 840, meanDiffR: 2.51 } };
const board = (wideStop) => JSON.stringify({ asOf: "2026-12-14T00:53:00Z", pipeline: { reads: [] }, ...(wideStop === undefined ? {} : { wideStop }) });
const call = (env, read = "btc_lead_lag") => handleWideStop(["signals", "wide-stop", read], new Request("https://x/"), env, { scorecardKey: KEY, nowMs: Date.UTC(2026, 11, 14), eventsFor: async () => [] });

test("one read: its Part 1 row from the stored board + its wide run as a count", async () => {
  const id = HOUSE_PAPER_WIDE_IDS.btc_lead_lag;
  const env = {
    LAB_STORE: kv({ [KEY]: board({ v: 1, line: "L", contracts: {}, feeBps: 2.5, randomRuns: 300, randomMetric: "m", reads: [row] }) }),
    NEXUS_AGENT: kv({ [`agent:state:${id}`]: JSON.stringify({ started_at: Date.UTC(2026, 11, 12, 2), paper_trades: [], paper_agg: { trades: 4 } }) }),
  };
  const b = await (await call(env)).json();
  assert.equal(b.ok, true);
  assert.equal(b.part1.scored, 1);
  assert.equal(b.part1.line, "L");
  assert.equal(b.part1.builtAt, "2026-12-14T00:53:00Z");
  assert.equal(b.run.verdict, "ACCRUING");
  assert.equal(b.run.count, 4);
  assert.equal(b.run.recorded, false);
  assert.equal("part1Error" in b, false);
});

test("a recorded verdict is served from its own key; the 30 trades as judged never ride along", async () => {
  const env = {
    LAB_STORE: kv({ [KEY]: board({ reads: [row] }), [PJUDGE_WIDE_KEY("btc_lead_lag")]: JSON.stringify({ verdict: "FAIL", target: 30, meanNetBps: -12.3, trades: [{ n: 1 }], judgedAt: "2026-12-30T00:47:00Z", fills: {} }) }),
    NEXUS_AGENT: kv(),
  };
  const b = await (await call(env)).json();
  assert.equal(b.run.verdict, "FAIL");
  assert.equal(b.run.recorded, true);
  assert.match(b.run.line, /^Failed at 30 trades: -12.3 bps/);
  assert.equal("trades" in b.run, false);
});

test("unread halves are named, never blank; a read outside the test is a 404; only GET", async () => {
  const noBoard = await (await call({ LAB_STORE: kv(), NEXUS_AGENT: kv() })).json();
  assert.equal(noBoard.part1, null);
  assert.equal(noBoard.part1Error, "scoreboard_unread");
  assert.equal(noBoard.run.verdict, "UNREAD");
  const older = await (await call({ LAB_STORE: kv({ [KEY]: board(undefined) }), NEXUS_AGENT: kv() })).json();
  assert.equal(older.part1Error, "not_built_yet");
  const failed = await (await call({ LAB_STORE: kv({ [KEY]: board({ error: "boom", reads: null }) }), NEXUS_AGENT: kv() })).json();
  assert.equal(failed.part1Error, "boom");
  assert.equal((await call({ LAB_STORE: kv(), NEXUS_AGENT: kv() }, "made_up")).status, 404);
  const post = await handleWideStop(["signals", "wide-stop", "btc_lead_lag"], new Request("https://x/", { method: "POST" }), { LAB_STORE: kv(), NEXUS_AGENT: kv() }, { scorecardKey: KEY });
  assert.equal(post.status, 405);
  assert.equal(await handleWideStop(["signals", "paper-judge", "btc_lead_lag"], new Request("https://x/"), {}, { scorecardKey: KEY }), null);
});

test("served by lab-api with the scoreboard's own key", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /handleWideStop\(parts, request, env, \{ scorecardKey: axisbtCacheKey\(20\) \}\)/);
});
