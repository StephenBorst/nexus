// Pins Cloudflare KV's 60-second floor on put() expiry.
//
// KV rejects `put(key, value, { expirationTtl })` when expirationTtl < 60 (the write throws, and most of
// our writes are wrapped in best-effort try/catch, so a sub-60s TTL would silently stop caching).
// This test scans every worker source file (not tests) and requires each `expirationTtl:` expression to
// either resolve (literals and named constants, any file) to >= 60, or be wrapped in Math.max(60, ...).
// cacheTtl on get() is a different knob with the same floor of 30s/60s semantics and is deliberately NOT checked.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const KV_MIN_TTL_S = 60;
const ROOT = dirname(fileURLToPath(import.meta.url));
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".wrangler"]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.m?js$/.test(name) && !/\.test\.m?js$/.test(name)) out.push(p);
  }
  return out;
}

const FILES = walk(ROOT).map((file) => ({ file, src: readFileSync(file, "utf8") }));

// name -> [{ file, expr }] for every `const NAME = expr` (including multi-declarator lines).
const DEFS = new Map();
for (const { file, src } of FILES) {
  for (const raw of src.split("\n")) {
    if (!/^\s*(?:export\s+)?const\s/.test(raw)) continue;
    const line = raw.replace(/\s\/\/.*$/, "").replace(/^\s*(?:export\s+)?const\s+/, "");
    for (const m of line.matchAll(/(?:^|,)\s*([A-Za-z_]\w*)\s*=\s*([^,;]+)/g)) {
      if (!DEFS.has(m[1])) DEFS.set(m[1], []);
      DEFS.get(m[1]).push({ file, expr: m[2].trim() });
    }
  }
}

const MATH = new Set(["Math"]);

/** Every numeric value `expr` can take (null = could not be resolved to numbers). */
export function values(expr, file, depth = 0) {
  if (depth > 8) return null;
  const e = String(expr).trim().replace(/(\d)_(?=\d)/g, "$1");
  const ids = [...new Set(e.match(/(?<![.\w])[A-Za-z_]\w*/g) || [])].filter((x) => !MATH.has(x));
  if (!ids.length) {
    const bare = e.replace(/Math\.(?:ceil|floor|round|max|min)/g, "");
    if (!/^[\d\s+\-*/().,]+$/.test(bare)) return null;
    try { const n = Function(`"use strict"; return (${e});`)(); return Number.isFinite(n) ? [n] : null; } catch { return null; }
  }
  const id = ids[0];
  const all = DEFS.get(id) || [];
  const same = all.filter((d) => d.file === file);
  const cands = same.length ? same : all;
  if (!cands.length) return null;
  const out = [];
  for (const c of cands) {
    const vs = values(c.expr, c.file, depth + 1);
    if (!vs) return null;
    for (const v of vs) {
      const sub = values(e.replace(new RegExp(`(?<![.\\w])${id}\\b`, "g"), `(${v})`), file, depth + 1);
      if (!sub) return null;
      out.push(...sub);
    }
  }
  return out;
}

/** The text of the `expirationTtl:` value starting at `i` (up to the top-level `,` or `}`), or null. */
function exprAt(src, i) {
  let depth = 0, j = i;
  for (; j < src.length; j++) {
    const ch = src[j];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "}") { if (depth === 0) break; depth--; }
    else if (ch === "," && depth === 0) break;
    else if (ch === "\n" && depth === 0) break;
  }
  return src.slice(i, j).trim();
}

const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;

function check(expr, file) {
  if (new RegExp(`^Math\\.max\\(\\s*${KV_MIN_TTL_S}\\s*,`).test(expr)) return null; // clamped at the call site
  const vs = values(expr, file);
  if (!vs) return "cannot be resolved to a number: clamp it with Math.max(60, ...)";
  const low = vs.filter((v) => v < KV_MIN_TTL_S);
  return low.length ? `can be ${Math.min(...low)}s, below KV's ${KV_MIN_TTL_S}s floor` : null;
}

test("every KV put() expirationTtl in the workers is >= 60s (or clamped with Math.max(60, ...))", () => {
  const bad = [];
  let sites = 0;
  for (const { file, src } of FILES) {
    for (const m of src.matchAll(/\bexpirationTtl\b(\s*:\s*|\s*[,}])/g)) {
      sites++;
      const where = `${file.slice(ROOT.length + 1)}:${lineOf(src, m.index)}`;
      if (!m[1].includes(":")) { bad.push(`${where}: shorthand expirationTtl, write it as expirationTtl: Math.max(60, x)`); continue; }
      const expr = exprAt(src, m.index + m[0].length);
      const why = check(expr, file);
      if (why) bad.push(`${where}: expirationTtl ${expr} ${why}`);
    }
  }
  assert.ok(sites >= 50, `scanner found only ${sites} expirationTtl sites; it is probably broken`);
  assert.deepEqual(bad, []);
});

test("no KV put() passes an absolute `expiration` (it must be >= 60s in the future; use a clamped expirationTtl)", () => {
  const bad = [];
  for (const { file, src } of FILES) {
    for (const m of src.matchAll(/\.put\([^\n]*\{[^}\n]*\bexpiration\s*:/g)) bad.push(`${file.slice(ROOT.length + 1)}:${lineOf(src, m.index)}`);
  }
  assert.deepEqual(bad, []);
});

test("the scanner itself flags what it should", () => {
  const f = "x.mjs";
  assert.equal(check("30", f), "can be 30s, below KV's 60s floor");
  assert.equal(check("59 * 1", f), "can be 59s, below KV's 60s floor");
  assert.equal(check("60", f), null);
  assert.equal(check("3 * 86400", f), null);
  assert.equal(check("Math.max(60, ttl)", f), null);
  assert.match(check("someParam", f), /cannot be resolved/);
  assert.match(check("Math.ceil(10 / 1000)", f), /can be 1s/);
});

// Behavioural pins for the helpers that take their TTL from a caller.
test("swrServe never writes an expirationTtl under 60", async () => {
  const { swrServe } = await import("./nexus-lab-api/swrCache.mjs");
  const writes = [];
  const kv = { get: async () => null, put: async (k, v, o) => { writes.push(o.expirationTtl); } };
  await swrServe({ kv, key: "k", compose: async () => ({ builtAt: Date.now() }), ttlS: 5 });
  assert.ok(writes.length >= 1);
  for (const t of writes) assert.ok(t >= KV_MIN_TTL_S, `wrote ${t}`);
});

test("takeCapSlot / releaseCapSlot never write an expirationTtl under 60", async () => {
  const { takeCapSlot, releaseCapSlot } = await import("./nexus-lab-api/payGuards.mjs");
  const writes = [];
  const store = { get: async () => "1", put: async (k, v, o) => { writes.push(o.expirationTtl); } };
  await takeCapSlot(store, "k", 5, 10);
  await releaseCapSlot(store, "k", 10);
  assert.equal(writes.length, 2);
  for (const t of writes) assert.ok(t >= KV_MIN_TTL_S, `wrote ${t}`);
});
