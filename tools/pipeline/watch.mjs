#!/usr/bin/env node
// The daily pipeline watcher's one command. Compares the served scoreboard with the recorded stages
// (docs/research/pipeline-stages.json) and prints what changed, as JSON. Rules: app/lib/pipelineWatch.mjs.
//
//   node tools/pipeline/watch.mjs [--from scorecard.json] [--write]
//
//   --from   read a saved GET /intel/axis-backtest instead of fetching it (cloud sessions: Node's fetch
//            ignores HTTPS_PROXY, so curl it to a file first, or run with NODE_USE_ENV_PROXY=1)
//   --judgments  read the paper verdicts from a saved file (the `verdicts` object of GET /signals/paper-verdicts)
//            instead of fetching them (null = the route answered 404: no judgment); without it each clearable read's
//            verdict is fetched (run with NODE_USE_ENV_PROXY=1 in a cloud session). An unread verdict decides nothing.
//   --write  record the served stages + promotion locks + failing labels in the snapshot, the locks in
//            app/lib/promotionLocks.mjs, the failing labels in app/lib/failingReads.mjs, and appends the dated
//            changes to the public timeline's history (app/lib/pipelineHistory.mjs, rules pipelineTimeline.mjs)
//            (the watcher PR does this; nothing else does)
//
// Prints { ok, asOf, changed, changes, issues, pr:{title,body} }. Exit 0 whether or not anything
// changed; exit 2 when the scoreboard can't be read (that is never a change).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { stateFromScorecard, diffPipeline, changeReport, SNAPSHOT_PATH, LOCKS_MODULE_PATH, promotionLocksModule, FAILING_MODULE_PATH, failingReadsModule } from "../../app/lib/pipelineWatch.mjs";
import { slimJudgment, judgmentAxes } from "../../app/lib/wirePipeline.mjs";
import { timelineEvents, appendHistory, historyModule, HISTORY_MODULE_PATH } from "../../app/lib/pipelineTimeline.mjs";
import { PIPELINE_HISTORY } from "../../app/lib/pipelineHistory.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const API = "https://og.nexustradinglabs.com";
const URL_ = `${API}/intel/axis-backtest`;
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

const fail = (why) => { console.log(JSON.stringify({ ok: false, error: why }, null, 2)); process.exit(2); };

/**
 * For a FAIL verdict, check if docs/research/postmortem-<slug>.md already exists on disk.
 * If it does, skip the reminder so completed post-mortems stop getting flagged.
 */
export function pendingPostmortemTodos(changes, root = ROOT) {
  const todos = [];
  for (const c of changes || []) {
    if (c?.kind === "verdict" && c?.to === "FAIL") {
      const slug = c.key ? c.key.split(":")[1] : c.name?.replace(/ paper verdict$/, "");
      const doc = `docs/research/postmortem-${slug}.md`;
      if (!existsSync(resolve(root, doc))) {
        todos.push(`${slug} FAIL: post-mortem \`${doc}\` (owner digest step).`);
      }
    }
  }
  return todos;
}

export async function runWatch(options = {}) {
  const root = options.root || ROOT;
  const from = options.from ?? opt("--from");
  let sc;
  try {
    sc = from ? JSON.parse(readFileSync(from, "utf8")) : await (await fetch(URL_, { signal: AbortSignal.timeout(60000) })).json();
  } catch (e) { fail(`scoreboard unreadable: ${String(e?.message || e).slice(0, 120)}`); }

  const cur = stateFromScorecard(sc);
  if (!cur) fail("scoreboard has no pipeline block");

  const snapFile = resolve(root, SNAPSHOT_PATH);
  const snap = JSON.parse(readFileSync(snapFile, "utf8"));

  // Every recorded paper verdict in one read (/signals/paper-verdicts, any stage; FAIL-day drill 2026-12-05). CLEARED
  // reads the same: a read with no recorded verdict = null (none), the route unread = every key missing (kept, reported).
  let verdicts;
  const judgmentsOpt = options.judgments ?? opt("--judgments");
  if (judgmentsOpt) {
    try { verdicts = JSON.parse(readFileSync(judgmentsOpt, "utf8")); } catch (e) { fail(`judgments file unreadable: ${String(e?.message || e).slice(0, 120)}`); }
  } else {
    try {
      const r = await fetch(`${API}/signals/paper-verdicts`, { signal: AbortSignal.timeout(30000) });
      const body = r.ok ? await r.json() : null;
      if (body?.ok && body.verdicts && typeof body.verdicts === "object") verdicts = body.verdicts;
    } catch { /* unread */ }
  }
  const axes = [...new Set([...judgmentAxes(sc.pipeline.reads), ...Object.keys(snap.cleared || {})])].sort();
  cur.verdicts = verdicts;
  cur.judgments = verdicts ? Object.fromEntries(axes.map((a) => [a, verdicts[a] ? slimJudgment(verdicts[a]) : null])) : {};
  const { changes, issues, next } = diffPipeline(snap, cur);
  const pr = changes.length ? changeReport(changes, issues, cur.asOf) : null;
  const todo = pendingPostmortemTodos(changes, root);
  if (pr && todo.length) {
    pr.body = `${pr.body}\n\n### borst's to do\n${todo.map((t) => `- ${t}`).join("\n")}`;
  }

  if ((options.write ?? flag("--write")) && changes.length) {
    const written = { note: snap.note, recordedAt: new Date().toISOString(), ...next };
    writeFileSync(snapFile, JSON.stringify(written, null, 2) + "\n");
    writeFileSync(resolve(root, HISTORY_MODULE_PATH), historyModule(appendHistory([...PIPELINE_HISTORY], timelineEvents(snap, written))));
    writeFileSync(resolve(root, LOCKS_MODULE_PATH), promotionLocksModule(next.locks));
    writeFileSync(resolve(root, FAILING_MODULE_PATH), failingReadsModule(next.failing));
  }
  return { ok: true, asOf: cur.asOf, changed: changes.length > 0, changes, issues, pr, todo };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runWatch();
  console.log(JSON.stringify(result, null, 2));
}
