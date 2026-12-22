#!/usr/bin/env node
// CI gate: /perp, /proof and /lab must not jump while they load (.github/workflows/viewport-360.yml). Each target in
// clsRules.mjs is loaded up to 3 times on Slow 4G + 4× CPU; the median CLS must stay under CLS_BUDGET.
//
//   yarn build && NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/clsGate.mjs [--dir build/client] [--shots <dir>]
//
// OFFLINE: board data is replayed from clsFixtures.json.gz with the page's clock set to when it was read, so every run
// sees the same bytes at the same age. A page that asks for something not in the file fails, by name: re-record.
//
//   NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/clsGate.mjs --record
//
// --record reads every request the targets make once from the live public API (no wallet, no key) and rewrites the file.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { CLS_BUDGET, RUNS, TARGETS, decided, keyOf, verdict } from "./clsRules.mjs";
import { measure, shiftLines } from "./clsLoad.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), FILE = path.join(here, "clsFixtures.json.gz");
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const dir = path.resolve(opt("--dir") || "build/client"), shots = opt("--shots"), record = argv.includes("--record");
if (!fs.existsSync(path.join(dir, "index.html"))) { console.error(`No build at ${dir}. Run \`yarn build\` first.`); process.exit(2); }

const port = await new Promise((ok) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const server = spawn(process.execPath, [path.join(here, "serve.mjs"), dir, String(port)], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ok, no) => { server.stdout.once("data", ok); server.once("exit", () => no(new Error("the static server stopped"))); });
const base = `http://localhost:${port}`;
const shotOf = (t, i) => shots && path.join(shots, `cls-${t.name.replace(/\W+/g, "-").replace(/^-/, "")}-${i}.png`);

try {
  if (record) await recordAll(); else await gate();
} finally { server.kill(); }

async function recordAll() {
  const recordedAt = Date.now(), seen = new Map(), refused = new Set();
  const answer = (url) => {
    const k = keyOf(url);
    if (!seen.has(k)) seen.set(k, (async () => {
      for (let i = 0; ; i++) {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch((e) => ({ ok: false, status: String(e.cause?.code || e.name), text: async () => "" }));
        if (r.ok) return { url, status: r.status, type: r.headers.get("content-type") || "application/json", body: await r.text() };
        if (i === 2) { refused.add(`${r.status} ${url}`); throw new Error("unread"); }
        await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
      }
    })());
    return seen.get(k);
  };
  // Stays on each page 25 s longer than the gate does, so a slow runner never asks for something that isn't here.
  await Promise.all(TARGETS.map(async (t) => console.log(`${t.name}  CLS ${(await measure({ base, ...t, answer, linger: 25000, shot: shotOf(t, 0) })).cls.toFixed(3)}`)));
  if (refused.size) { console.error(`Nothing written: ${refused.size} read(s) failed.\n  ${[...refused].join("\n  ")}`); process.exitCode = 1; return; }
  const requests = Object.fromEntries(await Promise.all([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(async ([k, v]) => [k, await v])));
  fs.writeFileSync(FILE, zlib.gzipSync(JSON.stringify({ recordedAt, requests }), { level: 9 }));
  console.log(`Wrote ${Object.keys(requests).length} replies, ${(fs.statSync(FILE).size / 1024).toFixed(0)} KB, read ${new Date(recordedAt).toISOString()}. Now run the gate.`);
}

async function gate() {
  const { recordedAt, requests } = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)));
  const missing = new Set();
  const answer = async (url) => { const rec = requests[keyOf(url)]; if (!rec) { missing.add(url); throw new Error("not recorded"); } return rec; };
  const results = new Map(TARGETS.map((t) => [t, []]));
  const settled = (t) => decided(verdict(results.get(t)).scores);
  // One load of each page at a time, side by side; a third round only where the first two disagree.
  for (let run = 0; run < RUNS; run++) {
    await Promise.all(TARGETS.filter((t) => !settled(t)).map(async (t) => {
      results.get(t).push(await measure({ base, ...t, answer, now: recordedAt, shot: shotOf(t, run) }).catch((e) => ({ error: e.message.split("\n")[0] })));
    }));
  }
  for (const [t, rs] of results) {
    const v = verdict(rs);
    console.log(`${v.pass ? "PASS" : "FAIL"} ${t.name}  CLS ${v.scores.map((s) => (s === Infinity ? "error" : s.toFixed(3))).join(" / ")}  (budget < ${CLS_BUDGET})`);
    for (const e of new Set(v.errors)) console.log(`  error: ${e}`);
    if (v.pass) continue;
    process.exitCode = 1;
    const worst = rs.filter((r) => !r.error).sort((a, b) => b.cls - a.cls)[0];
    if (!worst) continue;
    for (const l of shiftLines(worst.shifts)) console.log(l);
    console.log("  [x,y,width,height] before -> after. Hold the space while it loads (app/lib/labReserve.mjs).");
  }
  if (missing.size) {
    process.exitCode = 1;
    console.log(`FAIL ${missing.size} request(s) not in clsFixtures.json.gz, so part of a page was measured unread:\n  ${[...missing].join("\n  ")}\n  Re-record: clsGate.mjs --record (tools/perf/phoneLoad/README.md)`);
  }
}
