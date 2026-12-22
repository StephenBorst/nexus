#!/usr/bin/env node
// Layout shift (CLS) on a cold load of the BUILT app, any route, with real board data. The probe for working on a page;
// CI runs clsGate.mjs. Read-only; no wallet, no key.
//
//   node tools/perf/phoneLoad/serve.mjs build/client 4173 &
//   NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/cls.mjs http://localhost:4173 \
//     /perp/PERP_ETH_USDC,/proof --fixtures <dir> [--runs 3] [--jobs 2] [--viewport 360x800] [--fresh] [--down] [--shots <dir>]
//
// Public GETs are read once, kept in --fixtures, and replayed after that, so before and after see the same bytes at the
// same time. --fresh = a first visit (onboarding + disclaimer up); --down = every board unread; --min-wait <ms> = slower boards.
import fs from "node:fs";
import path from "node:path";
import { keyOf, median } from "./clsRules.mjs";
import { measure, shiftLines } from "./clsLoad.mjs";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const has = (n) => { const i = argv.indexOf(n); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const fixtures = opt("--fixtures"), runs = +(opt("--runs") || 3), jobs = +(opt("--jobs") || 2), shots = opt("--shots"), size = opt("--viewport"), minWait = +(opt("--min-wait") || 0);
const fresh = has("--fresh"), down = has("--down");
const [base, list = "/perp/PERP_ETH_USDC,/proof"] = argv;
if (!base || !fixtures) { console.error("usage: cls.mjs <base> <routes> --fixtures <dir>"); process.exit(2); }
fs.mkdirSync(fixtures, { recursive: true });

const reading = new Map();
async function answer(url) {
  const f = path.join(fixtures, keyOf(url) + ".json");
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  if (!reading.has(f)) reading.set(f, (async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const rec = { url, status: r.status, type: r.headers.get("content-type") || "application/json", body: await r.text() };
    if (r.ok) fs.writeFileSync(f, JSON.stringify(rec));
    return rec;
  })());
  return reading.get(f);
}

const work = list.split(",").flatMap((route) => Array.from({ length: runs }, (_, run) => ({ route, run }))), out = [];
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let w; (w = work.shift());) {
    const shot = shots && path.join(shots, `${w.route.replace(/\W+/g, "_")}-${w.run}.png`);
    try { out.push({ ...w, ...(await measure({ base, route: w.route, size, answer, fresh, down, minWait, shot })) }); }
    catch (e) { console.log(`ERROR ${w.route} run ${w.run}: ${e.message.split("\n")[0]}`); process.exitCode = 1; }
  }
}));
for (const route of list.split(",")) {
  const rs = out.filter((o) => o.route === route).sort((a, b) => a.cls - b.cls);
  if (!rs.length) continue;
  const mid = rs.find((r) => r.cls === median(rs.map((x) => x.cls)));
  console.log(`\n${route}  CLS median ${mid.cls.toFixed(3)}  (runs ${rs.map((r) => r.cls.toFixed(3)).join(" / ")})`);
  for (const l of shiftLines(mid.shifts)) console.log(l);
}
