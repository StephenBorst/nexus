// tools/check-palette.mjs on the pages the workers render: the retired canvas and live-money amber fail the PR check.
// Run: node --test tools/check-palette.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const READS = ["app/config/theme.ts", "app/styles/theme.css", "app/lib/chartTheme.mjs", "public/tradingview/chart.css", "public/config.js"];

/** The check's answer for a small repo holding its real inputs plus these worker files. */
function check(files) {
  const root = mkdtempSync(join(tmpdir(), "nexus-palette-"));
  try {
    const put = (p, write) => { mkdirSync(dirname(join(root, p)), { recursive: true }); write(join(root, p)); };
    for (const p of READS) put(p, (to) => copyFileSync(join(REPO, p), to));
    for (const [p, text] of Object.entries(files)) put(p, (to) => writeFileSync(to, text));
    const r = spawnSync(process.execPath, [join(REPO, "tools/check-palette.mjs")], { cwd: root, encoding: "utf8" });
    return { ok: r.status === 0, err: r.stderr };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test("a worker page on the brand's own colours passes, soft amber on an error included", () => {
  const r = check({ "workers/api/page.mjs": '<body style="background:#050608;color:#a1a1aa"><style>.err{color:#e0a458}</style>' });
  assert.ok(r.ok, r.err);
});

test("the retired canvas, hard amber and an unnamed colour each fail, by file and line, in any worker and either notation", () => {
  for (const [colour, why] of [["#0a0a0b", /not a token/], ["#FBBF24", /live-money faults only/], ["rgba(251, 191, 36, 0.5)", /live-money faults only/], ["#123456", /not a token/]]) {
    const r = check({ "workers/new-worker/sub/index.js": `\n<body style="background:${colour}">` });
    assert.equal(r.ok, false, colour);
    assert.match(r.err, /workers\/new-worker\/sub\/index\.js:2/);
    assert.match(r.err, why, colour);
  }
});

test("tests and installed packages aren't pages", () => {
  const r = check({ "workers/api/page.test.mjs": '"#0a0a0b"', "workers/api/node_modules/x/index.js": '"#0a0a0b"', "workers/api/index.js": "" });
  assert.ok(r.ok, r.err);
});
