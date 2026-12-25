// ── Back up and restore our Cloudflare KV stores (runbook for a person: docs/runbooks/backup-restore.md) ─────────
//   node tools/backup/kvBackup.mjs backup                       every store → ~/nexus-backups/<store>-<time>.nxbk
//   node tools/backup/kvBackup.mjs verify  <file>               is the file whole? (reads the file only)
//   node tools/backup/kvBackup.mjs restore <file>               DRY RUN: what is missing live (writes nothing)
//   node tools/backup/kvBackup.mjs restore <file> --apply LAB_STORE     puts back only the MISSING keys
//   node tools/backup/kvBackup.mjs find <text>                  live key names holding <text> (a deletion request)
// Env: CF_ACCOUNT_ID, CF_KV_TOKEN (Workers KV Storage: Read; Edit only on the day of a restore), BACKUP_PASSPHRASE.
//
// KV keeps no history: a key deleted or overwritten by mistake is gone unless a file like this has it. The rules:
//   * A failed read fails the backup. A file is only ever a whole store: it ends with a count and a hash, and is
//     renamed into place last. It is not one instant: KV moves while it is read, so keys may be minutes apart.
//   * Trading keys, one-time codes and in-flight orders are never copied (NEVER_COPY): putting an old one back could
//     revive a key someone removed or repeat an order.
//   * The file is encrypted (AES-256-GCM, scrypt): it holds private notes, push links and Telegram ids. It can't be
//     written inside this repository, which is public.
//   * A restore never replaces a live key unless --overwrite is given, and that needs --prefix.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, isAbsolute } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createGunzip, createGzip } from "node:zlib";
import { once } from "node:events";
import { finished } from "node:stream/promises";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The stores, by the ids in the workers' wrangler.toml (test-pinned). */
export const STORES = Object.freeze({
  LAB_STORE: "12c4fcbc04cc4211902d49b8abc2a751",
  NEXUS_AGENT: "c3c0582ec71c4d049d0795872f39f033",
  CARRY: "b34f3af62cfe4bc2b5d03ce9c7b55868",
});
export const NEVER_COPY = Object.freeze([
  "agent:key:", "twap:key:", "v2key:",                                              // trading keys
  "auth:nonce:", "tg:linkcode:",                                                     // one-time codes
  "agent:kill:", "agent:directive:", "agent:pending:", "agent:entry:", "agent:signal:", "agent:webhook_signal:", "twap:cancel:", // in-flight orders
  "pbook:snap:",                                                                      // 9 days of order books, one a minute: what was worked out from them (pbook:fills:) is copied
]);
export const MIN_LIFE_S = 86400; // a key that expires within a day is a cache: it rebuilds itself
const MAGIC = Buffer.from("NXBK1\n");
const API = "https://api.cloudflare.com/client/v4";
const BATCH = 100;               // Cloudflare's own maximum per bulk read
const WRITE_BYTES = 20_000_000;  // well under the 100 MB a bulk write may carry

