// The recorded autopsies + shadow candidates, read side (autopsyJob.mjs). No new autopsy is written since 2026-12-23; the
// stored ones and the forward counts they started stay public. Run: node --test workers/nexus-lab-api/autopsyJob.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as job from "./autopsyJob.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";

const { handleAutopsy, contextAt, contextInputs, fundingAtEntry, AUTOPSY_KEY, CANDIDATES_KEY } = job;
const H = 3600000;
function kv(init = {}, { failGet = false } = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { m, get: async (k) => { if (failGet) throw new Error("kv down"); return m.get(k) ?? null; }, put: async () => { throw new Error("nothing here may write"); } };
}
const STORED = { [AUTOPSY_KEY("made_up_read")]: { name: "Made Up Read", verdict: "FAIL" }, [CANDIDATES_KEY]: [{ id: "made_up_read:session:us" }] };

test("context at an entry: BTC's regime by the regime rules, funding carried ≤ 8h, null when unread", () => {
  const btc = Array.from({ length: 45 * 24 }, (_, i) => {
    const c = 50_000 + i * 10 + Math.sin(i / 7) * 80;
    return { t: Date.UTC(2026, 9, 10) + i * H, o: c - 5, h: c + 40 + (i % 9), l: c - 40 - (i % 5), c };
  });
  const fmap = fundingByHour([{ t: Date.UTC(2026, 10, 20, 9), funding: 0.0002 }], "PERP_BTC_USDC"), at = Date.UTC(2026, 10, 20, 14);
  const ctx = contextAt(at, contextInputs(btc), fmap);
  assert.equal(ctx.trend, "UP");
  assert.ok(Number.isFinite(ctx.volPct));
  assert.equal(ctx.fundingRate, 0.0002, "the 09:00 row carries to a 14:00 entry (5h ≤ 8h)");
  assert.equal(fundingAtEntry(fmap, Date.UTC(2026, 10, 20, 18)), null, "9h after the last row = unread");
  assert.equal(contextInputs([]), null);
  assert.deepEqual(contextAt(at, null, new Map()), { trend: null, volPct: null, fundingRate: null });
});

test("routes: the recorded autopsy, the candidates, none yet, a bad name, an unread store", async () => {
  const env = { LAB_STORE: kv(STORED) };
  const get = (p, e = env, init) => handleAutopsy(p.split("/").filter(Boolean), new Request(`https://x/${p}`, init), e);
  const a = await (await get("autopsy/made_up_read")).json();
  assert.equal(a.autopsy.name, "Made Up Read");
  assert.equal(a.signature, "signed");
  assert.equal((await get("autopsy/another")).status, 404);
  const c = await (await get("shadow/candidates")).json();
  assert.equal(c.candidates.length, 1);
  assert.equal(c.line, "Counted forward only. Not live, not traded, not graded.");
  assert.equal((await get("autopsy/Bad-Name!")).status, 400);
  assert.equal(await get("autopsy"), null);
  assert.equal((await get("shadow/candidates", { LAB_STORE: kv({}, { failGet: true }) })).status, 503);
  assert.equal((await get("autopsy/x", env, { method: "POST" })).status, 405);
});

test("nothing writes one any more: no runner, no cron minute; the routes stay", () => {
  for (const k of ["runAutopsies", "AUTOPSY_RUN_MINUTE"]) assert.equal(k in job, false, k);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /AUTOPSY_RUN_MINUTE|runAutopsies/);
  assert.match(src, /await handleAutopsy\(parts, request, env\)/);
});
