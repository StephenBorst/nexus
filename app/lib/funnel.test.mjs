import test from "node:test";
import assert from "node:assert/strict";
import {
  FUNNEL_STEPS, CHAIN, CTAS, ROUTES, SURFACES, validateEvent, entryRouteOf, viewportOf, sourceOf, isBot, adminTokenOk, clampDays,
  liveFunnelId, applyEvent, rollup, funnelLine, dayOf, datesBack, SIDE_STEPS,
} from "./funnel.mjs";

const ID = "a1b2c3d4e5f60718293a4b5c";

test("validateEvent keeps enums and ids only, and drops everything else", () => {
  const ok = validateEvent({ step: "app_entry", id: ID, vp: "m", detail: "proof", src: "x", secret: "0xdeadbeef", address: "0x1" });
  assert.deepEqual(ok, { ok: true, event: { step: "app_entry", id: ID, vp: "m", detail: "proof", src: "x" } });
  assert.equal(validateEvent({ step: "app_entry", id: ID, vp: "d", detail: "lab" }).event.src, "direct");
  assert.deepEqual(validateEvent({ step: "wallet_connected", id: ID, vp: "d", detail: "whatever" }).event, { step: "wallet_connected", id: ID, vp: "d" });
  assert.equal(validateEvent({ step: "landing_cta_click", id: ID, vp: "d", detail: "see_proof", dest: "proof" }).event.dest, "proof");
});

test("validateEvent refuses bad steps, ids, viewports, details, sources and bodies", () => {
  const base = { step: "app_entry", id: ID, vp: "m", detail: "proof" };
  for (const [patch, error] of [
    [{ step: "purchase" }, "bad_step"], [{ id: "short" }, "bad_id"], [{ id: "0x" + "a".repeat(40) }, "bad_id"], [{ id: 5 }, "bad_id"],
    [{ vp: "tablet" }, "bad_vp"], [{ detail: "portfolio" }, "bad_detail"], [{ detail: undefined }, "bad_detail"], [{ src: "evil" }, "bad_src"],
  ]) assert.equal(validateEvent({ ...base, ...patch }).error, error, JSON.stringify(patch));
  assert.equal(validateEvent({ step: "landing_cta_click", id: ID, vp: "d", detail: "see_proof", dest: "x" }).error, "bad_dest");
  for (const b of [null, undefined, "x", 5, []]) assert.equal(validateEvent(b).error, "bad_body");
});

test("every step has a place: the chain is the four app steps, and details are listed", () => {
  assert.equal(FUNNEL_STEPS.length, 5);
  assert.deepEqual(CHAIN, FUNNEL_STEPS.slice(1));
  assert.ok(CTAS.includes("other") && ROUTES.length === 4 && SURFACES.includes("agent_live"));
});

test("entryRouteOf maps the four entry surfaces, /token being spot", () => {
  assert.equal(entryRouteOf("/proof"), "proof");
  assert.equal(entryRouteOf("/proof/paper/x"), "proof");
  assert.equal(entryRouteOf("/lab"), "lab");
  assert.equal(entryRouteOf("/perp/PERP_BTC_USDC"), "perp");
  assert.equal(entryRouteOf("/token/0xabc"), "spot");
  for (const p of ["/", "/portfolio", "/labs", "/proofs", "/feed", "", null]) assert.equal(entryRouteOf(p), null, String(p));
});

test("viewport and source", () => {
  assert.equal(viewportOf(360), "m"); assert.equal(viewportOf(767), "m"); assert.equal(viewportOf(768), "d");
  assert.equal(sourceOf({ srcParam: "landing" }), "landing");
  assert.equal(sourceOf({ srcParam: "LANDING", referrer: "https://x.com/" }), "landing");
  assert.equal(sourceOf({ referrer: "https://t.co/abc" }), "x");
  assert.equal(sourceOf({ referrer: "https://twitter.com/a/status/1" }), "x");
  assert.equal(sourceOf({ referrer: "https://t.me/x" }), "telegram");
  assert.equal(sourceOf({ referrer: "https://nexustradinglabs.com/" }), "landing");
  assert.equal(sourceOf({ referrer: "https://trade.nexustradinglabs.com/lab" }), "direct");
  assert.equal(sourceOf({ referrer: "https://news.example.com/" }), "other");
  assert.equal(sourceOf({}), "direct");
  assert.equal(sourceOf({ srcParam: "newsletter" }), "other");
  assert.equal(sourceOf({ srcParam: "newsletter", referrer: "https://x.com/" }), "x");
});

test("isBot catches crawlers and card fetchers, and a missing user agent", () => {
  for (const ua of ["Twitterbot/1.0", "Mozilla/5.0 (compatible; Googlebot/2.1)", "facebookexternalhit/1.1", "Slackbot-LinkExpanding", "curl/8.0", "HeadlessChrome/120", "", null, undefined]) assert.equal(isBot(ua), true, String(ua));
  assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"), false);
  assert.equal(isBot("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"), false);
});

