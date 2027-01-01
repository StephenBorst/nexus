// The two Claude Code hooks (.claude/hooks) run as Claude Code runs them: JSON on stdin, exit 2 = blocked, 0 = allowed.
// The merge guard talks to a stand-in `gh` here, never to GitHub.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { armedByCommand, armedIn } from "../.claude/hooks/live-money-guard.mjs";
import { mergeTargets, whyNot } from "../.claude/hooks/merge-guard.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const hook = (name, input, env = {}) => spawnSync(process.execPath, [join(ROOT, ".claude/hooks", name)], {
  input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT, ...env },
});
const live = (tool_name, tool_input, env) => hook("live-money-guard.mjs", { tool_name, tool_input, cwd: env?.CLAUDE_PROJECT_DIR || ROOT }, env);
const scratch = (t) => { const d = mkdtempSync(join(tmpdir(), "hooks-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };

const PIPELINE = join(ROOT, "app/lib/readPipeline.mjs"), TWAP = join(ROOT, "app/lib/twapGate.mjs"), EXEC = join(ROOT, "workers/nexus-agent-exec/wrangler.toml");

test("settings.json wires both hooks, and a hook that fails blocks", () => {
  const groups = JSON.parse(read(".claude/settings.json")).hooks.PreToolUse;
  const of = (f) => groups.find((g) => g.hooks.some((h) => h.args[0].endsWith(f)));
  for (const f of ["live-money-guard.mjs", "merge-guard.mjs"]) {
    const g = of(f);
    assert.equal(g.hooks.length, 1);
    assert.deepEqual({ ...g.hooks[0], timeout: 0 }, { type: "command", command: "node", args: [`\${CLAUDE_PROJECT_DIR}/.claude/hooks/${f}`], timeout: 0, onFailure: "block" });
    for (const tool of ["Bash", "PowerShell"]) assert.match(tool, new RegExp(`^(?:${g.matcher})$`), f);
  }
  for (const tool of ["Edit", "Write"]) assert.match(tool, new RegExp(`^(?:${of("live-money-guard.mjs").matcher})$`));
  assert.match("mcp__github__merge_pull_request", new RegExp(of("merge-guard.mjs").matcher));
});

test("live guard: turning a switch on is blocked", () => {
  const cases = [
    ["Edit", { file_path: PIPELINE, old_string: 'status: "running",\n    live: false,', new_string: 'status: "running",\n    live: true,' }],
    ["Edit", { file_path: PIPELINE, old_string: "live: false", new_string: "live: true", replace_all: true }],
    ["Edit", { file_path: PIPELINE, old_string: "live: false", new_string: 'live: axis === "btc_lead_lag"' }],
    ["Edit", { file_path: TWAP, old_string: "TWAP_OPEN = false", new_string: "TWAP_OPEN = true" }],
    ["Edit", { file_path: TWAP.replaceAll("/", "\\"), old_string: "not in the file", new_string: "export const TWAP_OPEN = true;" }],
    ["Edit", { file_path: EXEC, old_string: 'GRADED_EXIT_LIVE_LIFT = ""', new_string: 'GRADED_EXIT_LIVE_LIFT = "0xabc@LEVEL_RECLAIM"' }],
    ["Write", { file_path: TWAP, content: read("app/lib/twapGate.mjs").replace("TWAP_OPEN = false", "TWAP_OPEN = !0") }],
    ["Write", { file_path: join(ROOT, "workers/nexus-carry-engine/wrangler.toml"), content: '[vars]\nCARRY_LIVE = "true"\n' }],
    ["Bash", { command: "sed -i 's/live: false/live: true/' app/lib/readPipeline.mjs" }],
    ["Bash", { command: "cd workers/nexus-carry-engine && npx wrangler deploy --var CARRY_LIVE:true" }],
    ["Bash", { command: "echo true | npx wrangler secret put CARRY_LIVE" }],
  ];
  for (const [tool, input] of cases) {
    const r = live(tool, input);
    assert.equal(r.status, 2, JSON.stringify(input).slice(0, 160));
    assert.match(r.stderr, /arm live money/);
  }
});

test("live guard: everyday work is allowed, and so is switching off", (t) => {
  const d = scratch(t), armed = join(d, "app/lib/readPipeline.mjs");
  mkdirSync(dirname(armed), { recursive: true });
  writeFileSync(armed, 'x({\r\n  status: "running",\r\n  live: true,\r\n})\r\n');
  const cases = [
    ["Edit", { file_path: armed, old_string: "live: true", new_string: "live: false" }],
    ["Edit", { file_path: armed, old_string: '  status: "running",\n  live: true,', new_string: '  status: "stopped",\n  live: true,' }],
    ["Edit", { file_path: PIPELINE, old_string: 'status: "running",\n    live: false,', new_string: 'status: "stopped",\n    live: false,' }],
    ["Write", { file_path: TWAP, content: read("app/lib/twapGate.mjs") }],
    ["Write", { file_path: join(ROOT, "docs/runbooks/x.md"), content: "Arm: CARRY_LIVE=true" }],
    ["Write", { file_path: join(ROOT, "app/lib/x.test.mjs"), content: 'run({ CARRY_LIVE: "true" })' }],
    ["Write", { file_path: join(ROOT, "app/lib/x.mjs"), content: 'const row = { live: true }; if (env.CARRY_LIVE === "true") go();' }],
    ["Bash", { command: 'grep -rn "CARRY_LIVE=true" workers' }],
    ["Bash", { command: "node --test app/lib/readPipeline.test.mjs" }],
  ];
  for (const [tool, input] of cases) {
    const r = live(tool, input);
    assert.equal(r.status, 0, `${JSON.stringify(input).slice(0, 160)}\n${r.stderr}`);
    assert.equal(r.stdout + r.stderr, "");
  }
});

test("live guard: a switch a script turned on is caught at the commit", (t) => {
  const d = scratch(t), f = join(d, "app/lib/twapGate.mjs");
  const git = (...a) => assert.equal(spawnSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a]).status, 0, a[0]);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, "export const TWAP_OPEN = false;\n");
  git("init", "-q"); git("add", "-A"); git("commit", "-qm", "off");
  const commit = () => live("Bash", { command: "git add -A && git commit -m x" }, { CLAUDE_PROJECT_DIR: d });
  assert.equal(commit().status, 0);
  writeFileSync(f, "export const TWAP_OPEN = true;\n");
  const r = commit();
  assert.equal(r.status, 2);
  assert.match(r.stderr, /TWAP_OPEN/);
});

