// Does a change touch only files that never reach the app or a worker? One list, used twice: deploy.yml skips the deploy
// on it (`paths-ignore`, kept identical by docsOnly.test.mjs) and viewport-360.yml skips its job on it.
// Run in CI as `node tools/ci/docsOnly.mjs`: compares the PR's merge commit with its base and prints docs_only=true|false.
// Anything it can't tell is `false`, so the full check runs.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** docs/, .claude/ and the Markdown files at the root (CLAUDE.md, README.md). */
export const DOCS_ONLY_PATHS = Object.freeze(["docs/**", ".claude/**", "*.md"]);

/** @param {string} path */
export const isDocsPath = (path) => /^(docs|\.claude)\/./.test(path) || /^[^/]+\.md$/.test(path);

/** @param {string[]} files */
export const isDocsOnly = (files) => files.length > 0 && files.every(isDocsPath);

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let files = [];
  try {
    // --no-renames: moving app code into docs/ must still show the app file that went away.
    files = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"], { encoding: "utf8" }).split("\0").filter(Boolean);
  } catch (e) {
    console.error(`couldn't list the changed files, so the full check runs: ${e.message}`);
  }
  console.error(`${files.length} changed file(s)`);
  console.log(`docs_only=${isDocsOnly(files)}`);
}
