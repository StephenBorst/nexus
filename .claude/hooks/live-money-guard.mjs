// Claude Code hook (PreToolUse): refuses a change that arms live money. Wired in .claude/settings.json.
// Arming is borst's own hand on the switch, so there is no override here: he changes that one line himself (GitHub's web
// editor is enough). Switching something OFF always passes, and so does any edit that leaves the switches as they were.
//
// Two nets: (1) the edit or command itself, judged by what the file would say AFTER it; (2) `git commit`, judged by the
// files on disk against the last commit, which catches a switch a script changed.
// Fails closed: a refusal is exit 2, and settings.json sets "onFailure": "block" for a crash, a timeout or a missing file.
// It stops mistakes, not a determined bypass: the tests that pin each switch off (openTesting, liveLift, carryBooks,
// twapGate) run in CI and before every deploy. Tested in tools/claudeHooks.test.mjs.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const OFF = `["'\`]?(?:false|off|0)?["'\`]?\\s*(?:[,;#}\\s\\\\/]|$)`; // "", false, "false", 0: switched off
/** Each switch: its name on screen, what an ARMED line looks like, and the one file it lives in (else any file). */
export const SWITCHES = Object.freeze([
  { name: "live (app/lib/readPipeline.mjs)", file: /(^|\/)app\/lib\/readPipeline\.mjs$/, armed: new RegExp(`\\blive["']?\\s*:\\s*(?!${OFF})[^\\n]+`, "g") },
  { name: "TWAP_OPEN", armed: new RegExp(`\\bTWAP_OPEN\\s*=\\s*(?![=>])(?!${OFF})[^\\n]+`, "g") },
  { name: "GRADED_EXIT_LIVE_LIFT", armed: new RegExp(`\\bGRADED_EXIT_LIVE_LIFT["']?\\s*[:=]\\s*(?![=>])(?!${OFF})[^\\n]+`, "g") },
  { name: "CARRY_LIVE", armed: new RegExp(`\\bCARRY_LIVE["']?\\s*[:=]\\s*(?![=>])(?!${OFF})[^\\n]+`, "g") },
]);

const slash = (p) => String(p || "").replaceAll("\\", "/");
const lf = (s) => String(s ?? "").replaceAll("\r\n", "\n");
/** Prose and tests name the switches without setting them. */
const inert = (path) => /\.md$|\.test\.mjs$/.test(slash(path));
/** Full-line comments can't arm anything. */
const code = (s) => lf(s).split("\n").filter((l) => !/^\s*(\/\/|#|\*|\/\*)/.test(l)).join("\n");

/** Armed lines in `text`, as if it were the file at `path`: [{ name, line }]. */
export function armedIn(path, text) {
  if (inert(path)) return [];
  const src = code(text);
  return SWITCHES.filter((s) => !s.file || s.file.test(slash(path)))
    .flatMap((s) => [...src.matchAll(s.armed)].map((m) => ({ name: s.name, line: m[0].trim() })));
}

/** Names of the switches armed in `after` that were not already armed, word for word, in `before`. */
export function newlyArmed(path, before, after) {
  const had = armedIn(path, before).map((a) => a.line);
  const fresh = armedIn(path, after).filter((a) => { const i = had.indexOf(a.line); if (i < 0) return true; had.splice(i, 1); return false; });
  return [...new Set(fresh.map((a) => a.name))];
}

/** The file's text once the edits are made. An old_string that isn't there is judged as added text. */
export function applyEdits(text, edits) {
  let out = lf(text);
  for (const e of edits) {
    const from = lf(e.old_string), to = lf(e.new_string);
    if (from && out.includes(from)) out = e.replace_all ? out.split(from).join(to) : out.replace(from, () => to);
    else out += `\n${to}`;
  }
  return out;
}

/** A command that only reads: searching for a switch is fine. */
const readsOnly = (cmd) => /^\s*(cd [^;&|]+(&&|;)\s*)?(grep|rg|cat|head|tail|git (grep|log|diff|show|blame))\b/.test(cmd)
  && !/[>`]|\$\(|&&.*&&|;.*;|\|\s*(sh|bash|tee|xargs|node|python3?|perl)\b|\b(sed -i|wrangler)\b/.test(cmd);

/** Switch names a shell command would arm, read from its own text. */
export function armedByCommand(cmd) {
  const c = lf(cmd);
  if (readsOnly(c)) return [];
  const out = SWITCHES.filter((s) => (!s.file || /readPipeline/.test(c)) && [...c.matchAll(s.armed)].length).map((s) => s.name);
  const put = c.match(/\bsecret\s+put\s+["']?(CARRY_LIVE|GRADED_EXIT_LIVE_LIFT)\b/);
  if (put) out.push(put[1]);
  return [...new Set(out)];
}

const isCommit = (cmd) => /\bgit\b[^\n;&|]*\bcommit\b/.test(cmd);

/** Switches armed on disk but not in the last commit. */
function armedOnDisk(root) {
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8", timeout: 15_000, stdio: ["ignore", "pipe", "pipe"] });
  const files = git("ls-files", "app/lib/readPipeline.mjs", "app/lib/twapGate.mjs", "workers/*/wrangler.toml", ".github/workflows").split("\n").filter(Boolean);
  const head = new Set(git("ls-tree", "-r", "--name-only", "HEAD").split("\n"));
  return [...new Set(files.filter((f) => existsSync(join(root, f)))
    .flatMap((f) => newlyArmed(f, head.has(f) ? git("show", `HEAD:${f}`) : "", readFileSync(join(root, f), "utf8"))))];
}

/** What the tool call would arm: [] = nothing, let it through. */
export function judge({ tool_name: tool, tool_input: input = {}, cwd }) {
  if (typeof input.command === "string") {
    const named = armedByCommand(input.command);
    return named.length || !isCommit(input.command) ? named : armedOnDisk(process.env.CLAUDE_PROJECT_DIR || cwd || ".");
  }
  const path = input.file_path || input.notebook_path;
  if (!path) throw new Error(`no file path in a ${tool} call`);
  const abs = resolve(cwd || ".", path), before = existsSync(abs) ? readFileSync(abs, "utf8") : "";
  const after = tool === "Write" ? input.content : applyEdits(before, input.edits || [{ ...input, new_string: input.new_string ?? input.new_source }]);
  return newlyArmed(path, before, after);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const armed = judge(JSON.parse(readFileSync(0, "utf8")));
    if (armed.length) {
      console.error(`Blocked: this would arm live money (${armed.join(", ")}). Only borst arms a live switch, with his own hand: he edits that line himself on GitHub, in its own PR. Leave it off and tell him what you wanted to change and why.`);
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(`Blocked: the live-money guard couldn't check this call (${e?.message || e}). Fix .claude/hooks/live-money-guard.mjs; don't work around it.`);
    process.exitCode = 2;
  }
}
