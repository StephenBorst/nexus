// Runs every *.test.mjs in the repo (app/lib, tools, workers) with node's built-in runner, each file in its own process.
// Used by CI (pr-checks.yml + deploy.yml) and locally: `yarn test` / `node tools/run-tests.mjs`.
// Worker tests import their worker's deps (@noble/*, bs58, viem) — run `npm ci` in
// workers/nexus-lab-api, workers/nexus-agent-exec and workers/nexus-carry-engine first.
//
// Three things keep it quick, none of which skips or changes a test:
//   - one file per core at a time (`node --test` leaves one idle);
//   - the slow files start first (the CLI sorts by name, so the slowest ones used to start last and run on alone);
//   - the files share one compile cache, made for this run and deleted after it.
// To see where the time goes: `node tools/run-tests.mjs --slowest 20`.
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { run } from "node:test";
import { spec, tap } from "node:test/reporters";

const SKIP = new Set(["node_modules", ".git", "build", "dist", ".cache"]);
const ROOTS = ["app", "tools", "workers"];

// Order only, slowest first. A file missing here still runs (after these), and a name that no longer exists is ignored,
// so this list can go stale without harm. Refresh it from `--slowest`.
const SLOW_FIRST = [
  "workers/nexus-agent-exec/liveExecution.test.mjs",
  "workers/nexus-lab-api/routes-trade.test.mjs",
  "workers/nexus-lab-api/oiCoilBreakOkx.test.mjs",
  "workers/nexus-lab-api/histArchive.test.mjs",
  "workers/nexus-lab-api/basisRelativeFade.test.mjs",
  "workers/nexus-carry-engine/carryBooks.test.mjs",
  "workers/nexus-lab-api/oiCoilBreakV2.test.mjs",
  "workers/nexus-lab-api/quietRunner.test.mjs",
  "workers/nexus-lab-api/registeredReadLive.test.mjs",
  "workers/nexus-lab-api/relativeReversal.test.mjs",
  "workers/nexus-lab-api/slowTrend.test.mjs",
  "workers/nexus-lab-api/oiFlushSnap.test.mjs",
  "workers/nexus-lab-api/axisbt.memo.test.mjs",
  "workers/nexus-lab-api/axisbt.horizons.test.mjs",
  "workers/nexus-lab-api/quietReclaim.test.mjs",
  "tools/useBeforeDefine.test.mjs",
];

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".test.mjs")) out.push(p);
  }
  return out;
}

const found = ROOTS.flatMap((r) => walk(r, [])).sort();
if (!found.length) {
  console.error("run-tests: no *.test.mjs files found");
  process.exit(1);
}
const first = SLOW_FIRST.filter((f) => found.includes(f));
const files = [...new Set([...first, ...found])];
console.log(`run-tests: ${files.length} test files`);

const at = process.argv.indexOf("--slowest"), slowest = at > 0 ? Number(process.argv[at + 1]) || 20 : 0;
const cache = process.env.NODE_COMPILE_CACHE ? null : mkdtempSync(join(tmpdir(), "nexus-test-cache-"));
if (cache) process.env.NODE_COMPILE_CACHE = cache; // the test processes inherit it
process.on("exit", () => { if (cache && existsSync(cache)) rmSync(cache, { recursive: true, force: true }); });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));

// Red until the whole run has said it passed: a runner that dies half way is a failure, never a quiet green.
process.exitCode = 1;
const started = Date.now(), times = [], ran = new Set();
let failed = 0, done = null;
const stream = run({ files: files.map((f) => resolve(f)), concurrency: availableParallelism() });
stream.on("test:fail", (t) => { if (t.todo === undefined || t.todo === false) failed++; });
stream.on("test:summary", (s) => {
  if (s.file) { ran.add(resolve(s.file)); times.push([s.duration_ms, relative(process.cwd(), s.file)]); } else done = s;
});
stream.on("end", () => {
  const missing = files.filter((f) => !ran.has(resolve(f)));
  if (missing.length) console.error(`run-tests: FAILED, ${missing.length} files ran no tests: ${missing.slice(0, 10).join(", ")}`);
  if (slowest) for (const [ms, f] of times.sort((a, b) => b[0] - a[0]).slice(0, slowest)) console.log(`${(ms / 1000).toFixed(1).padStart(7)} s  ${f}`);
  console.log(`run-tests: ${done?.counts?.tests ?? 0} tests in ${files.length} files, ${failed} failed, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (done?.success && !failed && !missing.length) process.exitCode = 0;
});
// The same output as `node --test`: readable on a terminal, TAP in a log.
(process.stdout.isTTY ? stream.compose(spec) : stream.compose(tap)).pipe(process.stdout);
