import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stampJob, readBeats, staleJobs, jobsLine, alertJobs, JOBS, BEAT_PREFIX } from "./jobBeats.mjs";
import { jobAlerts, digestState } from "../../app/lib/opsDigest.mjs";

function kv() { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; }
const MIN = 60_000;

test("each job stamps its own key; a failed stamp never throws", async () => {
  const env = { NEXUS_AGENT: kv() };
  await stampJob(env, "tape", 1000);
  assert.equal(env.NEXUS_AGENT.m.get(`${BEAT_PREFIX}tape`), "1000");
  await stampJob({ NEXUS_AGENT: { put: async () => { throw new Error("kv down"); } } }, "m1");
  const beats = await readBeats(env);
  assert.equal(beats.tape, 1000);
  assert.equal(beats.m1, null);
});

test("late jobs by their own limit; never-stamped ones aren't an outage", () => {
  const now = 10_000 * MIN;
  const beats = { m1: now - 20 * MIN, regwatch: now - 5 * MIN, tape: now - 200 * MIN, scoreboard: now - 30 * MIN, macrolog: now - 10 * MIN, histarc: now - 60 * MIN, okxoi: now - 60 * MIN, okxtaker: now - 60 * MIN, okxliq: now - 60 * MIN, gpos: now - 60 * MIN, hlfund: now - 60 * MIN, orpos: now - 60 * MIN, pbooks: now - 5 * MIN, basis: now - 60 * MIN, xraysweep: now - 60 * MIN, smart: now - 60 * MIN, liq: now - 60 * MIN, cvd: now - 60 * MIN, digest: now - 60 * MIN };
  assert.deepEqual(staleJobs(beats, now).map((j) => j.id), ["m1", "tape"]);
  beats.ledger = now - 60 * MIN; beats.palerts = now - 5 * MIN; beats.settle = now - 60 * MIN;
  assert.equal(jobsLine(beats, now), "Late: minute call check (last ran 20 min ago), paper tape check (last ran 3h ago). Check the lab-api logs.");
  const fresh = Object.fromEntries(JOBS.map((j) => [j.id, now - MIN]));
  assert.equal(jobsLine(fresh, now), "All ran on time.");
  assert.equal(jobsLine(null), "Job stamps unread right now.");
});

test("stamps sit after each job's work, inside its try; the digest and the ops monitor read them", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  for (const [job, after] of [["macrolog", "await runMacroLog(env, { dispatch })"], ["tape", "await runPaperTape(env)"], ["scoreboard", "await rebuildScoreboard("], ["regwatch", "await runRegWatch(env, {"], ["m1", "await runMinuteGrades(env)"]]) {
    const i = src.indexOf(after), j = src.indexOf(`await stampJob(env, "${job}")`, i);
    assert.ok(i > 0 && j > i && src.slice(i, j).indexOf("catch") === -1, `${job}: stamped only when its run finished`);
  }
  const dig = readFileSync(new URL("./opsDigest.mjs", import.meta.url), "utf8");
  assert.match(dig, /const beats = await readBeats\(env\); jobs = jobsLine\(beats, nowMs\)/);
  const mon = readFileSync(new URL("../nexus-ledger-anchor/monitor.mjs", import.meta.url), "utf8");
  assert.match(mon, /store: "NEXUS_AGENT", key: "ops:labapi:beat:m1", label: "lab-api jobs", maxMin: 15,/);
  assert.equal(JOBS.find((j) => j.id === "m1").maxMin, 15, "the monitor's 15-min limit matches");
});

test("the macro release log: stamped only after a run that read the macro calendar; late past 90 min alerts within the hour, once, and again when it recovers", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /if \(r\.read\) await stampJob\(env, "macrolog"\)/, "an unread calendar run covers no hours, so it stamps nothing");
  const job = JOBS.find((j) => j.id === "macrolog");
  assert.equal(job.maxMin, 90);
  assert.ok(job.alert && /lost to the calendar-windows study/.test(job.why));
  assert.deepEqual(JOBS.filter((j) => j.alert).map((j) => j.id), ["settle", "macrolog", "histarc", "basis", "okxliq", "orpos", "pbooks", "palerts", "xraysweep", "smart", "liq", "cvd"], "only the smart-wallet, liquidation and flow feeds, call settlement, the price-alert check, the macro log, the history archive, basis coverage, the OKX liquidation recorder, the wallet-concentration recorder, the order books and the wallet sweep raise the hourly alert");
  const MIN = 60_000, now = 10_000 * MIN;
  assert.equal(alertJobs(null), null);
  const ok = alertJobs({ macrolog: now - 10 * MIN }, now);
  assert.deepEqual(ok.filter((j) => j.id === "macrolog").map((j) => [j.id, j.late, j.stamped]), [["macrolog", false, true]]);
  const late = alertJobs({ macrolog: now - 120 * MIN }, now);
  assert.deepEqual(late.filter((j) => j.id === "macrolog").map((j) => [j.late, j.ageMin]), [[true, 120]]);
  assert.equal(alertJobs({}, now)[0].late, false, "never stamped (first rollout) isn't late");

  // The digest's alert: none on the first run (no state), one when it goes late, none while it stays late, one when back.
  assert.deepEqual(jobAlerts(null, late), []);
  assert.deepEqual(jobAlerts([], null), [], "unread stamps alert nothing");
  const went = jobAlerts([], late);
  assert.equal(went.length, 1);
  assert.equal(went[0].key, "job:macrolog:LATE");
  assert.match(went[0].text, /^The macro release log hasn't finished a run in 2h\. Past ~6h, releases it missed are lost to the calendar-windows study for good \(those hours stay unlabelled\)\. Check the lab-api logs\.$/);
  assert.deepEqual(jobAlerts(["macrolog"], late), []);
  assert.deepEqual(jobAlerts(["macrolog"], ok), [{ key: "job:macrolog:OK", text: "The macro release log is running again." }]);
  assert.deepEqual(digestState({ asOf: 1, watchedJobs: late }).lateJobs, { macrolog: 1 }, "each late job with the time it was last said");
  assert.equal(digestState({ asOf: 1 }).lateJobs, null, "unread = null: the next run alerts nothing about jobs");
  const dig = readFileSync(new URL("./opsDigest.mjs", import.meta.url), "utf8");
  assert.match(dig, /watchedJobs = alertJobs\(beats, nowMs\)/);
});
