// The slogan was retired on 2026-12-22 with nothing in its place. It must not come back in code, metadata or marketing text.
// Images can't be read here: look at them when one changes. Run: node --test tools/noSlogan.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const ROOT = new URL("../", import.meta.url).pathname;
const SLOGAN = /plan it\W+(?:<[^>]*>\s*)*(?:run|automate) it\W+(?:<[^>]*>\s*)*prove it/i;
// docs/history.md records what it was; the rest are lists of old words, not copy.
const SKIP = new Set(["docs/history.md", "tools/noSlogan.test.mjs"]);

test("no file says the old slogan", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64e6 }).split("\0")
    .filter((f) => /\.(mjs|js|cjs|ts|tsx|jsx|json|html|css|md|txt|svg|xml|toml)$/.test(f) && !SKIP.has(f));
  assert.ok(files.length > 500);
  const hits = files.filter((f) => { try { return SLOGAN.test(readFileSync(ROOT + f, "utf8")); } catch { return false; } });
  assert.deepEqual(hits, []);
});

test("the pattern catches the forms it was written in", () => {
  for (const s of ["Plan it. Run it. Prove it.", "plan it, run it, prove it", "Plan it.<br>Run it.<br>Prove it.", "plan it · run it · prove it", "Plan it. Run it. <em>Prove it.</em>", "Plan it. Automate it. Prove it."]) assert.match(s, SLOGAN, s);
});
