// Run: node --test workers/nexus-lab-api/xImport.test.mjs
// A call imported from a post on X (app/lib/xCallImport.mjs) goes through the SAME publish path and the SAME grader as
// a Thesis Engine call. The server keeps its X link only in the exact canonical form, freezes it at the first publish,
// and grades it identically: the link and the source id change nothing about the grade.
import test from "node:test";
import assert from "node:assert/strict";
import { prepareSeal, withCleanSource } from "./labWrite.mjs";
import { gradeCall } from "./logic.mjs";
import { importedCall, parseXUrl, parseCallText, draftFromParse } from "../../app/lib/xCallImport.mjs";

const W = "0x" + "ab".repeat(20);
const POST = "https://x.com/trader_01/status/1600000000000000000";

function kv() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v) { m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix }) { return { list_complete: true, keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; },
  };
}

async function publish(env, prev, incoming, now) {
  const prep = await prepareSeal(env, W, prev, incoming, now);
  assert.ok(!prep.error, prep.error);
  await prep.commit({ theses: prep.sealed.theses });
  return prep.sealed.theses;
}

const fromPost = (now) => {
  const p = parseCallText("Shorted $BTC here $45,060, Stops 45,510");
  const d = draftFromParse(p);
  return importedCall({ coin: d.coin, side: d.side, entry: d.entry, stop: d.stop, target: d.target }, parseXUrl(POST), now);
};

test("withCleanSource: the X link is kept only in its canonical form; junk is dropped, other fields untouched", () => {
  assert.equal(withCleanSource({ id: "a", sourcePost: POST }).sourcePost, POST);
  for (const bad of [`${POST}?s=20`, "https://twitter.com/trader_01/status/1600000000000000000", "javascript:alert(1)",
    `${POST}"><img src=x>`, { url: POST }, 42, ""]) {
    const t = withCleanSource({ id: "a", symbol: "BTC", sourcePost: bad });
    assert.equal("sourcePost" in t, false, String(bad));
    assert.equal(t.symbol, "BTC");
  }
  // Both cleaners run on one call, and a call with neither field is returned as it came.
  assert.deepEqual(withCleanSource({ id: "a", startedFrom: "x-post", sourcePost: POST }), { id: "a", startedFrom: "x-post", sourcePost: POST });
  assert.deepEqual(withCleanSource({ id: "a", startedFrom: "nope", sourcePost: "nope" }), { id: "a" });
  const plain = { id: "a" };
  assert.equal(withCleanSource(plain), plain);
});

test("an imported call publishes like a native one and keeps its source", async () => {
  const env = { LAB_STORE: kv() };
  const now = Date.UTC(2026, 11, 18, 12);
  const [t] = await publish(env, [], [fromPost(now - 60_000)], now);
  assert.equal(t.isPublic, true);
  assert.equal(t.publishedAt, now, "the grade starts at the Nexus post, never the post on X");
  assert.equal(t.startedFrom, "x-post");
  assert.equal(t.sourcePost, POST);
  assert.equal(t.notes, "");
  const reg = JSON.parse(env.LAB_STORE.m.get(`callreg:${W}`));
  assert.equal(reg.calls[t.id].frozen.sourcePost, POST, "frozen in the registry");
});

test("after publish the link can't be swapped, removed, or added to a native call", async () => {
  const env = { LAB_STORE: kv() };
  const now = Date.UTC(2026, 11, 18, 12);
  const native = { ...fromPost(now), id: "native_1" };
  delete native.sourcePost; delete native.startedFrom;
  let theses = await publish(env, [], [fromPost(now), native], now);
  const imp = theses.find((x) => x.startedFrom === "x-post");
  const other = "https://x.com/someone_else/status/1700000000000000000";
  theses = await publish(env, theses, theses.map((x) => x.id === imp.id ? { ...x, sourcePost: other } : { ...x, sourcePost: other }), now + 3600e3);
  assert.equal(theses.find((x) => x.id === imp.id).sourcePost, POST);
  assert.equal(theses.find((x) => x.id === "native_1").sourcePost, undefined);
  const { sourcePost: _gone, ...stripped } = theses.find((x) => x.id === imp.id);
  theses = await publish(env, theses, theses.map((x) => x.id === imp.id ? stripped : x), now + 7200e3);
  assert.equal(theses.find((x) => x.id === imp.id).sourcePost, POST);
});

test("graded identically: the same levels win and lose the same way with or without the X source", () => {
  const now = Date.UTC(2026, 11, 18, 12);
  const imp = { ...fromPost(now), createdAt: now, publishedAt: now, publishMark: { px: 45060, at: now } };
  const native = { ...imp };
  delete native.sourcePost; delete native.startedFrom;
  const s = now / 1000;
  const bars = (rows) => ({ t: rows.map((_, i) => s + i * 3600), o: rows.map((r) => r[2]), h: rows.map((r) => r[0]), l: rows.map((r) => r[1]), c: rows.map((r) => r[2]) });
  const win = bars([[45100, 45000, 45060], [45200, 44900, 44950], [44950, 44300, 44350]]);  // target 44,385 trades
  const loss = bars([[45100, 45000, 45060], [45600, 45000, 45550]]);                        // stop 45,510 trades
  for (const cd of [win, loss]) assert.deepEqual(gradeCall(imp, cd), gradeCall(native, cd));
  assert.equal(gradeCall(imp, win).outcome, "WIN");
  assert.equal(gradeCall(imp, win).r, 1.5);
  assert.equal(gradeCall(imp, loss).outcome, "LOSS");
  assert.equal(gradeCall(imp, loss).r, -1);
});
