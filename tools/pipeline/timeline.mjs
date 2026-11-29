#!/usr/bin/env node
// Backfills the public timeline's history (app/lib/pipelineHistory.mjs) from the git history of
// docs/research/pipeline-stages.json: each recorded snapshot against the one before it (rules app/lib/pipelineTimeline.mjs).
// Run once with a full clone (`git fetch --unshallow`); after that the daily watcher appends (watch.mjs --write).
//
//   node tools/pipeline/timeline.mjs --backfill     write the module
//   node tools/pipeline/timeline.mjs                print the events, write nothing
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { timelineEvents, appendHistory, historyModule, HISTORY_MODULE_PATH } from "../../app/lib/pipelineTimeline.mjs";
import { SNAPSHOT_PATH } from "../../app/lib/pipelineWatch.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
if (git("rev-parse", "--is-shallow-repository").trim() === "true") {
  console.error("Shallow clone: run `git fetch --unshallow` first, or the history starts mid-way.");
  process.exit(2);
}
const commits = git("log", "--reverse", "--format=%H", "--", SNAPSHOT_PATH).split("\n").filter(Boolean);
let prev = null, history = [];
for (const c of commits) {
  let snap;
  try { snap = JSON.parse(git("show", `${c}:${SNAPSHOT_PATH}`)); } catch { continue; }
  history = appendHistory(history, timelineEvents(prev, snap));
  prev = snap;
}
if (process.argv.includes("--backfill")) {
  writeFileSync(resolve(ROOT, HISTORY_MODULE_PATH), historyModule(history));
  console.log(`wrote ${history.length} events from ${commits.length} snapshots to ${HISTORY_MODULE_PATH}`);
} else {
  console.log(JSON.stringify(history, null, 2));
}
