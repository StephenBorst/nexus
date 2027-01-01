// What a docs-only change may skip: the production deploy and the 360px job, and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DOCS_ONLY_PATHS, isDocsOnly, isDocsPath } from "./docsOnly.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), "utf8");

test("docs only means every file, and an empty or unread list is not docs only", () => {
  assert.equal(isDocsOnly(["docs/brand.md", "docs/research/pipeline-stages.json", ".claude/rules/proof.md", "CLAUDE.md"]), true);
  for (const f of ["app/lib/readPipeline.mjs", "workers/x/README.md", "public/llms.txt", ".github/workflows/deploy.yml", "tools/ci/docsOnly.mjs", "app/docs/x.ts", "docs", "package.json"]) {
    assert.equal(isDocsPath(f), false, f);
    assert.equal(isDocsOnly(["docs/brand.md", f]), false, f);
  }
  assert.equal(isDocsOnly([]), false);
});

test("deploy.yml ignores exactly the same paths", () => {
  const list = read(".github/workflows/deploy.yml").match(/\n {4}paths-ignore:\n((?: {6}- '[^'\n]+'\n)+)/)[1];
  assert.deepEqual([...list.matchAll(/- '([^']+)'/g)].map((m) => m[1]), [...DOCS_ONLY_PATHS]);
});

test("nothing that ships reads a file from those paths, so skipping the deploy loses nothing", () => {
  const files = execFileSync("git", ["ls-files", "-z", "app", "functions", "scripts", "workers", "vite.config.ts", "build.ts"], { cwd: ROOT, encoding: "utf8" })
    .split("\0").filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f) && !/\.test\./.test(f));
  assert.ok(files.length > 500, `${files.length} files looked at`);
  const loads = /(?:\bfrom|\bimport|\brequire|\breadFile(?:Sync)?|\bURL|\bglob)\s*\(?\s*["'`](?:\.{1,2}\/|@\/|\/)*(?:docs\/|\.claude\/|(?:CLAUDE|README|FEEDBACK)\.md)/;
  assert.match('import x from "../../docs/research/a.json"', loads);
  assert.deepEqual(files.filter((f) => loads.test(read(f))), []);
});

test("the 360px job is skipped inside the workflow, and runs whenever the answer isn't a clear yes", () => {
  const y = read(".github/workflows/viewport-360.yml");
  assert.doesNotMatch(y.slice(0, y.indexOf("\njobs:")).replace(/#.*$/gm, ""), /paths/, "a workflow-level filter would leave a required check Pending for ever");
  assert.ok(y.includes("    needs: changes\n"));
  assert.ok(y.includes("    if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}\n"));
});

test("the script reads a real merge commit: docs only, mixed, a file moved into docs/, and no base", (t) => {
  const d = mkdtempSync(join(tmpdir(), "docs-only-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const git = (...a) => assert.equal(spawnSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a]).status, 0, a.join(" "));
  const put = (f, text) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), text); };
  const answer = () => spawnSync(process.execPath, [join(ROOT, "tools/ci/docsOnly.mjs")], { cwd: d, encoding: "utf8" }).stdout.trim();
  const commit = () => { git("add", "-A"); git("commit", "-qm", "x"); };
  git("init", "-q", "-b", "main");
  put("app/a.ts", "export const a = 1;\n".repeat(20)); put("docs/a.md", "a"); commit();
  assert.equal(answer(), "docs_only=false", "no base to compare with");
  const pr = (change) => { git("checkout", "-q", "-B", "pr", "main"); change(); commit(); git("checkout", "-q", "-B", "merge", "main"); git("merge", "-q", "--no-ff", "-m", "m", "pr"); return answer(); };
  assert.equal(pr(() => put("docs/a.md", "b")), "docs_only=true");
  assert.equal(pr(() => { put("docs/a.md", "b"); put("app/a.ts", "2"); }), "docs_only=false");
  assert.equal(pr(() => renameSync(join(d, "app/a.ts"), join(d, "docs/a.ts"))), "docs_only=false");
});

test("the deploy never installs from a saved copy", () => {
  const y = read(".github/workflows/deploy.yml");
  assert.doesNotMatch(y, /actions\/cache|yarn-install|cache:/);
  assert.match(y, /yarn install --frozen-lockfile/);
});