test("adminTokenOk fails closed", () => {
  const tok = "0123456789abcdef0123456789abcdef";
  assert.equal(adminTokenOk(tok, tok), true);
  assert.equal(adminTokenOk(tok, undefined), false, "no secret = nobody");
  assert.equal(adminTokenOk("short", "short"), false, "a short secret = nobody");
  assert.equal(adminTokenOk("", tok), false);
  assert.equal(adminTokenOk(null, tok), false);
  assert.equal(adminTokenOk(tok.slice(0, -1) + "x", tok), false);
  assert.equal(adminTokenOk(tok + "x", tok), false);
});

test("clampDays, dayOf and datesBack", () => {
  assert.equal(clampDays(undefined), 14); assert.equal(clampDays("abc"), 14); assert.equal(clampDays("0"), 1);
  assert.equal(clampDays("500"), 30); assert.equal(clampDays("7"), 7); assert.equal(clampDays("-3"), 1);
  const t = Date.UTC(2026, 11, 19, 3, 0, 0);
  assert.equal(dayOf(t), "2026-12-19");
  assert.deepEqual(datesBack(t, 3), ["2026-12-19", "2026-12-18", "2026-12-17"]);
});

test("liveFunnelId is a stable one-way hash that ignores address case", async () => {
  const a = await liveFunnelId("0xD9F7b3273b504e1473c3faba6341299d0ec9b449");
  assert.match(a, /^[a-f0-9]{32}$/);
  assert.equal(a, await liveFunnelId("0xd9f7b3273b504e1473c3faba6341299d0ec9b449"));
  assert.notEqual(a, await liveFunnelId("0x0000000000000000000000000000000000000001"));
  assert.equal(validateEvent({ step: "first_order_submitted", id: a, vp: "s", detail: "agent_live" }).ok, true);
});

// Drive events through applyEvent the way the store does, and keep the day counters.
function world() {
  const recs = new Map(); const d = {}; const x = {}; const k = {};
  const add = (to, from) => { for (const [key, n] of Object.entries(from)) to[key] = (to[key] || 0) + n; };
  return {
    send(ev, today = "2026-12-19") {
      const v = validateEvent(ev); assert.ok(v.ok, JSON.stringify(v));
      const out = applyEvent(recs.get(v.event.id) || null, v.event, today);
      recs.set(v.event.id, out.record);
      add(d, out.inc.d); add(x, out.inc.x); add(k, out.cinc.k);
      return out;
    },
    records: () => [{ d, x, k }],
    rec: (id) => recs.get(id),
  };
}
const e = (id, step, vp = "d", extra = {}) => ({ step, id, vp, ...extra });
const idN = (n) => n.toString(16).padStart(24, "0");

test("a repeat books nothing: reloads can't inflate a step, a route or a source", () => {
  const w = world();
  assert.equal(w.send(e(ID, "app_entry", "m", { detail: "proof" })).changed, true);
  for (let i = 0; i < 5; i++) assert.equal(w.send(e(ID, "app_entry", "m", { detail: "proof" })).changed, false);
  assert.equal(w.send(e(ID, "app_entry", "m", { detail: "lab" })).changed, true, "a new route is new");
  const r = rollup(w.records()).all;
  assert.equal(r.steps.find((s) => s.step === "app_entry").events, 1, "the step counts once per id");
  assert.deepEqual(r.breakdown.route, { proof: 1, lab: 1 });
  assert.deepEqual(r.breakdown.src, { direct: 1 });
});

test("cohort rates never pass 100%: a step needs the one before it", () => {
  const w = world();
  const a = idN(1); const b = idN(2);
  // b connects a wallet and enables a key but never had an app_entry: it is not in the cohort chain
  w.send(e(b, "wallet_connected")); w.send(e(b, "orderly_key_enabled"));
  w.send(e(a, "app_entry", "d", { detail: "perp" })); w.send(e(a, "wallet_connected"));
  const r = rollup(w.records()).all.steps;
  const at = (s) => r.find((x1) => x1.step === s);
  assert.equal(at("app_entry").cohort, 1);
  assert.equal(at("wallet_connected").cohort, 1);
  assert.equal(at("wallet_connected").fromPrev, 1);
  assert.equal(at("orderly_key_enabled").cohort, 0);
  assert.equal(at("orderly_key_enabled").events, 1, "the raw event is still seen");
  for (const s of r.filter((x1) => x1.fromPrev != null)) assert.ok(s.fromPrev <= 1 && s.fromEntry <= 1, s.step);
});

test("beacons that arrive out of order still credit the chain", () => {
  const w = world();
  w.send(e(ID, "orderly_key_enabled")); w.send(e(ID, "wallet_connected"));
  assert.deepEqual(w.rec(ID).c, []);
  w.send(e(ID, "app_entry", "d", { detail: "lab" }));
  assert.deepEqual(w.rec(ID).c, ["app_entry", "wallet_connected", "orderly_key_enabled"]);
});

