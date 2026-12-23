#!/usr/bin/env node
// ── Retired-words guard ───────────────────────────────────────────────────────
// Stages, verdicts, the badge and "graded" copy were retired on 2026-12-23 (docs/research/open-testing-2026-12-23.md).
// Strategies are running or stopped, `live` is a hand-set switch, and /proof is the raw record. Say it plainly:
//   a call SETTLES from public price · a read is MEASURED · the exit is the HOUSE EXIT · a record is a record.
//
// Two layers over the shipped code (tests excluded):
//   1. TERMS: retired names, anywhere in a file, comments included. A new one fails.
//   2. WORDS: grade / verdict / judge / trustless / bots, only in text a person or the assistant reads
//      (string literals, templates, JSX text). Code names (gradeCall, gradedOutcome, "GRADED") are not copy.
// What must stay is listed below with its exact count and the reason, so it can only shrink.
//
//   node tools/check-copy.mjs        # check (exit 1 on a hit)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";

const ROOT = new URL("../", import.meta.url).pathname;
const PATHS = ["app", "workers", "functions", "bankr-x402", "index.html", "public/config.js", "public/llms.txt", "public/arena-api.md", "public/manifest.json", "public/locales/extend"];

export const TERMS = [
  /CLEARED/, /TRADEABLE/, /VALIDATED LEAD/i, /first[- ]30\b/i, /graded traders/i, /TRUSTLESS/, /proven (edge|strateg)/i,
  /paper[-_ ]?judge(?!ment)/i, /promotion[-_ ]?locks?/i, /badge[-_ ]?bar/i, /Graveyard/i, /HowWeGrade/, /VerdictShare/, /courtroom/i,
  /plan it\W+(run|automate) it\W+prove it/i,
];
export const WORDS = /(?<![-\w])(?:(?:un|re-?)?grad(?:e|es|ed|er|ers|ing|eable)|verdicts?|judg(?:e|es|ed|ing)|trustless(?:ly|ness)?|bots?)(?![-\w])/i;

const SIGNED = "signed or hash-pinned text: a changed byte breaks its signature";
const GUARD = "a live-money refusal: these files change only in their own reviewed PR";
const RECORDS = "the signed judgment records tools/pipeline/records.mjs reads";

// file → [lines allowed, why]. The count is exact: a removed line lowers it here.
export const TERMS_ALLOWED = {
  "app/lib/livePlanText.mjs": [2, SIGNED],
  "app/lib/paperJudge.mjs": [2, RECORDS],
  "app/lib/paperJudgePage.mjs": [8, SIGNED],
  "app/lib/pipelineRecords.mjs": [2, RECORDS],
  "app/lib/pipelineRecordsWrite.mjs": [4, RECORDS],
  "app/lib/regimeWindow.mjs": [3, "NOT_CLEARED is an outcome id fixed by the signed graded-exit-regime-prereg.md; no screen prints it"],
};
export const WORDS_ALLOWED = {
  "app/lib/livePlanText.mjs": [2, SIGNED],
  "app/lib/paperClaim.mjs": [1, SIGNED],
  "app/lib/paperJudgePage.mjs": [2, SIGNED],
  "app/lib/sealedFire.mjs": [1, SIGNED],
  "app/lib/gradedExit.mjs": [7, GUARD],
  "app/lib/liveLift.mjs": [6, GUARD],
  "app/lib/livePreflight.mjs": [3, GUARD],
  "app/lib/riskSizing.mjs": [1, GUARD],
  "workers/nexus-agent-exec/index.js": [3, GUARD],
  "app/pages/lab/CommandPalette.tsx": [2, "hidden search keywords: typing \"bot\" still finds the agent"],
};

const isCode = (f) => /\.(mjs|cjs|js|jsx|ts|tsx)$/.test(f);
const isTest = (f) => /\.test\.\w+$/.test(f);

/** Lines of `src` that name a retired term. */
export function termHits(src) {
  return src.split("\n").flatMap((line, i) => (TERMS.some((t) => t.test(line)) ? [{ line: i + 1, text: line.trim() }] : []));
}

/** Readable text in a source file (strings, templates, JSX) that uses a retired word. */
export function wordHits(src, file = "x.tsx") {
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, false, kind);
  const K = ts.SyntaxKind;
  const TEXT = new Set([K.StringLiteral, K.NoSubstitutionTemplateLiteral, K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.JsxText]);
  const hits = [];
  const visit = (n) => {
    if (TEXT.has(n.kind)) {
      const text = n.text.replace(/`[^`]*`/g, " ").replace(/\S*[/\\]\S*/g, " ").trim();   // field names in backticks, paths and URLs aren't copy
      const copy = n.kind === K.JsxText || /\s/.test(n.text);                              // one bare word is a key or an enum
      const log = /^\[[\w-]+\]/.test(text);
      if (copy && !log && WORDS.test(text)) hits.push({ line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, text: text.replace(/\s+/g, " ") });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

const compare = (rule, file, hits, allowed) => {
  const max = allowed[file]?.[0] ?? 0;
  if (hits.length === max) return [];
  if (hits.length < max) return [`${file}: ${rule} allows ${max}, only ${hits.length} left. Lower it in tools/check-copy.mjs.`];
  return hits.map((h) => `${file}:${h.line}: ${rule}: ${h.text.slice(0, 160)}${max ? ` (${hits.length} here, ${max} allowed)` : ""}`);
};

export function scan() {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...PATHS], { cwd: ROOT, encoding: "utf8", maxBuffer: 64e6 })
    .split("\0").filter((f) => f && !isTest(f) && (isCode(f) || /\.(toml|json|html|txt|md|css)$/.test(f)) && !/package-lock\.json$/.test(f));
  const problems = [], seen = new Set();
  for (const f of files) {
    let src;
    try { src = readFileSync(ROOT + f, "utf8"); } catch { continue; }   // deleted, not yet staged
    seen.add(f);
    problems.push(...compare("retired term", f, termHits(src), TERMS_ALLOWED));
    if (isCode(f)) problems.push(...compare("retired word in copy", f, wordHits(src, f), WORDS_ALLOWED));
  }
  for (const f of [...Object.keys(TERMS_ALLOWED), ...Object.keys(WORDS_ALLOWED)]) if (!seen.has(f)) problems.push(`${f}: allowed in tools/check-copy.mjs but gone. Remove it.`);
  return { files: files.length, problems };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const { files, problems } = scan();
  if (problems.length) {
    console.log("✗ retired words (docs/research/open-testing-2026-12-23.md):\n");
    for (const p of problems) console.log(`  ${p}`);
    console.log("\nSay it plainly: a call settles from public price, a read is measured, a strategy is running or stopped.");
    process.exit(1);
  }
  console.log(`✓ no retired words in ${files} files`);
}
