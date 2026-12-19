// Run: node --test workers/nexus-lab-api/routes-funnel.test.mjs
// The funnel routes: a count is written after the answer and never blocks, a bad or foreign request writes nothing, and
// /admin/funnel opens only for an owner.
import test from "node:test";
import assert from "node:assert/strict";
import { handleFunnel, recordEvent, EVENT_BODY_MAX } from "./routes-funnel.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { makeSeenSet, FUNNEL_KEY, parseDay } from "../../app/lib/funnel.mjs";

const NOW = Date.parse("2026-12-19T06:00:00Z");
const DAY = FUNNEL_KEY("2026-12-19");
const APP = "https://trade.nexustradinglabs.com";
const SID = "abcdef0123456789";
const OWNER = "0x" + "1".repeat(40);

function kv(opts = {}) {
  const m = new Map(); const puts = [];
  return {
    m, puts,
    get: async (k) => { if (opts.getFails) throw new Error("kv down"); if (opts.hold) await opts.hold; return m.get(k) ?? null; },
    put: async (k, v, o) => { if (opts.putFails) throw new Error("kv down"); puts.push({ k, o }); m.set(k, v); },
  };
}
function setup(over = {}) {
  const env = { LAB_STORE: kv(over.kv), OPS_WALLETS: "" };
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const opts = { now: () => NOW, limiter: over.limiter || makeRateLimiter({ limit: 1000, windowMs: 60000 }), seenSet: makeSeenSet(), owners: over.owners };
  const post = (body, { origin = APP, raw, withCtx = true } = {}) => handleFunnel(["funnel", "event"], new Request("https://og.nexustradinglabs.com/funnel/event", {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "9.9.9.9", "Content-Type": "text/plain" }, body: raw ?? JSON.stringify(body),
  }), env, withCtx ? ctx : undefined, opts);
  return { env, pending, ctx, opts, post };
}
const ev = (step, extra = {}) => ({ step, device: "mobile", sid: SID, ...extra });
const stored = (env) => parseDay(env.LAB_STORE.m.get(DAY));

test("a valid event answers 202 without waiting on KV; the count lands after, through waitUntil", async () => {
  let release; const hold = new Promise((r) => { release = r; });
  const t = setup({ kv: { hold } });
  const res = await t.post(ev("app_entry", { route: "perp", src: "landing" }));
  assert.equal(res.status, 202, "answered while the KV read is still held");
  assert.equal(t.env.LAB_STORE.m.size, 0, "nothing is written yet");
  assert.equal(t.pending.length, 1);
  release();
  await Promise.all(t.pending);
  const d = stored(t.env);
  assert.deepEqual(d.steps.app_entry, { mobile: 1, desktop: 0 });
  assert.deepEqual(d.routes, { perp: 1 });
  assert.deepEqual(d.srcs, { landing: 1 });
  assert.ok(t.env.LAB_STORE.puts[0].o.expirationTtl >= 60, "KV's 60 s floor");
});

test("the same session + step twice counts once; another CTA is another click", async () => {
  const t = setup();
  assert.equal((await t.post(ev("wallet_connected"))).status, 202);
  const dup = await t.post(ev("wallet_connected"));
  assert.equal(dup.status, 202);
  assert.equal((await dup.json()).dup, true);
  await t.post(ev("landing_cta_click", { cta: "a" }));
  await t.post(ev("landing_cta_click", { cta: "b" }));
  await Promise.all(t.pending);
  const d = stored(t.env);
  assert.equal(d.steps.wallet_connected.mobile, 1);
  assert.equal(d.steps.landing_cta_click.mobile, 2);
});

test("a KV failure never reaches the caller: still 202, nothing thrown", async () => {
  for (const kvOpts of [{ getFails: true }, { putFails: true }]) {
    const t = setup({ kv: kvOpts });
    const res = await t.post(ev("wallet_connected"));
    assert.equal(res.status, 202);
    await assert.doesNotReject(Promise.all(t.pending));
  }
  assert.equal(await recordEvent({ LAB_STORE: null }, ev("wallet_connected"), NOW), false);
  assert.equal(await recordEvent({}, ev("wallet_connected"), NOW), false);
});

test("a day record that is not ours is skipped, never overwritten", async () => {
  const t = setup();
  t.env.LAB_STORE.m.set(DAY, "{corrupt");
  await t.post(ev("wallet_connected"));
  await Promise.all(t.pending);
  assert.equal(t.env.LAB_STORE.m.get(DAY), "{corrupt");
  assert.equal(t.env.LAB_STORE.puts.length, 0);
});

test("without waitUntil the write is awaited (still no throw)", async () => {
  const t = setup();
  const res = await t.post(ev("wallet_connected"), { withCtx: false });
  assert.equal(res.status, 202);
  assert.equal(stored(t.env).steps.wallet_connected.mobile, 1);
});

test("foreign origins, bad bodies, big bodies and floods write nothing", async () => {
  const t = setup();
  assert.equal((await t.post(ev("wallet_connected"), { origin: "https://evil.example" })).status, 403);
  assert.equal((await t.post(ev("wallet_connected"), { origin: "" })).status, 403);
  assert.equal((await t.post(ev("wallet_connected"), { origin: "https://nexustradinglabs.com.evil.example" })).status, 403);
  assert.equal((await t.post(null, { raw: "{nope" })).status, 400);
  assert.equal((await t.post(ev("first_order_submitted"))).status, 400, "a surface is required");
  assert.equal((await t.post(null, { raw: " ".repeat(EVENT_BODY_MAX + 1) })).status, 413);
  assert.equal(t.pending.length, 0);
  const flood = setup({ limiter: makeRateLimiter({ limit: 2, windowMs: 60000 }) });
  assert.equal((await flood.post(ev("wallet_connected", { sid: "aaaaaaaa1" }))).status, 202);
  assert.equal((await flood.post(ev("wallet_connected", { sid: "aaaaaaaa2" }))).status, 202);
  assert.equal((await flood.post(ev("wallet_connected", { sid: "aaaaaaaa3" }))).status, 429);
  assert.equal(flood.pending.length, 2);
});