test("a returning visitor's later steps credit the day they first arrived", () => {
  const w = world();
  w.send(e(ID, "app_entry", "m", { detail: "proof" }), "2026-12-10");
  const late = w.send(e(ID, "wallet_connected", "d"), "2026-12-19");
  assert.deepEqual(late.cinc.k, { "wallet_connected|m": 1 }, "cohort credit keeps the first-seen viewport and day");
  assert.equal(w.rec(ID).f, "2026-12-10");
  assert.deepEqual(late.inc.d, { "wallet_connected|d": 1 }, "the event itself books on the day it happened");
});

test("rollup math: counts, cohort rates, mobile vs desktop, landing", () => {
  const w = world();
  // 10 visitors: 7 mobile, 3 desktop. 4 connect (2 mobile), 2 enable (1 mobile), 1 orders (mobile).
  for (let i = 1; i <= 10; i++) w.send(e(idN(i), "app_entry", i <= 7 ? "m" : "d", { detail: i % 2 ? "proof" : "lab", src: i <= 4 ? "landing" : "x" }));
  for (const i of [1, 2, 8, 9]) w.send(e(idN(i), "wallet_connected", i <= 7 ? "m" : "d"));
  for (const i of [1, 8]) w.send(e(idN(i), "orderly_key_enabled", i <= 7 ? "m" : "d"));
  w.send(e(idN(1), "first_order_submitted", "m", { detail: "perp" }));
  for (let i = 1; i <= 8; i++) w.send(e(idN(100 + i), "landing_cta_click", "d", { detail: "see_proof", dest: "proof" }));
  w.send(e(idN(200), "first_order_submitted", "s", { detail: "agent_live" }));
  const r = rollup(w.records());
  const row = (seg, s) => r[seg].steps.find((x1) => x1.step === s);
  assert.equal(row("all", "app_entry").cohort, 10);
  assert.equal(row("all", "wallet_connected").cohort, 4);
  assert.equal(row("all", "wallet_connected").fromPrev, 0.4);
  assert.equal(row("all", "orderly_key_enabled").fromPrev, 0.5);
  assert.equal(row("all", "orderly_key_enabled").fromEntry, 0.2);
  assert.equal(row("all", "first_order_submitted").cohort, 1);
  assert.equal(row("mobile", "app_entry").cohort, 7);
  assert.equal(row("mobile", "wallet_connected").fromPrev, 0.2857);
  assert.equal(row("desktop", "app_entry").cohort, 3);
  assert.equal(row("desktop", "wallet_connected").cohort, 2);
  assert.equal(r.all.landing.clicks, 8);
  assert.equal(r.all.landing.entriesFromLanding, 4);
  assert.equal(r.all.landing.entriesPerClick, 0.5);
  assert.deepEqual(r.all.breakdown.cta, { see_proof: 8 });
  assert.deepEqual(r.all.breakdown.dest, { proof: 8 });
  assert.deepEqual(r.all.breakdown.surface, { perp: 1, agent_live: 1 });
  assert.equal(r.mobile.breakdown.surface.agent_live, undefined, "server events sit in 'all' only");
  assert.equal(rollup([]).all.steps[1].fromPrev, null);
  assert.equal(rollup([]).all.landing.entriesPerClick, null);
});

test("funnelLine is null on an empty day, and one readable line otherwise", () => {
  assert.equal(funnelLine(rollup([])), null);
  const w = world();
  for (let i = 1; i <= 4; i++) w.send(e(idN(i), "app_entry", i === 1 ? "m" : "d", { detail: "proof" }));
  w.send(e(idN(1), "wallet_connected", "m"));
  w.send(e(idN(300), "landing_cta_click", "d", { detail: "launch_lab" }));
  assert.equal(funnelLine(rollup(w.records())), "landing clicks 1 · entries 4 (1 mobile) → wallets 1 (25%) → keys 0 (0%) → first orders 0 (-)");
});

test("claim_share_click stands beside the chain: valid, counted as an event, never a cohort step", () => {
  assert.deepEqual(SIDE_STEPS, ["claim_share_click"]);
  assert.ok(!FUNNEL_STEPS.includes("claim_share_click") && !CHAIN.includes("claim_share_click"));
  assert.deepEqual(validateEvent({ step: "claim_share_click", id: ID, vp: "m", detail: "x", src: "evil" }).event, { step: "claim_share_click", id: ID, vp: "m" });
  assert.equal(validateEvent({ step: "claim_share_click", id: "short", vp: "m" }).error, "bad_id");
  const w = world();
  assert.equal(w.send(e(ID, "claim_share_click", "m")).changed, true);
  assert.equal(w.send(e(ID, "claim_share_click", "m")).changed, false, "a repeat books nothing");
  assert.deepEqual(w.rec(ID).c, [], "no cohort credit");
  const r = rollup(w.records());
  assert.equal(r.all.side.claim_share_click, 1);
  assert.equal(r.mobile.side.claim_share_click, 1);
  assert.equal(r.desktop.side.claim_share_click, 0);
  assert.equal(r.all.steps.length, FUNNEL_STEPS.length, "the conversion table is unchanged");
  assert.equal(r.all.steps.find((s) => s.step === "app_entry").cohort, 0);
});
