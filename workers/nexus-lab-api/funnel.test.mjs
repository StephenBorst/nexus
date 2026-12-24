import test from "node:test";
import assert from "node:assert/strict";
import { handleFunnel, funnelOriginOk } from "./routes-funnel.mjs";
import { recordFunnelEvent, readFunnel, funnelDigestLine, DAY_KEY, SEEN_KEY } from "./funnelStore.mjs";
import { makeRateLimiter } from "./keyProxy.mjs";
import { SHARDS } from "../../app/lib/funnel.mjs";

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const ID = "a1b2c3d4e5f60718293a4b5c";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const TOKEN = "0123456789abcdef0123456789abcdef";

function kv(over = {}) {
  const m = new Map(); const puts = [];
  return { m, puts, get: async (k) => m.get(k) ?? null, put: async (k, v, o) => { puts.push({ k, o }); m.set(k, v); }, ...over };
}
const send = (env, body, { origin = "https://trade.nexustradinglabs.com", ua = UA, ip = "1.1.1.1", ctx, limit, rand = () => 0, now = () => T0, headers = {}, raw } = {}) =>
  handleFunnel(["funnel", "event"], new Request("https://og.nexustradinglabs.com/funnel/event", {
    method: "POST", body: raw ?? JSON.stringify(body),
    headers: { ...(origin ? { Origin: origin } : {}), "User-Agent": ua, "CF-Connecting-IP": ip, "Content-Type": "text/plain", ...headers },
  }), env, { ctx, now, rand, ...(limit ? { limit } : { limit: makeRateLimiter({ limit: 1000, windowMs: 60000 }) }) });
const entry = (over = {}) => ({ step: "app_entry", id: ID, vp: "m", detail: "proof", ...over });
const report = (env, { days = 14, token = TOKEN, secret = TOKEN } = {}) =>
  handleFunnel(["admin", "funnel"], new Request(`https://og.nexustradinglabs.com/admin/funnel?days=${days}`, { headers: token ? { "x-admin-token": token } : {} }), { ...env, FUNNEL_ADMIN_TOKEN: secret }, { now: () => T0 });

test("a valid event is booked once; a repeat is a 204 that changes nothing", async () => {
  const env = { NEXUS_AGENT: kv() };
  assert.equal((await send(env, entry())).status, 204);
  const after1 = JSON.stringify([...env.NEXUS_AGENT.m]);
  for (let i = 0; i < 3; i++) assert.equal((await send(env, entry())).status, 204);
  assert.equal(JSON.stringify([...env.NEXUS_AGENT.m]), after1, "reloads book nothing");
  const [today] = (await readFunnel(env.NEXUS_AGENT, { days: 1, now: T0 }));
  assert.deepEqual(today.d, { "app_entry|m": 1 });
  assert.deepEqual(today.k, { "app_entry|m": 1 });
  assert.deepEqual(today.x, { "app_entry:proof|m": 1, "src:direct|m": 1 });
});

test("only our own origins; no Origin header is refused", async () => {
  const env = { NEXUS_AGENT: kv() };
  for (const origin of ["https://evil.example", "https://trade.nexustradinglabs.com.evil.example", "http://nexustradinglabs.com", "", null]) assert.equal((await send(env, entry(), { origin })).status, 403, String(origin));
  for (const origin of ["https://trade.nexustradinglabs.com", "https://nexustradinglabs.com", "https://www.nexustradinglabs.com", "https://pr-5.nexus-trading-lab.pages.dev"]) assert.equal((await send(env, entry({ id: ID.replace("a1", "b2") }), { origin })).status, 204, origin);
  assert.equal(funnelOriginOk("https://nexustradinglabs.com"), true);
  assert.equal(env.NEXUS_AGENT.puts.every((p) => !p.k.includes("evil")), true);
});

test("bots get a quiet 204 and are never counted", async () => {
  const env = { NEXUS_AGENT: kv() };
  for (const ua of ["Twitterbot/1.0", "facebookexternalhit/1.1", "curl/8.0", ""]) assert.equal((await send(env, entry(), { ua })).status, 204, ua);
  assert.equal(env.NEXUS_AGENT.m.size, 0);
});