test("our origins are accepted: the app, a Pages preview, the landing", async () => {
  const t = setup();
  for (const [i, origin] of [APP, "https://pr-9.nexus-trading-lab.pages.dev", "https://nexustradinglabs.com", "https://www.nexustradinglabs.com"].entries()) {
    assert.equal((await t.post(ev("wallet_connected", { sid: `session${i}xyz` }), { origin })).status, 202, origin);
  }
});

test("only POST on /funnel/event, only GET on /admin/funnel; other paths fall through", async () => {
  const t = setup();
  const get = await handleFunnel(["funnel", "event"], new Request("https://x/funnel/event"), t.env, t.ctx, t.opts);
  assert.equal(get.status, 405);
  const post = await handleFunnel(["admin", "funnel"], new Request("https://x/admin/funnel", { method: "POST" }), t.env, t.ctx, t.opts);
  assert.equal(post.status, 405);
  assert.equal(await handleFunnel(["funnel"], new Request("https://x/funnel"), t.env, t.ctx, t.opts), null);
  assert.equal(await handleFunnel(["admin", "funnel", "x"], new Request("https://x/admin/funnel/x"), t.env, t.ctx, t.opts), null);
  assert.equal(await handleFunnel(["ops", "revenue"], new Request("https://x/ops/revenue"), t.env, t.ctx, t.opts), null);
});

function admin(t, { address = OWNER, auth = { ts: NOW, sig: "0xabc" }, days } = {}) {
  const headers = {};
  if (address) headers["x-lab-address"] = address;
  if (auth !== undefined) headers["x-lab-auth"] = typeof auth === "string" ? auth : JSON.stringify(auth);
  return handleFunnel(["admin", "funnel"], new Request(`https://og.nexustradinglabs.com/admin/funnel${days ? `?days=${days}` : ""}`, { headers }), t.env, t.ctx, t.opts);
}
const ownerGate = (okAddr = OWNER) => ({ check: (a, auth) => (!auth ? { ok: false, reason: "missing" } : a === okAddr ? { ok: true, signer: a } : { ok: false, reason: "wrong_signer" }), list: async () => [OWNER] });

test("/admin/funnel: unsigned, wrong signer and non-owner are refused; an owner reads", async () => {
  const t = setup({ owners: ownerGate() });
  assert.equal((await admin(t, { address: "", auth: null })).status, 401, "no signature at all");
  assert.equal((await admin(t, { auth: "{not json" })).status, 401);
  const stranger = "0x" + "2".repeat(40);
  assert.equal((await admin(t, { address: stranger })).status, 401, "signature does not prove that address");
  const t2 = setup({ owners: { check: (a) => ({ ok: true, signer: a }), list: async () => [OWNER] } });
  assert.equal((await admin(t2, { address: stranger })).status, 403, "signed, but not an owner");
  assert.equal((await admin(t)).status, 200);
});

test("/admin/funnel: step counts, conversion, mobile vs desktop, days clamped, unreadable days flagged", async () => {
  const t = setup({ owners: ownerGate() });
  for (let i = 0; i < 4; i++) await t.post(ev("app_entry", { route: "lab", sid: `mobile00${i}xyz` }));
  for (let i = 0; i < 2; i++) await t.post({ ...ev("app_entry", { route: "perp", sid: `desk000${i}xyzw` }), device: "desktop" });
  for (let i = 0; i < 3; i++) await t.post(ev("wallet_connected", { sid: `mobile00${i}xyz` }));
  await t.post(ev("first_order_submitted", { surface: "perp", sid: "mobile000xyz" }));
  await Promise.all(t.pending);
  const res = await admin(t, { days: "3" });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const r = await res.json();
  assert.equal(r.days, 3);
  assert.deepEqual(r.totals.app_entry, { mobile: 4, desktop: 2, all: 6 });
  assert.equal(r.conversion.all.hops.find((h) => h.to === "wallet_connected").rate, 0.5);
  assert.equal(r.conversion.mobile.hops.find((h) => h.to === "wallet_connected").rate, 0.75);
  assert.equal(r.conversion.desktop.hops.find((h) => h.to === "wallet_connected").rate, 0);
  assert.equal(r.conversion.all.visitToFirstOrder.rate, 0.1667);
  assert.equal(r.partial, false);
  assert.equal((await (await admin(t, { days: "9999" })).json()).days, 90);
  assert.equal((await (await admin(t, { days: "x" })).json()).days, 14);
  t.env.LAB_STORE.m.set(FUNNEL_KEY("2026-12-18"), "{corrupt");
  const partial = await (await admin(t, { days: "2" })).json();
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.unreadDays, ["2026-12-18"]);
  const down = setup({ owners: ownerGate(), kv: { getFails: true } });
  const dr = await (await admin(down, { days: "2" })).json();
  assert.equal(dr.partial, true, "a KV outage is reported as unread, not as zero traffic");
});
