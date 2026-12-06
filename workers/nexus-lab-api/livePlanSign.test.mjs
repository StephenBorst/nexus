// Signing a live plan with the owner's wallet, after a PASS (app/lib/livePlanSign.mjs, routes-plansign.mjs, the
// watcher's nextPlanRecords). Run: node --test livePlanSign.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { privateKeyToAccount } from "viem/accounts";
import { recoverMessageAddress } from "viem";
import {
  LIVE_PLANS, LIVE_PLAN_SIGS_KEY, planAboveSignoff, livePlanSignMessage, planSignRefusal, signedPlanLine, signedPlanLines,
} from "../../app/lib/livePlanSign.mjs";
import { LIVE_PLAN_TEXT } from "../../app/lib/livePlanText.mjs";
import { livePlanModule } from "../../tools/pipeline/livePlans.mjs";
import { nextPlanRecords } from "../../app/lib/pipelineRecordsWrite.mjs";
import { handlePlanSign } from "./routes-plansign.mjs";
import { PJUDGE_KEY } from "./paperJudge.mjs";
import { PROMOTION_LOCKS } from "../../app/lib/promotionLocks.mjs";

const ROOT = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const sha = (t) => createHash("sha256").update(t).digest("hex");
const recover = (message, signature) => recoverMessageAddress({ message, signature });
const owner = privateKeyToAccount("0x" + "a1".repeat(32));
const mallory = privateKeyToAccount("0x" + "b2".repeat(32));
const O = owner.address.toLowerCase();
const T0 = Date.parse("2026-12-16T12:00:00Z");

test("the generated text is each plan page above Sign-off, hash and all (edit the page = regenerate)", () => {
  assert.equal(read("app/lib/livePlanText.mjs"), livePlanModule(read), "run: node tools/pipeline/livePlans.mjs --write");
  for (const [axis, { doc }] of Object.entries(LIVE_PLANS)) {
    const above = planAboveSignoff(read(doc));
    assert.equal(LIVE_PLAN_TEXT[axis].text, above);
    assert.equal(LIVE_PLAN_TEXT[axis].sha256, sha(above));
  }
});

test("every signature written under a plan's Sign-off recovers to its signer, over the page as it stands", async () => {
  for (const [axis, { doc }] of Object.entries(LIVE_PLANS)) {
    const page = read(doc);
    for (const s of signedPlanLines(page)) {
      assert.equal(s.sha256, sha(planAboveSignoff(page)), `${axis}: the page changed after it was signed (a new number = a new dated page)`);
      assert.equal((await recover(livePlanSignMessage(s.by, axis, s.sha256, s.sigTs), s.sig)).toLowerCase(), s.by);
    }
  }
});

test("the message names the read and the hash, and says it arms nothing", () => {
  const m = livePlanSignMessage(O, "level_reclaim", "ab".repeat(32), T0);
  assert.ok(m.includes("Read: level_reclaim") && m.includes(`Plan sha256: ${"ab".repeat(32)}`));
  assert.match(m, /Signing arms nothing: arming is its own PR, in person\./);
  assert.ok(/^[\x20-\x7e\n]+$/.test(m), "ASCII only");
});

// badge bar v2 (docs/research/badge-bar-v2.md, signed 2026-11-20) rule 8: a plan signs only for a CLEARED read, so the
// PASS must carry a random-entry check that beat ≥ 90% of its 300 replays.
const BEAT = { verdict: "BEAT", pctBeaten: 93, usable: 300 };

test("badge bar v2: a PASS that didn't beat random, an unread check, or no check = not_cleared", () => {
  const base = { axis: "level_reclaim", verdict: "PASS", planSha: "aa", sha: "aa", signed: null, stage: "PAPER", lock: null };
  assert.equal(planSignRefusal({ ...base, randomCheck: BEAT }), null);
  const no = planSignRefusal({ ...base, randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71.5, usable: 300 } });
  assert.equal(no.error, "not_cleared");
  assert.match(no.detail, /didn't beat random entries on the same coins and side \(72% of 300, the bar is 90%\)/);
  assert.match(planSignRefusal({ ...base, randomCheck: { verdict: "UNREAD", usable: 200 } }).detail, /unread/);
  assert.match(planSignRefusal({ ...base, randomCheck: null }).detail, /no random-entry check/);
  assert.equal(planSignRefusal({ ...base, verdict: "FAIL", randomCheck: BEAT }).error, "not_licensed", "no PASS stays the first reason");
});

test("refused before a PASS, over another page, twice, or for a read with no plan", () => {
  const base = { axis: "level_reclaim", verdict: "PASS", planSha: "aa", sha: "aa", signed: null, stage: "PAPER", lock: null, randomCheck: BEAT };
  assert.equal(planSignRefusal(base), null);
  assert.equal(planSignRefusal({ ...base, verdict: null }).error, "not_licensed");
  assert.match(planSignRefusal({ ...base, verdict: "FAIL" }).detail, /verdict is FAIL/);
  assert.equal(planSignRefusal({ ...base, verdict: "HELD" }).error, "not_licensed");
  assert.equal(planSignRefusal({ ...base, sha: "bb" }).error, "page_changed");
  assert.equal(planSignRefusal({ ...base, signed: {} }).error, "already_signed");
  assert.equal(planSignRefusal({ ...base, axis: "oi_div_reversal_4h", planSha: null }).error, "no_plan");
});

