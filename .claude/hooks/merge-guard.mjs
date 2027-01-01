// Claude Code hook (PreToolUse): refuses to merge a pull request unless every check on its newest commit is green.
// Wired in .claude/settings.json. The strong version is GitHub's own branch rule on main; this one tells Claude sooner.
// Fails closed: no answer from GitHub, no checks yet, or a PR number it can't read = exit 2, and settings.json sets
// "onFailure": "block" for a crash, a timeout or a missing file. Tested in tools/claudeHooks.test.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const GREEN = new Set(["success", "skipped", "neutral"]);

/** The PRs a tool call would merge: [{ repo, number }] (repo null = this checkout's), or [] when it merges nothing. */
export function mergeTargets({ tool_name: tool = "", tool_input: input = {} }) {
  if (/merge_pull_request|enable_pr_auto_merge/.test(tool)) return [{ repo: `${input.owner}/${input.repo}`, number: String(input.pullNumber ?? input.pull_number ?? "") }];
  const cmd = String(input.command || "");
  const out = [];
  // A plain GET of …/merge only asks whether the PR was merged.
  if (/(-X|--method|--request)[ =]?["']?[^G\s"']/.test(cmd)) {
    for (const m of cmd.matchAll(/repos\/([^/\s"']+\/[^/\s"']+)\/pulls\/([^/\s"']+)\/(?:merge|ccr\/auto_merge)\b/g)) out.push({ repo: m[1], number: m[2] });
  }
  for (const m of cmd.matchAll(/\bgh\s+pr\s+merge\b([^\n;&|]*)/g)) out.push({ repo: m[1].match(/(?:-R|--repo)[ =]([^\s]+)/)?.[1] || null, number: m[1].match(/(?:^|\s|\/pull\/)#?(\d+)(?=\s|$)/)?.[1] || "" });
  if (/\b(mergePullRequest|enablePullRequestAutoMerge)\b/.test(cmd) && /\bgraphql\b/.test(cmd)) out.push({ repo: null, number: "" });
  return out;
}

/** Why this PR may not be merged, or null when every check is green. */
export function whyNot({ checkRuns, statuses }) {
  if (!Array.isArray(checkRuns) || !Array.isArray(statuses)) return "its checks couldn't be read";
  if (!checkRuns.length) return "no check has run on its newest commit";
  const waiting = [...checkRuns.filter((c) => c.status !== "completed").map((c) => c.name), ...statuses.filter((s) => s.state === "pending").map((s) => s.context)];
  const red = [...checkRuns.filter((c) => c.status === "completed" && !GREEN.has(c.conclusion)).map((c) => c.name), ...statuses.filter((s) => s.state === "failure" || s.state === "error").map((s) => s.context)];
  if (red.length) return `failed: ${red.join(", ")}`;
  return waiting.length ? `still running: ${waiting.join(", ")}` : null;
}

const api = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "pipe"] }));

function check({ repo, number }) {
  if (!/^\d+$/.test(number) || (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo))) return "write the repository and the PR number out in full, so its checks can be read first";
  const r = repo || "{owner}/{repo}"; // gh fills these in from the checkout
  const sha = api(`repos/${r}/pulls/${number}`).head.sha;
  const runs = [];
  for (let page = 1; page <= 10; page++) {
    const got = api(`repos/${r}/commits/${sha}/check-runs?per_page=100&page=${page}`).check_runs;
    runs.push(...got);
    if (got.length < 100) break;
  }
  return whyNot({ checkRuns: runs, statuses: api(`repos/${r}/commits/${sha}/status?per_page=100`).statuses });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    for (const t of mergeTargets(JSON.parse(readFileSync(0, "utf8")))) {
      const why = check(t);
      if (why) { console.error(`Blocked: PR ${t.number || "(no number)"} can't be merged yet, ${why}. Every check must be green first.`); process.exitCode = 2; break; }
    }
  } catch (e) {
    console.error(`Blocked: the merge guard couldn't read the PR's checks (${String(e?.message || e).split("\n")[0]}). Nothing was merged.`);
    process.exitCode = 2;
  }
}