test("nothing in the repo is armed today, and the guard can see every switch", () => {
  for (const [path, name, off, on] of [
    ["app/lib/readPipeline.mjs", /live/, "live: false", "live: true"],
    ["app/lib/twapGate.mjs", /TWAP_OPEN/, "TWAP_OPEN = false", "TWAP_OPEN = true"],
    ...["nexus-lab-api", "nexus-agent-exec", "nexus-agent-brain"].map((w) => [`workers/${w}/wrangler.toml`, /GRADED_EXIT_LIVE_LIFT/, 'GRADED_EXIT_LIVE_LIFT = ""', 'GRADED_EXIT_LIVE_LIFT = "0xa@LEVEL_RECLAIM"']),
  ]) {
    const src = read(path);
    assert.ok(src.includes(off), `${path} still spells its switch "${off}"`);
    assert.deepEqual(armedIn(path, src), [], path);
    assert.match(armedIn(path, src.replace(off, on))[0]?.name ?? "", name, path);
  }
  assert.deepEqual(armedByCommand("wrangler deploy --var CARRY_LIVE_CAPITAL:150"), []);
});

test("both guards block when they can't read the call", () => {
  for (const f of ["live-money-guard.mjs", "merge-guard.mjs"]) for (const bad of ["", "not json"]) assert.equal(hook(f, bad).status, 2, f);
  assert.equal(live("Edit", {}).status, 2);
});

const OK = { name: "Tests", status: "completed", conclusion: "success" };
const MERGE = "gh api -X PUT repos/StephenBorst/nexus/pulls/7/merge -f merge_method=squash";

test("merge guard: finds the merges, and only the merges", () => {
  const to = (command) => mergeTargets({ tool_name: "Bash", tool_input: { command } });
  assert.deepEqual(to(MERGE), [{ repo: "StephenBorst/nexus", number: "7" }]);
  assert.deepEqual(to("gh api repos/a/b/pulls/8/ccr/auto_merge -X PUT -f merge_method=squash"), [{ repo: "a/b", number: "8" }]);
  assert.deepEqual(to("gh pr merge 9 --squash -R a/b"), [{ repo: "a/b", number: "9" }]);
  assert.deepEqual(to("gh pr merge --squash"), [{ repo: null, number: "" }]);
  assert.deepEqual(mergeTargets({ tool_name: "mcp__github__merge_pull_request", tool_input: { owner: "a", repo: "b", pullNumber: 3 } }), [{ repo: "a/b", number: "3" }]);
  for (const c of ["git merge --no-edit FETCH_HEAD", "gh api repos/a/b/pulls/7/merge", "gh api repos/a/b/pulls/7", "yarn test"]) assert.deepEqual(to(c), [], c);
});

test("merge guard: green passes; red, running, missing or unread doesn't", () => {
  assert.equal(whyNot({ checkRuns: [OK, { ...OK, name: "360", conclusion: "skipped" }], statuses: [{ context: "x", state: "success" }] }), null);
  assert.match(whyNot({ checkRuns: [OK, { name: "360", status: "in_progress", conclusion: null }], statuses: [] }), /still running: 360/);
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required", null]) assert.match(whyNot({ checkRuns: [OK, { ...OK, name: "360", conclusion }], statuses: [] }), /failed: 360/);
  assert.match(whyNot({ checkRuns: [OK], statuses: [{ context: "approvals", state: "failure" }] }), /approvals/);
  assert.match(whyNot({ checkRuns: [], statuses: [] }), /no check/);
  assert.match(whyNot({ checkRuns: undefined, statuses: [] }), /couldn't be read/);
});

test("merge guard, end to end: one blocked merge, one allowed merge, and no answer from GitHub blocks", { skip: process.platform === "win32" && "the stand-in gh is a shell script" }, (t) => {
  const d = scratch(t), gh = join(d, "gh");
  const run = (conclusion, command = MERGE) => {
    writeFileSync(gh, conclusion ? `#!/bin/sh
case "$2" in
  */check-runs*) echo '{"check_runs":[{"name":"Tests","status":"completed","conclusion":"${conclusion}"}]}' ;;
  */status*) echo '{"statuses":[]}' ;;
  */pulls/7) echo '{"head":{"sha":"abc"}}' ;;
  *) exit 1 ;;
esac
` : "#!/bin/sh\nexit 1\n");
    chmodSync(gh, 0o755);
    return hook("merge-guard.mjs", { tool_name: "Bash", tool_input: { command } }, { PATH: `${d}${delimiter}${process.env.PATH}` });
  };
  const red = run("failure");
  assert.equal(red.status, 2);
  assert.match(red.stderr, /PR 7 can't be merged yet, failed: Tests/);
  assert.equal(run("success").status, 0);
  assert.equal(run(null).status, 2, "GitHub didn't answer");
  assert.equal(run("success", "gh api -X PUT repos/a/b/pulls/$N/merge").status, 2, "a number it can't read");
  assert.equal(run(null, "git status").status, 0, "other commands never ask GitHub");
});
