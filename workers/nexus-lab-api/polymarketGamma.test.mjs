// Run: node --test workers/nexus-lab-api/polymarketGamma.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readGamma, gammaRows, gammaUnread } from "./polymarketGamma.mjs";

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("a page counts only when it answers 2xx with a list; everything else is a FAILED page, never an empty one", async () => {
  const answers = {
    a: reply(200, [{ id: 1 }, { id: 2 }]),
    b: reply(200, { data: [{ id: 3 }] }),
    c: reply(429, { error: "rate limited" }),       // used to read as "no markets"
    d: reply(200, { error: "bad gateway" }),        // a 200 that isn't a list
  };
  const fetchFn = async (u) => { if (u === "e") throw new Error("network"); return answers[u]; };
  const g = await readGamma(["a", "b", "c", "d", "e"], { fetchFn });
  assert.deepEqual(g.rows.map((r) => r.id), [1, 2, 3]);
  assert.equal(g.total, 5);
  assert.equal(g.failed, 3);
  assert.equal(gammaUnread(g), "polymarket (3 of 5 pages)");
  assert.equal(gammaUnread({ total: 1, failed: 1 }), "polymarket");
  assert.equal(gammaUnread({ total: 4, failed: 0 }), null);
  assert.equal(gammaRows({ nope: 1 }), null);
});

test("no Polymarket board in the worker swallows a failed page into an empty list any more", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /gamma-api\.polymarket\.com[^\n]*\n?[^\n]*\.catch\(\(\) => \[\]\)/, "the old `.catch(() => [])` read");
  assert.ok((src.match(/readGamma\(/g) || []).length >= 3, "forecasts, events and the catalyst board read through readGamma");
});
