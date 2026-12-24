import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CRASH_KINDS_MAX, crashDigestLine, handleCrash, recordCrash } from "./routes-crash.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { codeSpot, crashOf, validateCrash } from "../../app/lib/crashReport.mjs";
import { CRASH_URL, reportCrash } from "../../app/lib/crashBeacon.mjs";

const T = Date.UTC(2026, 11, 24, 12), DAY = 86400_000, W = "0x34dfc08eb3b7ed60d00e5b2cb611ac27c152b45c";
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const STACK = `TypeError: x\n    at Q (https://trade.nexustradinglabs.com/assets/vendor-a1b2.js:12:3456)\n    at R (https://trade.nexustradinglabs.com/assets/index-zz.js:1:2)`;
const post = (env, body, { origin = "https://trade.nexustradinglabs.com", ua = "Mozilla/5.0 Safari", limit = () => false, raw } = {}) =>
  handleCrash(["crash"], new Request(CRASH_URL, { method: "POST", body: raw ?? JSON.stringify(body), headers: { Origin: origin, "User-Agent": ua } }), env, { now: () => T, rand: () => 0, limit });
const win = (over = {}) => {
  const sent = [], ss = new Map();
  return { sent, __RUNTIME_CONFIG__: { VITE_CRASH_COUNTS: "true" }, navigator: { sendBeacon: (u, b) => { sent.push([u, b.text]); return true; } }, location: { hostname: "trade.nexustradinglabs.com", pathname: `/feed/trader/${W}` }, sessionStorage: { getItem: (k) => ss.get(k) ?? null, setItem: (k, v) => ss.set(k, v) }, Blob: class { constructor(p) { this.text = p.join(""); } }, ...over };
};

test("what leaves the browser: the page, the kind, the type and our own file and line; never a wallet, message or URL", () => {
  const w = win();
  assert.equal(reportCrash({ chunk: false, name: "TypeError", stack: `${STACK}\n${W}` }, w), true);
  assert.deepEqual([w.sent[0][0], JSON.parse(w.sent[0][1])], [CRASH_URL, { page: "feed", kind: "render", type: "TypeError", at: "vendor-a1b2.js:12:3456" }]);
  assert.deepEqual(crashOf({ pathname: `/${W}`, chunk: true, name: W, stack: "" }), { page: "other", kind: "chunk", type: "other" });
  assert.equal(codeSpot("at chrome-extension://abc/inject.js:1:2"), null);
});

test("once a tab; off with Do Not Track or Global Privacy Control, off our own site, and it never throws", () => {
  const w = win(), go = (x) => reportCrash({ chunk: false, name: "Error", stack: STACK }, x);
  assert.deepEqual([go(w), go(w), w.sent.length], [true, false, 1]);
  for (const nav of [{ doNotTrack: "1" }, { globalPrivacyControl: true }]) { const x = win(); Object.assign(x.navigator, nav); assert.equal(go(x), false); assert.equal(x.sent.length, 0); }
  for (const hostname of ["localhost", "127.0.0.1", "nexustradinglabs.com.evil.example"]) assert.equal(go(win({ location: { hostname, pathname: "/lab" } })), false, hostname);
  assert.equal(go(undefined), false); assert.equal(go({}), false);
});

test("switched off in public/config.js until the privacy page names it; off or missing = nothing sent", () => {
  assert.match(readFileSync(new URL("../../public/config.js", import.meta.url), "utf8"), /"VITE_CRASH_COUNTS": "false"/);
  for (const cfg of [{ VITE_CRASH_COUNTS: "false" }, {}, undefined]) { const w = win({ __RUNTIME_CONFIG__: cfg }); assert.equal(reportCrash({ chunk: false, name: "Error", stack: STACK }, w), false); assert.equal(w.sent.length, 0); }
});

test("the route: our origins, people only, known values only", async () => {
  const env = { NEXUS_AGENT: kv() }, good = { page: "lab", kind: "render", type: "TypeError", at: "vendor-a.js:1:2" };
  assert.equal((await post(env, good)).status, 204);
  assert.equal(env.NEXUS_AGENT.m.size, 1);
  assert.equal((await post(env, good, { origin: "https://evil.example" })).status, 403);
  assert.equal((await post(env, good, { ua: "Googlebot" })).status, 204);
  assert.equal((await post(env, good, { limit: () => true })).status, 429);
  assert.equal((await post(env, null, { raw: `{"page":"lab","pad":"${"x".repeat(600)}"}` })).status, 413);
  for (const bad of [{ ...good, page: W }, { ...good, type: "<b>" }, { ...good, at: "https://x/y.js:1:2" }, { ...good, kind: "spam" }, [], null]) assert.equal((await post(env, bad)).status, 400, JSON.stringify(bad));
  assert.equal(JSON.parse([...env.NEXUS_AGENT.m.values()][0]).n, 1, "only the good one counted");
  assert.deepEqual(validateCrash({ ...good, extra: W }), good);
  const lim = makeRateLimiter({ limit: 2, windowMs: 1000 }); assert.deepEqual([lim("a", 0), lim("a", 0), lim("a", 0)], [false, false, true]);
});

test("the digest: yesterday's total and the top three; none = no line; unread is said, never zero", async () => {
  const env = { NEXUS_AGENT: kv() };
  assert.equal(await crashDigestLine(env, T + DAY), null);
  for (const [type, n] of [["TypeError", 3], ["RangeError", 1]]) for (let i = 0; i < n; i++) await recordCrash(env.NEXUS_AGENT, { page: "lab", kind: "render", type }, { now: () => T, rand: () => i / 4 });
  await recordCrash(env.NEXUS_AGENT, { page: "index", kind: "chunk", type: "TypeError" }, { now: () => T });
  assert.equal(await crashDigestLine(env, T + DAY), "5: 3× /lab · TypeError | 1× /lab · RangeError | 1× / · page file didn’t load");
  assert.equal(await crashDigestLine({ NEXUS_AGENT: { get: async () => { throw new Error("x"); } } }, T), "unread right now");
});

test("one counter keeps a bounded list, whatever is posted", async () => {
  const s = kv();
  for (let i = 0; i < CRASH_KINDS_MAX + 20; i++) await recordCrash(s, { page: "lab", kind: "render", type: "Error", at: `a.js:1:${i}` }, { now: () => T, rand: () => 0 });
  const rec = JSON.parse([...s.m.values()][0]);
  assert.deepEqual([rec.n, Object.keys(rec.by).length], [CRASH_KINDS_MAX + 20, CRASH_KINDS_MAX]);
});
