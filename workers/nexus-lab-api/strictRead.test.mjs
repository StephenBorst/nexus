// Run: node --test workers/nexus-lab-api/strictRead.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSeriesStrict } from "./strictRead.mjs";
import { parityEvents } from "./parityEvents.mjs";

const kv = (m, { failGets = 0 } = {}) => { let n = 0; return { get: async (k) => { if (n++ < failGets) throw new Error("kv 429"); return k in m ? m[k] : null; }, put: async () => {}, list: async () => ({ keys: [], list_complete: true }) }; };

test("absent = empty; a failed get is retried once, then thrown; a corrupt series throws — never data", async () => {
  assert.deepEqual(await readSeriesStrict(kv({}), "oi:hist:X"), []);
  assert.deepEqual(await readSeriesStrict(kv({ k: "[1,2]" }, { failGets: 1 }), "k"), [1, 2], "one hiccup is retried");
  await assert.rejects(readSeriesStrict(kv({ k: "[1]" }, { failGets: 2 }), "k"), /series_unread: k/);
  await assert.rejects(readSeriesStrict(kv({ k: "{bad" }), "k"), /not JSON/);
  await assert.rejects(readSeriesStrict(kv({ k: "{\"a\":1}" }), "k"), /not a list/);
});

test("parity events on an unreadable series throw (unread), never an empty event list (a false DRIFT)", async () => {
  const down = { get: async () => { throw new Error("kv down"); } };
  await assert.rejects(parityEvents(down, { symbols: ["PERP_ETH_USDC"] }, "level_reclaim"), /series_unread/);
});

test("the scoreboard build reads its series strictly (a failed read fails the build; the last good board serves)", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function buildAxisScorecard("), src.indexOf("const loadSets = async (coins)"));
  // through the archive + window reader (histArchive.mjs), which is built on readSeriesStrict / readJsonStrict only and
  // whose own failures throw (histArchive.test.mjs)
  assert.match(body, /const readHistory = historyReader\(AGENT_KV\);/);
  const arc = readFileSync(new URL("./histArchive.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(arc.slice(arc.indexOf("export function historyReader")), /catch|kv\.get/);
  assert.doesNotMatch(body, /catch \{ return \[\]; \}/);
});

test("readJsonStrict: absent = the given empty; failures and wrong shapes throw", async () => {
  const { readJsonStrict } = await import("./strictRead.mjs");
  const isMap = (v) => typeof v === "object" && !Array.isArray(v);
  assert.deepEqual(await readJsonStrict(kv({}), "k", { empty: {}, isShape: isMap }), {});
  assert.deepEqual(await readJsonStrict(kv({ k: "null" }), "k", { empty: {}, isShape: isMap }), {});
  assert.deepEqual(await readJsonStrict(kv({ k: "{\"a\":1}" }, { failGets: 1 }), "k", { empty: {}, isShape: isMap }), { a: 1 });
  await assert.rejects(readJsonStrict(kv({ k: "{}" }, { failGets: 2 }), "k", { empty: {} }), /series_unread/);
  await assert.rejects(readJsonStrict(kv({ k: "{bad" }), "k", { empty: {} }), /not JSON/);
  await assert.rejects(readJsonStrict(kv({ k: "[1]" }), "k", { empty: {}, isShape: isMap }), /wrong shape/);
});

test("the scoreboard build reads paper claims strictly (unread fails the build; never a board with no claims)", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function buildAxisScorecard("), src.indexOf("async function buildAxisScorecard(") + 60000);
  assert.match(body, /const paperClaims = await readPaperClaims\(env\);/);
  assert.doesNotMatch(body, /unreadable = \{\}/);
});
