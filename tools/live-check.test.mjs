import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SAMPLE, allowed, probeLines, readSession, run } from "./live-check.mjs";
import { capsRefusal, liveArmingRefusal, paperAndDryOnly } from "../app/lib/liveArming.mjs";

const W = "0x" + "ab".repeat(20), NOW = Date.UTC(2026, 11, 27), DAY = 86_400_000;
const stored = (o = {}) => JSON.stringify({ wallet: W, session: "s1", issued: NOW - 1000, expires: NOW + DAY / 2, sig: "0xsecretsig", ...o });
const KEY = { active: true, orderlyKey: "ed25519:pub", accountId: "0xacc", expiresAt: NOW + 20 * DAY }, REC = { scope: "read,trading", key_status: "ACTIVE", expiration: NOW + 20 * DAY };
const item = (id, status, line) => ({ id, status, line });

async function go({ key = KEY, rec = { success: true, data: REC }, check = { ok: true, ready: true, items: [item("funds", "pass", "You have $500 free on Orderly.")] }, paste = stored(), wallet = W } = {}) {
  const out = [], calls = [], answers = Array.isArray(check) ? [...check] : [check];
  const code = await run({ wallet, now: NOW, print: (s) => out.push(s), getSession: async () => paste, fetchImpl: async (u, i) => {
    calls.push({ method: i.method, url: String(u), body: i.body ? JSON.parse(i.body) : null });
    const a = String(u).includes("/v2/key/") ? key : String(u).includes("get_orderly_key") ? rec : answers.length > 1 ? answers.shift() : answers[0];
    if (a === "down") throw new Error("no answer");
    return new Response(JSON.stringify(a), { status: a?.error ? 400 : 200 });
  } });
  return { code, text: out.join("\n"), calls };
}

test("ready: the key in Orderly's own words, then the server's lines, three reads and nothing else", async () => {
  const r = await go();
  assert.equal(r.code, 0); assert.match(r.text, /may read,trading · status ACTIVE · until 2027-01-16/); assert.match(r.text, /PASS {3}You have \$500 free/); assert.match(r.text, /READY\. Nothing was switched on/);
  assert.deepEqual(r.calls.map((c) => c.method), ["GET", "GET", "POST"]); assert.ok(r.calls.every((c) => allowed(c.method, c.url)));
  assert.deepEqual(Object.keys(r.calls[2].body), ["session", "probe"]); assert.doesNotMatch(r.text, /secretsig|s1/);
});
test("a key that can withdraw, a dead one, none, or no answer: said, and never READY", async () => {
  for (const [o, says] of [[{ rec: { success: true, data: { ...REC, scope: "read,trading,asset" } } }, /can do more than trade/], [{ rec: { success: false, code: -1607 } }, /doesn’t list your trading key/], [{ rec: "down" }, /Orderly didn’t answer/], [{ key: { active: false } }, /No trading key is set up/], [{ key: "down" }, /Our server didn’t answer/]]) {
    const r = await go(o); assert.equal(r.code, 1); assert.match(r.text, says); assert.match(r.text, /BLOCK/); assert.doesNotMatch(r.text, /\nREADY/); assert.doesNotMatch(r.text, /undefined|NaN|\[object/);
  }
});
test("the session: skipped, wrong, someone else's or run out", async () => {
  const skip = await go({ paste: "" }); assert.equal(skip.code, 0); assert.equal(skip.calls.length, 2); assert.match(skip.text, /Skipped/); assert.doesNotMatch(skip.text, /\nREADY/);
  for (const [paste, says] of [["hello", /isn’t a session/], ["null", /isn’t a session/], [stored({ wallet: "0x" + "cd".repeat(20) }), /another wallet/], [stored({ expires: NOW - 1 }), /run out/]]) { const r = await go({ paste }); assert.equal(r.code, 1); assert.match(r.text, says); assert.equal(r.calls.length, 2, "nothing is sent with it"); }
  assert.ok(readSession(`'${stored()}'`, W, NOW).session, "a browser that copies the quotes too");
});
test("no agent saved: checked with a small sample trade that would be allowed to go live, and said", async () => {
  const r = await go({ check: [{ error: "no_agent", hint: "x" }, { ok: true, ready: true, items: [item("funds", "pass", "Fine.")] }] });
  assert.equal(r.code, 0); assert.match(r.text, /\$10 BTC trade at 2×/); assert.deepEqual(r.calls.at(-1).body.config, { ...SAMPLE });
  assert.equal(capsRefusal(SAMPLE) ?? null, null); assert.equal(paperAndDryOnly(SAMPLE), false); assert.equal(liveArmingRefusal(SAMPLE, { killPending: false, halt: { on: false }, twapActive: false }) ?? null, null);
});
test("a block or a refusal from the server is NOT READY, in its own words", async () => {
  assert.match((await go({ check: { ok: true, ready: false, items: [item("funds", "block", "This needs $70.")] } })).text, /BLOCK {2}This needs \$70\.[\s\S]*NOT READY/);
  for (const check of [{ error: "session_required", hint: "Sign in again." }, "down", {}]) assert.equal((await go({ check })).code, 1);
  assert.equal((await go({ wallet: "0x12" })).calls.length, 0);
});
test("the order that never existed: Orderly's raw answer, what the agent makes of it, and it never decides READY", async () => {
  const P = { path: "/v1/client/order/nexus-probe-nonexistent-0", status: 500, code: -1000, message: "The data does not exist.", known: "missing" }, check = (probe) => ({ ok: true, ready: true, items: [item("funds", "pass", "Fine.")], probe });
  const r = await go({ check: check(P) }); assert.equal(r.code, 0); assert.match(r.text, /Asked: GET \/v1\/client\/order\/nexus-probe-nonexistent-0\n {2}Orderly answered: HTTP 500 · code -1000 · “The data does not exist\.”\n {2}OK /);
  for (const [known, says] of [["unclear", /does NOT read that/], ["limited", /limiting requests/], ["found", /nobody has used/], ["no_answer", /didn’t answer/]]) { const x = await go({ check: check({ ...P, known, ...(known === "no_answer" ? { status: null, code: null, message: null } : {}) }) }); assert.equal(x.code, 0); assert.match(x.text, says); assert.match(x.text, /\nREADY\./); assert.doesNotMatch(x.text, /null|undefined/); }
  assert.match(probeLines(undefined).join(), /doesn’t have this check yet/); assert.match(probeLines(null).join(), /no trading key/);
});
test("it can only read: every other request is refused, and no key or order is in it", () => {
  for (const [m, u] of [["POST", "https://api-evm.orderly.org/v1/order"], ["DELETE", "https://api-evm.orderly.org/v1/order"], ["GET", "https://api-evm.orderly.org/v1/positions"], ["PUT", `https://og.nexustradinglabs.com/agent/${W}`], ["POST", `https://og.nexustradinglabs.com/agent/${W}/kill`], ["POST", `https://og.nexustradinglabs.com/agent/${W}/start`], ["GET", "https://evil.example/v1/get_orderly_key"], ["GET", "http://api-evm.orderly.org/v1/get_orderly_key"]]) assert.equal(allowed(m, u), false, `${m} ${u}`);
  const src = readFileSync(new URL("./live-check.mjs", import.meta.url), "utf8"); assert.doesNotMatch(src, /writeFile|appendFile|process\.env/); assert.equal((src.match(/doFetch\(/g) || []).length, 1);
});
