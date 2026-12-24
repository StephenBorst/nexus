import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NEVER_COPY, STORES, backupStore, cloudflare, parseArgs, restoreFile, safeOut, verifyFile } from "./kvBackup.mjs";

// The backup tool end to end against a stand-in for Cloudflare's KV API (no network): back up, lose keys, restore.
const ACCOUNT = "a".repeat(32), PASS = "correct horse battery", NOW = Date.UTC(2026, 11, 24, 4), S = NOW / 1000;
const NS = STORES.LAB_STORE;

function fakeApi(stores, { fail = () => null, page = 3, maxAnswer = Infinity } = {}) {
  const calls = [];
  const reply = (status, body) => new Response(body instanceof Uint8Array ? body : JSON.stringify(body), { status });
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url), [, ns, op, rest] = /namespaces\/([0-9a-f]{32})\/(keys|values|bulk)(?:\/(.*))?$/.exec(u.pathname);
    const method = init.method || "GET", kv = (stores[ns] ||= new Map());
    calls.push({ method, op, ns, auth: init.headers.Authorization });
    const f = fail({ method, op, n: calls.length }); if (f) return reply(f, { success: false });
    if (op === "keys") {
      const names = [...kv.keys()].sort(), at = Number(u.searchParams.get("cursor") || 0), cut = names.slice(at, at + page);
      return reply(200, { success: true, result: cut.map((name) => ({ name, ...(kv.get(name).e ? { expiration: kv.get(name).e } : {}), ...(kv.get(name).m ? { metadata: kv.get(name).m } : {}) })), result_info: { cursor: at + page < names.length ? String(at + page) : "" } });
    }
    if (op === "values") { const r = kv.get(decodeURIComponent(rest)); return r ? reply(200, new Uint8Array(Buffer.from(r.v))) : reply(404, {}); }
    const body = JSON.parse(init.body);
    if (rest === "get") {
      const values = Object.fromEntries(body.keys.map((k) => [k, kv.has(k) ? Buffer.from(kv.get(k).v).toString("utf8") : null]));
      return JSON.stringify(values).length > maxAnswer ? reply(413, { success: false }) : reply(200, { success: true, result: { values } });
    }
    for (const p of body) kv.set(p.key, { v: p.base64 ? Buffer.from(p.value, "base64") : p.value, ...(p.expiration ? { e: p.expiration } : {}), ...(p.metadata ? { m: p.metadata } : {}) });
    return reply(200, { success: true, result: { successful_key_count: body.length, unsuccessful_keys: [] } });
  };
  return { calls, writes: () => calls.filter((c) => c.method === "PUT").length, cf: cloudflare({ account: ACCOUNT, token: "t", fetchImpl, wait: async () => {}, gapMs: 0 }) };
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255, 254, 1]);
const seed = () => new Map(Object.entries({
  "lab:0xa": { v: '{"note":"line one\u2028line two é 🔥"}' }, "callreg:0xa": { v: "{}" }, "pledger:v1:x:0000": { v: "[1,2,3]" },
  "chartimg:abc": { v: PNG, m: { type: "image/png" } }, "profile:0xb": { v: "x", e: S + 40 * 86400 }, "odd key/?&%": { v: "" },
  "cache:soon": { v: "gone tomorrow", e: S + 3600 }, "v2key:0xa": { v: "sealed" }, "v2key:pending:0xa": { v: "sealed" }, "agent:key:0xa": { v: "sealed" }, "agent:directive:0xa": { v: "buy" },
}));
const KEPT = ["callreg:0xa", "chartimg:abc", "lab:0xa", "odd key/?&%", "pledger:v1:x:0000", "profile:0xb"];
const plain = (m, keys = [...m.keys()]) => Object.fromEntries(keys.sort().map((k) => [k, m.get(k) && { ...m.get(k), v: Buffer.from(m.get(k).v).toString("hex") }]));
function dir(t) { const d = mkdtempSync(join(tmpdir(), "nxbk-")); t.after(() => rmSync(d, { recursive: true, force: true })); return d; }
const save = (cf, d, extra = {}) => backupStore({ cf, store: "LAB_STORE", ns: NS, dir: d, pass: PASS, now: NOW, ...extra });

test("lose the whole store, restore it: every value, expiry and metadata comes back byte for byte", async (t) => {
  const stores = { [NS]: seed() }, before = plain(stores[NS], [...KEPT]), api = fakeApi(stores);
  const { file, keys } = await save(api.cf, dir(t));
  assert.equal(keys, KEPT.length);
  const v = await verifyFile({ file, pass: PASS });
  assert.deepEqual([v.store, v.keys, v.families["lab:"]], ["LAB_STORE", KEPT.length, 1]);
  stores[NS].clear();
  const r = await restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", now: NOW });
  assert.deepEqual([r.missing, r.written, r.present], [KEPT.length, KEPT.length, 0]);
  assert.deepEqual(plain(stores[NS]), before);
});

test("trading keys, one-time codes, in-flight orders and day-old caches are never copied", async (t) => {
  const api = fakeApi({ [NS]: seed() }), { file } = await save(api.cf, dir(t));
  const { families } = await verifyFile({ file, pass: PASS });
  for (const f of ["v2key:", "agent:", "cache:"]) assert.equal(families[f], undefined, f);
  for (const p of ["agent:key:", "twap:key:", "v2key:", "agent:kill:", "agent:directive:"]) assert.ok(NEVER_COPY.includes(p), p);
});