// pipeline-if-then.md § "Backwards moves" (borst 2026-11-15): a PASS on a read the board has demoted signs nothing.
const LOCK = { lostStage: "PAPER", demotedAt: "2026-11-15T13:53:54.714Z", eventsAtDemotion: 99, cleanPasses: 1, lastPassAt: "2026-11-20T13:00:00Z" };
test("a PASS signs only while the read is served TRADEABLE or PAPER with no promotion lock", () => {
  const base = { axis: "level_reclaim", verdict: "PASS", planSha: "aa", sha: "aa", signed: null, stage: "PAPER", lock: null, randomCheck: BEAT };
  assert.equal(planSignRefusal({ ...base, stage: "TRADEABLE" }), null);
  for (const stage of ["REGISTERED", "LEAD", "EDGE", "RETIRED"]) {
    const no = planSignRefusal({ ...base, stage });
    assert.equal(no.error, "read_demoted", stage);
    assert.equal(no.status, 409);
  }
  assert.equal(planSignRefusal({ ...base, stage: null }).error, "stage_unread", "an unread board refuses: never a signature on a guess");
  assert.equal(planSignRefusal({ ...base, stage: undefined }).status, 503);
  const locked = planSignRefusal({ ...base, lock: LOCK });
  assert.equal(locked.error, "promotion_locked", "served PAPER again is not enough while the lock holds");
  assert.match(locked.detail, /1 of 2 clean daily reads at PAPER/);
  assert.equal(planSignRefusal({ ...base, verdict: null, stage: "REGISTERED" }).error, "not_licensed", "no PASS stays the first reason");
  assert.equal(planSignRefusal({ ...base, stage: "REGISTERED", signed: {} }).error, "read_demoted");
});

// ── The route on KV fixtures ─────────────────────────────────────────────────────────────────────
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); } };
}
const SK = "axisbt:test:20";
const board = (stage) => ({ pipeline: { reads: [{ axis: "level_reclaim", stage }] } });
const env = (verdict, stage = "PAPER") => ({ LAB_STORE: kv({
  "ops:safe:owners": [O], ...(verdict ? { [PJUDGE_KEY("level_reclaim")]: { verdict, ...(verdict === "PASS" ? { randomCheck: BEAT } : {}) } } : {}), ...(stage ? { [SK]: board(stage) } : {}),
}) });
const deps = { lock: async (_e, _k, fn) => fn(), fetchImpl: async () => { throw new Error("network"); }, now: () => T0, scorecardKey: SK, locks: {} };
const get = (e, axis = "level_reclaim", d = deps) => handlePlanSign(["pipeline", "live-plan", axis], new Request("https://og.test/x"), e, d);
const post = (e, body, d = deps) => handlePlanSign(["pipeline", "live-plan", "level_reclaim", "sign"], new Request("https://og.test/x", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}), e, d);
const signed = async (account, h, ts = T0) => ({ address: account.address, ts, sha256: h, sig: await account.signMessage({ message: livePlanSignMessage(account.address, "level_reclaim", h, ts) }) });
const H = LIVE_PLAN_TEXT.level_reclaim.sha256;

test("GET serves the plan's exact text and hash, and whether it may be signed", async () => {
  const j = await (await get(env(null))).json();
  assert.equal(j.text, LIVE_PLAN_TEXT.level_reclaim.text);
  assert.equal(j.sha256, H);
  assert.equal(j.licensed, false);
  assert.equal(j.verdict, null);
  assert.equal((await (await get(env("PASS"))).json()).licensed, true);
  assert.equal((await get(env(null), "oi_div_reversal_4h")).status, 404, "no plan written for that read yet");
});

test("the owner signs after a PASS, once; before a PASS, a forged or foreign signature = refused, nothing stored", async () => {
  const early = env(null);
  assert.equal((await (await post(early, await signed(owner, H))).json()).error, "not_licensed");
  assert.equal(early.LAB_STORE.m.has(LIVE_PLAN_SIGS_KEY), false);
  const e = env("PASS");
  assert.equal((await post(e, await signed(mallory, H))).status, 403);
  assert.equal((await (await post(e, { ...(await signed(mallory, H)), address: owner.address })).json()).error, "bad_signature");
  assert.equal((await (await post(e, await signed(owner, "cd".repeat(32)))).json()).error, "page_changed");
  assert.equal((await (await post(e, await signed(owner, H, T0 - 6 * 60_000))).json()).error, "signature_expired");
  assert.equal(e.LAB_STORE.m.has(LIVE_PLAN_SIGS_KEY), false);
  const ok = await post(e, await signed(owner, H));
  assert.equal(ok.status, 200);
  const rec = (await ok.json()).signed;
  assert.equal(rec.by, O);
  assert.equal(rec.sha256, H);
  assert.equal((await (await post(e, await signed(owner, H, T0 + 1000))).json()).error, "already_signed");
  assert.equal((await (await get(e)).json()).signed.by, O);
});