test("bad bodies: too big, not json, wrong enum, server-only values", async () => {
  const env = { NEXUS_AGENT: kv() };
  assert.equal((await send(env, null, { raw: JSON.stringify({ ...entry(), pad: "x".repeat(2000) }) })).status, 413);
  assert.equal((await send(env, null, { raw: "x".repeat(2000), headers: { "Content-Length": "2000" } })).status, 413);
  assert.equal((await send(env, null, { raw: "{nope" })).status, 400);
  assert.equal((await send(env, entry({ step: "purchase" }))).status, 400);
  assert.equal((await send(env, entry({ detail: "portfolio" }))).status, 400);
  assert.equal((await send(env, { step: "first_order_submitted", id: ID, vp: "d", detail: "agent_live" })).status, 400, "live-agent orders are server-side");
  assert.equal((await send(env, entry({ vp: "s" }))).status, 400);
  assert.equal((await handleFunnel(["funnel", "event"], new Request("https://x/funnel/event", { method: "GET", headers: { Origin: "https://trade.nexustradinglabs.com" } }), env)).status, 405);
  assert.equal(env.NEXUS_AGENT.m.size, 0);
});

test("a per-IP budget: the next one is a 429", async () => {
  const env = { NEXUS_AGENT: kv() };
  const limit = makeRateLimiter({ limit: 2, windowMs: 60000 });
  assert.equal((await send(env, entry(), { limit })).status, 204);
  assert.equal((await send(env, entry(), { limit })).status, 204);
  assert.equal((await send(env, entry(), { limit })).status, 429);
  assert.equal((await send(env, entry(), { limit, ip: "2.2.2.2" })).status, 204, "another IP has its own budget");
});

test("the write is deferred when there is a ctx, and a KV failure never breaks the response", async () => {
  const env = { NEXUS_AGENT: kv() };
  const pending = [];
  const res = await send(env, entry(), { ctx: { waitUntil: (p) => pending.push(p) } });
  assert.equal(res.status, 204); assert.equal(pending.length, 1);
  await Promise.all(pending);
  assert.ok(env.NEXUS_AGENT.m.has(SEEN_KEY(ID)));
  const broken = { NEXUS_AGENT: kv({ get: async () => { throw new Error("kv down"); }, put: async () => { throw new Error("kv down"); } }) };
  assert.equal((await send(broken, entry())).status, 204);
  assert.equal((await send({}, entry())).status, 503);
});

test("counters are sharded and the read sums the shards", async () => {
  const store = kv();
  let n = 0;
  const rand = () => (n++ % SHARDS) / SHARDS;
  for (let i = 0; i < 16; i++) await recordFunnelEvent(store, { step: "app_entry", id: i.toString(16).padStart(24, "0"), vp: "d", detail: "lab", src: "x" }, { now: () => T0, rand });
  const shardKeys = [...store.m.keys()].filter((k) => k.startsWith("funnel:daily:v1:2026-12-19:s"));
  assert.equal(shardKeys.length, SHARDS, "writes spread over all shards");
  assert.ok(shardKeys.every((k) => store.m.has(k)));
  const [day] = await readFunnel(store, { days: 1, now: T0 });
  assert.equal(day.d["app_entry|d"], 16);
  assert.equal(day.k["app_entry|d"], 16);
  assert.ok(store.puts.every((p) => p.o.expirationTtl >= 60), "KV's 60s TTL floor");
  assert.equal(DAY_KEY("2026-12-19", 3), "funnel:daily:v1:2026-12-19:s3");
});

test("/admin/funnel is owner only and fails closed", async () => {
  const env = { NEXUS_AGENT: kv() };
  await send(env, entry());
  assert.equal((await report(env, { token: null })).status, 401);
  assert.equal((await report(env, { token: "nope" })).status, 401);
  assert.equal((await report(env, { secret: null })).status, 401, "no secret set = nobody");
  assert.equal((await report(env, { token: "short", secret: "short" })).status, 401, "a short secret = nobody");
  const ok = await report(env);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.days, 14); assert.equal(body.to, "2026-12-19"); assert.equal(body.daily.length, 14);
  assert.equal(body.segments.mobile.steps.find((s) => s.step === "app_entry").cohort, 1);
  assert.equal(body.segments.desktop.steps.find((s) => s.step === "app_entry").cohort, 0);
  assert.equal((await (await report(env, { days: 999 })).json()).days, 30);
  assert.equal((await handleFunnel(["admin", "funnel"], new Request("https://x/admin/funnel", { method: "POST" }), env)).status, 405);
});