test("a restore is a dry run by default, and a live key is never replaced unless asked for, by prefix", async (t) => {
  const stores = { [NS]: seed() }, api = fakeApi(stores), { file } = await save(api.cf, dir(t));
  stores[NS].set("lab:0xa", { v: "NEWER" }); stores[NS].delete("callreg:0xa");
  const dry = await restoreFile({ cf: api.cf, file, pass: PASS, now: NOW });
  assert.deepEqual([dry.missing, dry.present, dry.written, api.writes()], [1, KEPT.length - 1, 0, 0]);
  await assert.rejects(restoreFile({ cf: api.cf, file, pass: PASS, apply: "NEXUS_AGENT", now: NOW }), /--apply LAB_STORE/);
  await assert.rejects(restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", overwrite: true, now: NOW }), /needs --prefix/);
  assert.equal(api.writes(), 0);
  await restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", now: NOW });
  assert.equal(stores[NS].get("lab:0xa").v, "NEWER"); assert.ok(stores[NS].has("callreg:0xa"));
  await restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", overwrite: true, prefix: "lab:", now: NOW });
  assert.match(String(stores[NS].get("lab:0xa").v), /line one/);
});

test("an older copy never brings back an ended session or an old signature, even with --overwrite", async (t) => {
  const stores = { [NS]: new Map([["auth:sessions-after:0xa", { v: "1" }], ["v1off:0xa", { v: "1" }]]) }, api = fakeApi(stores), { file } = await save(api.cf, dir(t));
  for (const k of stores[NS].keys()) stores[NS].set(k, { v: "2" });
  for (const prefix of ["auth:", "v1off:"]) await restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", overwrite: true, prefix, now: NOW });
  assert.deepEqual([...stores[NS].values()].map((x) => x.v), ["2", "2"]);
});

test("a practice restore goes to another namespace and leaves the live one alone; expired keys stay gone", async (t) => {
  const drill = "d".repeat(32), stores = { [NS]: seed() }, api = fakeApi(stores), { file } = await save(api.cf, dir(t));
  const live = plain(stores[NS]);
  const r = await restoreFile({ cf: api.cf, file, pass: PASS, apply: "LAB_STORE", to: drill, now: NOW + 60 * 86400_000 });
  assert.deepEqual([r.written, r.expired], [KEPT.length - 1, 1]);
  assert.deepEqual(plain(stores[NS]), live);
});

test("a read that keeps failing fails the backup and leaves no file; a passing hiccup and an oversized answer don't", async (t) => {
  const d = dir(t);
  await assert.rejects(save(fakeApi({ [NS]: seed() }, { fail: ({ op }) => (op === "bulk" ? 500 : null) }).cf, d), /kept failing \(HTTP 500\)/);
  await assert.rejects(save(fakeApi({ [NS]: seed() }, { fail: () => 403 }).cf, d), /CF_KV_TOKEN/);
  assert.deepEqual(readdirSync(d), []);
  const { keys } = await save(fakeApi({ [NS]: seed() }, { fail: ({ n }) => (n === 2 ? 429 : null), maxAnswer: 60 }).cf, d);
  assert.equal(keys, KEPT.length);
});

test("a damaged, cut or wrongly unlocked file is refused, and nothing in it is readable without the passphrase", async (t) => {
  const d = dir(t), api = fakeApi({ [NS]: seed() }), { file } = await save(api.cf, d), bytes = readFileSync(file);
  assert.ok(!bytes.includes("lab:0xa"));
  await assert.rejects(verifyFile({ file, pass: "another passphrase" }), /damaged, or the passphrase is wrong/);
  for (const [name, b] of [["flip", Buffer.from(bytes.map((x, i) => (i === bytes.length - 20 ? x ^ 1 : x)))], ["cut", bytes.subarray(0, bytes.length - 40)]]) {
    const f = join(d, name); writeFileSync(f, b);
    await assert.rejects(verifyFile({ file: f, pass: PASS }), /damaged/, name);
    await assert.rejects(restoreFile({ cf: api.cf, file: f, pass: PASS, apply: "LAB_STORE" }), /damaged/, name);
  }
  assert.equal(api.writes(), 0);
  await assert.rejects(save(api.cf, dir(t), { pass: "short" }), /BACKUP_PASSPHRASE/);
});

test("it can't write inside this public repository, and unknown words are refused", () => {
  assert.throws(() => safeOut("."), /public/); assert.throws(() => safeOut("tools/backup"), /public/);
  assert.equal(safeOut(tmpdir()), tmpdir());
  for (const a of [[], ["delete"], ["restore"], ["restore", "f", "--force"], ["restore", "f", "--apply"], ["backup", "--store", "X"]]) assert.throws(() => parseArgs(a), a.join(" "));
  assert.deepEqual({ ...parseArgs(["restore", "f", "--apply", "CARRY"]) }, { cmd: "restore", arg: "f", apply: "CARRY" });
});

test("every KV store the workers bind is backed up", () => {
  const bound = new Set();
  for (const w of ["nexus-lab-api", "nexus-agent-exec", "nexus-agent-brain", "nexus-carry-engine", "nexus-ledger-anchor"]) {
    const toml = readFileSync(new URL(`../../workers/${w}/wrangler.toml`, import.meta.url), "utf8");
    for (const m of toml.matchAll(/^\[\[kv_namespaces\]\]\s+binding = "(\w+)"\s+id = "([0-9a-f]{32})"/gm)) bound.add(`${m[1]}=${m[2]}`);
  }
  assert.deepEqual([...bound].sort(), Object.entries(STORES).map(([k, v]) => `${k}=${v}`).sort());
});