test("the route refuses a PASS on a demoted, locked or unread read, and stores nothing", async () => {
  const demoted = env("PASS", "REGISTERED");
  const g = await (await get(demoted)).json();
  assert.equal(g.licensed, false);
  assert.equal(g.stage, "REGISTERED");
  assert.equal(g.blocked, "read_demoted");
  assert.equal((await (await post(demoted, await signed(owner, H))).json()).error, "read_demoted");
  const unread = env("PASS", null);
  assert.equal((await post(unread, await signed(owner, H))).status, 503);
  const locked = env("PASS", "PAPER");
  const withLock = { ...deps, locks: { level_reclaim: LOCK } };
  assert.equal((await (await get(locked, "level_reclaim", withLock)).json()).blocked, "promotion_locked");
  assert.equal((await (await post(locked, await signed(owner, H), withLock)).json()).error, "promotion_locked");
  for (const e of [demoted, unread, locked]) assert.equal(e.LAB_STORE.m.has(LIVE_PLAN_SIGS_KEY), false);
  // The deployed default reads the watcher's record (app/lib/promotionLocks.mjs), whatever it holds today.
  const real = { ...deps }; delete real.locks;
  const r = await post(env("PASS", "PAPER"), await signed(owner, H), real);
  if (PROMOTION_LOCKS.level_reclaim) assert.equal((await r.json()).error, "promotion_locked");
  else assert.equal(r.status, 200);
});

test("signing arms nothing: the live lift stays empty in every worker", () => {
  for (const w of ["nexus-lab-api", "nexus-agent-exec", "nexus-agent-brain"]) {
    assert.match(read(`workers/${w}/wrangler.toml`), /^GRADED_EXIT_LIVE_LIFT = ""$/m, w);
  }
  const route = read("workers/nexus-lab-api/routes-plansign.mjs");
  assert.doesNotMatch(route, /GRADED_EXIT_LIVE_LIFT\s*=|\.put\(\s*`agent:/, "the route writes only its own key");
});

// ── The watcher writes the signature under Sign-off ─────────────────────────────────────────────
test("the watcher appends the signed line once, after re-checking hash and signer; anything off = an issue", async () => {
  const doc = LIVE_PLAN_TEXT.level_reclaim.doc;
  const page = read(doc);
  const s = await signed(owner, H);
  const rec = { axis: "level_reclaim", by: O, at: new Date(T0).toISOString(), sigTs: s.ts, sig: s.sig, sha256: H };
  const run = (served, docs = { [doc]: page }) => nextPlanRecords({ served, plans: LIVE_PLAN_TEXT, docs, recover, sha256: sha });
  const one = await run({ level_reclaim: { signed: rec } });
  assert.deepEqual(one.issues, []);
  const written = one.writes[doc];
  assert.equal(planAboveSignoff(written), planAboveSignoff(page), "the text above Sign-off never moves");
  assert.deepEqual(signedPlanLines(written), [{ by: O, at: rec.at, sha256: H, sig: s.sig, sigTs: s.ts }]);
  assert.match(signedPlanLine(rec), /Arms nothing\.\n$/);
  const again = await run({ level_reclaim: { signed: rec } }, { [doc]: written });
  assert.deepEqual(again.writes, {}, "already written: nothing to do");
  const forged = await run({ level_reclaim: { signed: { ...rec, by: "0x" + "1".repeat(40) } } });
  assert.match(forged.issues[0], /doesn't recover/);
  const drifted = await run({ level_reclaim: { signed: rec } }, { [doc]: page.replace("## 3 · The plan", "## 3 · The plan (edited)") });
  assert.match(drifted.issues[0], /isn't the page in git/);
  assert.deepEqual((await run({ level_reclaim: { signed: null } })).writes, {});
});

// Silent-error sweep (2026-12-06): a failed read of the signatures map used to be {}, and the sign route wrote
// {this signature} over every stored one.
test("route: signatures that can't be read = 503 (GET and sign), and nothing is written", async () => {
  const e = env("PASS");
  const prior = { oi_div_reversal_4h: { ["ab".repeat(32)]: { by: O } } };
  e.LAB_STORE.m.set(LIVE_PLAN_SIGS_KEY, JSON.stringify(prior));
  const realGet = e.LAB_STORE.get;
  e.LAB_STORE.get = async (k) => { if (k === LIVE_PLAN_SIGS_KEY) throw new Error("kv 429"); return realGet.call(e.LAB_STORE, k); };
  assert.equal((await get(e)).status, 503);
  const r = await post(e, await signed(owner, H));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "store_unread");
  assert.deepEqual(JSON.parse(e.LAB_STORE.m.get(LIVE_PLAN_SIGS_KEY)), prior, "untouched");
});