test("end to end: conversion by viewport, and a live agent's first order from the server", async () => {
  const env = { NEXUS_AGENT: kv() };
  const id = (n) => n.toString(16).padStart(24, "0");
  for (let i = 1; i <= 4; i++) await send(env, entry({ id: id(i), vp: i <= 3 ? "m" : "d", detail: "lab", src: "landing" }));
  await send(env, { step: "wallet_connected", id: id(1), vp: "m" });
  await send(env, { step: "wallet_connected", id: id(4), vp: "d" });
  await send(env, { step: "orderly_key_enabled", id: id(1), vp: "m" });
  await send(env, { step: "first_order_submitted", id: id(1), vp: "m", detail: "perp" });
  await send(env, { step: "landing_cta_click", id: id(50), vp: "d", detail: "launch_lab", dest: "lab" }, { origin: "https://nexustradinglabs.com" });
  await recordFunnelEvent(env.NEXUS_AGENT, { step: "first_order_submitted", id: id(99), vp: "s", detail: "agent_live" }, { now: () => T0 });
  const body = await (await report(env)).json();
  const all = body.segments.all; const row = (seg, s) => body.segments[seg].steps.find((x) => x.step === s);
  assert.equal(row("all", "app_entry").cohort, 4);
  assert.equal(row("all", "wallet_connected").fromPrev, 0.5);
  assert.equal(row("all", "first_order_submitted").cohort, 1);
  assert.equal(row("mobile", "wallet_connected").fromPrev, 0.3333);
  assert.equal(row("desktop", "wallet_connected").fromPrev, 1);
  assert.deepEqual(all.breakdown.surface, { perp: 1, agent_live: 1 });
  assert.deepEqual(all.breakdown.src, { landing: 4 });
  assert.deepEqual(all.landing, { clicks: 1, entriesFromLanding: 4, entriesPerClick: 4 });
  assert.deepEqual(all.breakdown.cta, { launch_lab: 1 });
});

test("the digest line: yesterday only, null when empty, never throws", async () => {
  const env = { NEXUS_AGENT: kv() };
  assert.equal(await funnelDigestLine(env, T0), null);
  await recordFunnelEvent(env.NEXUS_AGENT, { step: "app_entry", id: ID, vp: "m", detail: "proof", src: "x" }, { now: () => T0 - 86400_000 });
  await recordFunnelEvent(env.NEXUS_AGENT, { step: "app_entry", id: ID.replace("a1", "c3"), vp: "d", detail: "lab", src: "x" }, { now: () => T0 });
  assert.equal(await funnelDigestLine(env, T0), "landing clicks 0 · entries 1 (1 mobile) → wallets 0 (0%) → keys 0 (-) → first orders 0 (-)");
  assert.equal(await funnelDigestLine({}, T0), null);
});

test("claim_share_click is accepted by the ingest and booked as an event, never a cohort credit", async () => {
  const env = { NEXUS_AGENT: kv() };
  assert.equal((await send(env, { step: "claim_share_click", id: ID, vp: "m" })).status, 204);
  assert.equal((await send(env, { step: "claim_share_click", id: ID, vp: "m" })).status, 204);
  const [today] = await readFunnel(env.NEXUS_AGENT, { days: 1, now: T0 });
  assert.deepEqual(today.d, { "claim_share_click|m": 1 });
  assert.deepEqual(today.k, {});
  assert.equal((await send(env, { step: "claim_share_clck", id: ID, vp: "m" })).status, 400, "the enum is still closed");
});

test("a counter that can't be read is said, never shown as a quiet day", async () => {
  const dead = { get: async () => { throw new Error("KV down"); } };
  assert.equal((await readFunnel(dead, { days: 1, now: T0 }))[0].unread, SHARDS);
  assert.equal(await funnelDigestLine({ NEXUS_AGENT: dead }, T0), `${SHARDS} of ${SHARDS} counters unread, so this is low`);
  assert.equal(await funnelDigestLine({ NEXUS_AGENT: kv() }, T0), null, "read and empty = no line");
});
