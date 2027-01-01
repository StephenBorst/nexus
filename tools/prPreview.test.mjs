// PR previews (2026-12-18): pr-checks.yml's "Preview deploy" job puts a same-repo PR's build on Cloudflare Pages as
// pr-<number>.nexus-trading-lab.pages.dev; pr-preview-cleanup.yml deletes it when the PR closes. These pins keep
// the guardrails: production stays deploy.yml's alone, no Cloudflare token reaches fork code, nothing a PR author
// types reaches a shell, and the preview never blocks a PR. Text checks on purpose (no YAML dependency).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../.github/workflows/", import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), "utf8");
const workflows = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const checks = read("pr-checks.yml");
const cleanup = read("pr-preview-cleanup.yml");
const job = (y, name) => {
  const i = y.indexOf(`\n  ${name}:\n`);
  assert.ok(i >= 0, `job ${name}`);
  const rest = y.slice(i + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
};
const preview = job(checks, "preview");
const SAME_REPO = "github.event.pull_request.head.repo.full_name == github.repository";

test("no workflow runs PR code with secrets via pull_request_target or workflow_run", () => {
  for (const f of workflows) assert.doesNotMatch(read(f), /pull_request_target|workflow_run/, f);
});

test("only deploy.yml deploys production (--branch=main) or any worker", () => {
  for (const f of workflows) {
    const y = read(f);
    if (f === "deploy.yml") { assert.match(y, /pages deploy build\/client --project-name=nexus-trading-lab --branch=main/); continue; }
    assert.doesNotMatch(y, /--branch[= ]["']?main\b/, `${f} deploys main`);
    assert.doesNotMatch(y, /wrangler@?\d*\s+deploy\b/, `${f} deploys a worker`);
    assert.doesNotMatch(y, /pages project create/, f);
  }
  assert.match(read("deploy.yml"), /\non:\n {2}push:\n {4}branches: \[main\]\n(?: {4}#[^\n]*\n)* {4}paths-ignore:\n(?: {6}- '[^'\n]+'\n)+ {2}# [^\n]*\n {2}workflow_dispatch:\n/, "production deploys on push to main / by hand only");
});

test("the preview job: same-repo PRs only, pr-<number> branch, Pages only, never a gate", () => {
  assert.ok(preview.includes(`if: \${{ !cancelled() && ${SAME_REPO} }}`), "same-repo gate on the job");
  assert.ok(job(checks, "bundle-budget").includes(`if: ${SAME_REPO}`), "the artifact is uploaded for same-repo PRs only");
  assert.match(preview, /BRANCH="pr-\$PR_NUMBER"/);
  assert.match(preview, /case "\$PR_NUMBER" in ''\|\*\[!0-9\]\*\)/, "the number is checked numeric before use");
  assert.match(preview, /pages deploy build\/client --project-name=nexus-trading-lab \\\n\s+--branch="\$BRANCH"/);
  assert.match(preview, /- name: Deploy to Cloudflare Pages \(preview\)\n\s+id: deploy\n\s+continue-on-error: true\n/, "a failed deploy never fails the PR");
  const after = preview.split("\n      - ").slice(1).filter((s) => /^name: (Check|Post)/.test(s));
  assert.equal(after.length, 2, "the check + comment steps");
  for (const step of after) assert.match(step, /continue-on-error: true/, step.split("\n")[0]);
  assert.match(preview, /timeout-minutes: \d+/);
  assert.match(preview, /group: pr-preview-\$\{\{ github\.event\.pull_request\.number \}\}\n\s+cancel-in-progress: true/);
});

test("least privilege: read-only by default, only preview + cleanup may write PR comments", () => {
  assert.match(checks, /\npermissions:\n {2}contents: read\n/, "workflow-level read-only");
  assert.match(preview, /permissions:\n\s+contents: read\n\s+pull-requests: write\n/);
  assert.equal((checks.match(/pull-requests: write/g) || []).length, 1, "no other job writes");
  assert.match(cleanup, /\npermissions:\n {2}contents: read\n {2}pull-requests: write\n/);
});

test("nothing the PR author types reaches a shell (only number + sha)", () => {
  for (const [f, y] of [["pr-checks.yml", checks], ["pr-preview-cleanup.yml", cleanup]]) {
    assert.doesNotMatch(y, /github\.event\.pull_request\.(title|body|head\.ref|head\.label|user)|github\.head_ref/, f);
    // Expressions inside run: blocks would be pasted into the script before bash sees it. Values go through env.
    for (const block of y.split(/\n\s+run: \|\n/).slice(1)) {
      const body = block.split(/\n\s{0,8}- /)[0];
      assert.doesNotMatch(body, /\$\{\{/, `${f}: an expression inside a run block`);
    }
  }
});

test("cleanup deletes only PREVIEW deployments of pr-<number>, same-repo, best effort", () => {
  assert.match(cleanup, /\non:\n {2}pull_request:\n {4}types: \[closed\]\n/);
  assert.ok(cleanup.includes(`if: ${SAME_REPO}`));
  assert.match(cleanup, /\?env=preview&/);
  assert.match(cleanup, /select\(\.environment == "preview" and \.deployment_trigger\.metadata\.branch == \$b\)/);
  assert.match(cleanup, /BRANCH="pr-\$PR_NUMBER"/);
  assert.match(cleanup, /id: delete\n\s+continue-on-error: true/);
  assert.match(cleanup, /group: pr-preview-\$\{\{ github\.event\.pull_request\.number \}\}\n\s+cancel-in-progress: true/, "closing cancels an in-flight preview deploy");
});

test("PR checks cancel their own stale runs; production keeps its queue", () => {
  assert.match(checks, /\nconcurrency:\n {2}group: pr-checks-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true\n/);
  assert.doesNotMatch(checks + cleanup, /deploy-production/);
});

test("the preview serves what production would build", () => {
  const build = (y) => (y.match(/run: (yarn tsx scripts\/generate-manifest\.ts && yarn vite build[^\n]*)/) || [])[1];
  assert.equal(build(checks), build(read("deploy.yml")));
});