/** One record = one line. Node's line reader also splits on U+2028 / U+2029, which JSON leaves bare and a note can hold. */
export const jsonLine = (o) => JSON.stringify(o).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
/** Never replaced by an older copy, even with --overwrite: these end sessions and switch old signatures off. */
export const NEVER_OVERWRITE = Object.freeze(["auth:", "v1off:"]);
export const neverCopy = (name) => NEVER_COPY.some((p) => name.startsWith(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The Cloudflare API: one request at a time, spaced under its limit (1,200 per 5 min), 429 and 5xx retried. */
export function cloudflare({ account, token, fetchImpl = globalThis.fetch, wait = sleep, gapMs = 260 }) {
  if (!/^[0-9a-f]{32}$/i.test(account || "")) throw new Error("CF_ACCOUNT_ID is missing or isn't a 32-character id.");
  if (!token) throw new Error("CF_KV_TOKEN is missing.");
  let last = 0;
  async function call(path, init = {}) {
    for (let i = 0; ; i++) {
      const pause = last + gapMs - Date.now();
      if (pause > 0) await wait(pause);
      last = Date.now();
      let r = null, why = "no answer";
      try { r = await fetchImpl(`${API}/accounts/${account}/storage/kv/namespaces/${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } }); } catch { /* retried */ }
      if (r?.ok) return r;
      if (r) why = `HTTP ${r.status}`;
      if (r && r.status !== 429 && r.status < 500) throw Object.assign(new Error(`Cloudflare refused (${why}).${r.status === 401 || r.status === 403 ? " Check CF_KV_TOKEN and its permissions." : ""}`), { status: r.status });
      if (i >= 4) throw new Error(`Cloudflare kept failing (${why}).`);
      await wait(1000 * 2 ** i);
    }
  }
  const post = (path, method, body) => call(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const ok = async (r) => { const j = await r.json(); if (j?.success !== true) throw new Error("Cloudflare's answer wasn't a success."); return j; };

  /** Every live key: [{ name, expiration?, metadata? }] */
  async function list(ns) {
    const out = [];
    for (let cursor = ""; ;) {
      const j = await ok(await call(`${ns}/keys?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`));
      if (!Array.isArray(j.result)) throw new Error("Cloudflare's key list was unreadable.");
      out.push(...j.result);
      cursor = j.result_info?.cursor || "";
      if (!cursor) return out;
    }
  }
  /** One value as bytes, or null when the key is gone. */
  async function raw(ns, name) {
    try { return Buffer.from(await (await call(`${ns}/values/${encodeURIComponent(name)}`)).arrayBuffer()); } catch (e) { if (e.status === 404) return null; throw e; }
  }
  /** { name: string | Buffer | null }. A batch too big for one answer is halved; a value that isn't text comes back as bytes. */
  async function read(ns, names) {
    let values;
    try {
      const j = await ok(await post(`${ns}/bulk/get`, "POST", { keys: names, type: "text" }));
      values = j.result?.values;
      if (!values || typeof values !== "object") throw new Error("Cloudflare's values were unreadable.");
    } catch (e) {
      if (!e.status || e.status === 401 || e.status === 403) throw e;
      if (names.length === 1) return new Map([[names[0], await raw(ns, names[0])]]);
      const half = names.length >> 1;
      return new Map([...await read(ns, names.slice(0, half)), ...await read(ns, names.slice(half))]);
    }
    const out = new Map();
    for (const n of names) {
      if (!Object.hasOwn(values, n) || values[n] === null) { out.set(n, null); continue; }
      const v = values[n];
      out.set(n, typeof v !== "string" || v.includes("\uFFFD") ? await raw(ns, n) : v);
    }
    return out;
  }
  async function write(ns, pairs) {
    const j = await ok(await post(`${ns}/bulk`, "PUT", pairs));
    const failed = j.result?.unsuccessful_keys || [];
    if (failed.length) throw new Error(`${failed.length} keys weren't written. Run the same command again: it only writes what is missing.`);
  }
  return { list, read, write };
}

const keyFrom = (pass, salt) => scryptSync(pass, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 << 20 });
export function checkPassphrase(pass) {
  if (typeof pass !== "string" || pass.length < 12) throw new Error("Set BACKUP_PASSPHRASE (12 characters or more). Without it the file can never be opened again, so keep it in your password manager.");
  return pass;
}

/** Where a file may go: never inside the repository. */
export function safeOut(dir) {
  const out = resolve(dir), rel = relative(REPO, out);
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) throw new Error("Backups can't go inside this repository: it is public. Pick another folder with --out.");
  return out;
}

/** One store → one encrypted file. */
export async function backupStore({ cf, store, ns, dir, pass, now = Date.now(), log = () => {} }) {
  const file = join(dir, `${store}-${new Date(now).toISOString().slice(0, 16).replace(/:/g, "")}Z.nxbk`);
  if (existsSync(file)) throw new Error(`${file} already exists.`);
  const part = `${file}.part`;
  const salt = randomBytes(16), iv = randomBytes(12);
  const gzip = createGzip(), cipher = createCipheriv("aes-256-gcm", keyFrom(checkPassphrase(pass), salt), iv);
  const live = await cf.list(ns);
  const keep = live.filter((k) => !neverCopy(k.name) && !(k.expiration && k.expiration * 1000 - now < MIN_LIFE_S * 1000));
  log(`${store}: ${live.length} keys, copying ${keep.length} (the rest are trading keys, one-time codes and short-lived caches)`);
  const out = createWriteStream(part, { mode: 0o600 });
  try {
    out.write(Buffer.concat([MAGIC, salt, iv]));
    gzip.on("error", (e) => out.destroy(e)); cipher.on("error", (e) => out.destroy(e));
    gzip.pipe(cipher).pipe(out);
    const done = finished(out);
    done.catch(() => {});
    const hash = createHash("sha256");
    const put = async (o) => { const line = `${jsonLine(o)}\n`; hash.update(line); if (!gzip.write(line)) await Promise.race([once(gzip, "drain"), done]); };
    await put({ nexusBackup: 1, store, ns, at: new Date(now).toISOString() });
    let keys = 0, gone = 0;
    for (let i = 0; i < keep.length; i += BATCH) {
      const chunk = keep.slice(i, i + BATCH);
      const values = await cf.read(ns, chunk.map((k) => k.name));
      for (const k of chunk) {
        const v = values.get(k.name);
        if (v === null) { gone++; continue; } // deleted since the list was read
        await put({ k: k.name, ...(Buffer.isBuffer(v) ? { b: v.toString("base64") } : { v }), ...(k.expiration ? { e: k.expiration } : {}), ...(k.metadata != null ? { m: k.metadata } : {}) });
        keys++;
      }
      if (i && i % 5000 === 0) log(`${store}: ${i} of ${keep.length}`);
    }
    gzip.end(`${JSON.stringify({ end: true, keys, sha256: hash.digest("hex") })}\n`);
    await done;
    appendFileSync(part, cipher.getAuthTag());
    renameSync(part, file);
    return { file, keys, gone };
  } catch (e) {
    out.destroy();
    rmSync(part, { force: true });
    throw e;
  }
}

/** Every record of a file, in order. Nothing is trusted until the end line and the seal check out, so callers read it twice. */
async function* lines(file, pass) {
  const size = statSync(file).size, head = Buffer.alloc(MAGIC.length + 28), tag = Buffer.alloc(16);
  if (size < head.length + 16) throw new Error("This isn't a whole backup file.");
  const fd = openSync(file, "r");
  try { readSync(fd, head, 0, head.length, 0); readSync(fd, tag, 0, 16, size - 16); } finally { closeSync(fd); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This isn't a Nexus backup file.");
  const d = createDecipheriv("aes-256-gcm", keyFrom(checkPassphrase(pass), head.subarray(MAGIC.length, MAGIC.length + 16)), head.subarray(MAGIC.length + 16));
  d.setAuthTag(tag);
  const gunzip = createGunzip();
  const bad = () => gunzip.destroy(new Error("The file is damaged, or the passphrase is wrong."));
  createReadStream(file, { start: head.length, end: size - 17 }).on("error", bad).pipe(d).on("error", bad).pipe(gunzip);
  let failed = null;
  gunzip.on("error", (e) => { failed = e; });
  try { for await (const line of createInterface({ input: gunzip, crlfDelay: Infinity })) yield line; } catch { failed ||= new Error(); }
  if (failed) throw new Error("The file is damaged, or the passphrase is wrong.");
}

/** Is the file whole? → { store, ns, at, keys, families } or it throws. */
export async function verifyFile({ file, pass }) {
  const hash = createHash("sha256"), families = {};
  let head = null, end = null, keys = 0;
  for await (const line of lines(file, pass)) {
    const o = JSON.parse(line);
    if (!head) { if (o.nexusBackup !== 1) throw new Error("This isn't a Nexus backup file."); head = o; }
    else if (end) throw new Error("The file carries on past its end line.");
    else if (o.end) { end = o; continue; }
    else { keys++; const f = o.k.includes(":") ? `${o.k.split(":")[0]}:` : o.k; families[f] = (families[f] || 0) + 1; }
    hash.update(`${line}\n`);
  }
  if (!end || end.keys !== keys || end.sha256 !== hash.digest("hex")) throw new Error("The file is not whole. Don't use it.");
  return { store: head.store, ns: head.ns, at: head.at, keys, families };
}

/**
 * Compare a file with a live store, and (only with apply = the store's name) put back what is missing.
 * `to` = another namespace id, for a practice restore. `overwrite` also replaces keys that are there, and needs a prefix.
 */
export async function restoreFile({ cf, file, pass, prefix = "", apply = null, overwrite = false, to = null, now = Date.now() }) {
  const info = await verifyFile({ file, pass });
  if (overwrite && !prefix) throw new Error("--overwrite needs --prefix: replacing a whole live store would undo everything since the backup.");
  if (apply !== null && apply !== info.store) throw new Error(`This file is ${info.store}. To write, repeat that name: --apply ${info.store}`);
  if (to !== null && !/^[0-9a-f]{32}$/i.test(to)) throw new Error("--to takes a 32-character namespace id.");
  const ns = to || info.ns;
  const live = new Set((await cf.list(ns)).map((k) => k.name));
  const out = { ...info, target: ns, missing: 0, present: 0, expired: 0, written: 0, sample: [] };
  let batch = [], bytes = 0;
  const flush = async () => { if (batch.length) await cf.write(ns, batch); out.written += batch.length; batch = []; bytes = 0; };
  for await (const line of lines(file, pass)) {
    const o = JSON.parse(line);
    if (typeof o.k !== "string" || !o.k.startsWith(prefix) || neverCopy(o.k)) continue;
    if (o.e && o.e * 1000 < now + 120_000) { out.expired++; continue; }
    if (live.has(o.k)) { out.present++; if (!overwrite || NEVER_OVERWRITE.some((p) => o.k.startsWith(p))) continue; } else out.missing++;
    if (out.sample.length < 10) out.sample.push(o.k);
    if (apply === null) continue;
    const pair = { key: o.k, value: o.b ?? o.v, ...(o.b !== undefined ? { base64: true } : {}), ...(o.e ? { expiration: o.e } : {}), ...(o.m !== undefined ? { metadata: o.m } : {}) };
    if (batch.length >= 1000 || (bytes && bytes + pair.value.length > WRITE_BYTES)) await flush();
    batch.push(pair); bytes += pair.value.length;
  }
  await flush();
  return out;
}

const USAGE = "backup [--out folder] [--store NAME] | verify <file> | restore <file> [--prefix text] [--to id] [--apply STORE] [--overwrite] | find <text>";
export function parseArgs(argv) {
  const [cmd, ...rest] = argv, o = { cmd, arg: null };
  const takes = { "--out": "out", "--store": "store", "--prefix": "prefix", "--to": "to", "--apply": "apply" };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--overwrite") o.overwrite = true;
    else if (takes[a]) { if (!rest[i + 1] || rest[i + 1].startsWith("--")) throw new Error(`${a} needs a value.`); o[takes[a]] = rest[++i]; }
    else if (a.startsWith("--") || o.arg !== null) throw new Error(`I don't know "${a}". Use: ${USAGE}`);
    else o.arg = a;
  }
  if (!["backup", "verify", "restore", "find"].includes(cmd) || (cmd !== "backup" && !o.arg)) throw new Error(`Use: ${USAGE}`);
  if (o.store && !Object.hasOwn(STORES, o.store)) throw new Error(`--store is one of ${Object.keys(STORES).join(", ")}.`);
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2)), env = process.env, log = (s) => console.log(s);
  if (o.cmd === "verify") {
    const v = await verifyFile({ file: o.arg, pass: env.BACKUP_PASSPHRASE });
    log(`WHOLE · ${v.store} as of ${v.at} · ${v.keys} keys`);
    for (const [f, n] of Object.entries(v.families).sort((a, b) => b[1] - a[1])) log(`  ${String(n).padStart(7)}  ${f}`);
    return;
  }
  const cf = cloudflare({ account: env.CF_ACCOUNT_ID, token: env.CF_KV_TOKEN });
  if (o.cmd === "backup") {
    checkPassphrase(env.BACKUP_PASSPHRASE);
    const dir = safeOut(o.out || join(homedir(), "nexus-backups"));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const [store, ns] of Object.entries(STORES)) {
      if (o.store && o.store !== store) continue;
      const r = await backupStore({ cf, store, ns, dir, pass: env.BACKUP_PASSPHRASE, log });
      const v = await verifyFile({ file: r.file, pass: env.BACKUP_PASSPHRASE });
      log(`SAVED · ${store} · ${v.keys} keys · ${(statSync(r.file).size / 1e6).toFixed(1)} MB · checked · ${r.file}`);
    }
    return;
  }
  if (o.cmd === "find") {
    for (const [store, ns] of Object.entries(STORES)) for (const k of await cf.list(ns)) if (k.name.toLowerCase().includes(o.arg.toLowerCase())) log(`${store}  ${k.name}`);
    log("Key names only. Comments, likes and follows can also hold a wallet inside another key's value.");
    return;
  }
  const r = await restoreFile({ cf, file: o.arg, pass: env.BACKUP_PASSPHRASE, prefix: o.prefix, apply: o.apply ?? null, overwrite: !!o.overwrite, to: o.to ?? null });
  log(`${basename(o.arg)} · ${r.store} as of ${r.at} · target ${r.target}${r.target === r.ns ? " (LIVE)" : " (not the live store)"}`);
  log(`missing there: ${r.missing} · already there: ${r.present}${o.overwrite ? " (replaced)" : " (left alone)"} · expired since: ${r.expired}`);
  for (const k of r.sample) log(`  ${k}`);
  log(o.apply ? `WRITTEN: ${r.written} keys.` : `DRY RUN: nothing was written. To write: add --apply ${r.store}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(`FAILED: ${e.message}`); process.exit(1); });
