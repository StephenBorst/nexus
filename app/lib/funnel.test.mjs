// Run: node --test app/lib/funnel.test.mjs
// The funnel's pure rules: event validation, per-session de-duplication, the daily rollup math and the report.
import test from "node:test";
import assert from "node:assert/strict";
import {
  FUNNEL_STEPS, FUNNEL_MAP_MAX_KEYS, FUNNEL_KEY, sanitizeSlug, deviceOf, entryRouteOf, sourceOf, walletStepsFor, parseSession, claimStep,
  validateEvent, dedupeKey, makeSeenSet, emptyDay, parseDay, applyEvent, clampDays, dayRange, dayOf, buildReport,
} from "./funnel.mjs";

const SID = "abcdef0123456789";
const ev = (step, extra = {}) => ({ step, device: "mobile", sid: SID, ...extra });

test("five steps, in funnel order", () => {
  assert.deepEqual([...FUNNEL_STEPS], ["landing_cta_click", "app_entry", "wallet_connected", "orderly_key_enabled", "first_order_submitted"]);
  assert.equal(FUNNEL_KEY("2026-12-19"), "funnel:daily:v1:2026-12-19");
});

test("slugs, device, entry route, source", () => {
  assert.equal(sanitizeSlug("Launch The Lab →"), "launch_the_lab");
  assert.equal(sanitizeSlug("See the record &rarr;"), "see_the_record_rarr");
  assert.equal(sanitizeSlug("  "), "");
  assert.equal(sanitizeSlug(null), "");
  assert.ok(sanitizeSlug("a".repeat(100)).length <= 40);
  assert.equal(deviceOf(359), "mobile");
  assert.equal(deviceOf(767), "mobile");
  assert.equal(deviceOf(768), "desktop");
  assert.equal(deviceOf(undefined), "desktop");
  assert.equal(deviceOf(0), "desktop");
  assert.equal(entryRouteOf("/proof"), "proof");
  assert.equal(entryRouteOf("/proof/paper/x"), "proof");
  assert.equal(entryRouteOf("/lab"), "lab");
  assert.equal(entryRouteOf("/perp/PERP_BTC_USDC"), "perp");
  assert.equal(entryRouteOf("/spot"), "spot");
  assert.equal(entryRouteOf("/token/0xabc"), "spot");
  assert.equal(entryRouteOf("/labs"), null);
  assert.equal(entryRouteOf("/feed"), null);
  assert.equal(entryRouteOf(""), null);
  const self = "trade.nexustradinglabs.com";
  assert.equal(sourceOf({ srcParam: "Newsletter 7", referrer: "https://x.com/", selfHost: self }), "newsletter_7", "an explicit ?src= wins");
  assert.equal(sourceOf({ referrer: "", selfHost: self }), "direct");
  assert.equal(sourceOf({ referrer: "not a url", selfHost: self }), "direct");
  assert.equal(sourceOf({ referrer: "https://nexustradinglabs.com/", selfHost: self }), "landing");
  assert.equal(sourceOf({ referrer: "https://t.co/abc", selfHost: self }), "x");
  assert.equal(sourceOf({ referrer: "https://twitter.com/", selfHost: self }), "x");
  assert.equal(sourceOf({ referrer: "https://trade.nexustradinglabs.com/lab", selfHost: self }), "internal");
  assert.equal(sourceOf({ referrer: "https://t.me/x", selfHost: self }), "telegram");
  assert.equal(sourceOf({ referrer: "https://news.example.org/a?b=c", selfHost: self }), "other", "the raw referrer is never kept");
});

test("account status → wallet steps", () => {
  assert.deepEqual(walletStepsFor(0, "0xabc"), []);
  assert.deepEqual(walletStepsFor(-1, "0xabc"), []);
  assert.deepEqual(walletStepsFor(1, "0xabc"), ["wallet_connected"]);
  assert.deepEqual(walletStepsFor(3, "0xabc"), ["wallet_connected"]);
  assert.deepEqual(walletStepsFor(4, "0xabc"), ["wallet_connected"], "DisabledTrading is connected, not enabled");
  assert.deepEqual(walletStepsFor(5, "0xabc"), ["wallet_connected", "orderly_key_enabled"]);
  assert.deepEqual(walletStepsFor(5, ""), []);
  assert.deepEqual(walletStepsFor(undefined, "0xabc"), []);
});

test("session claim: a step fires once, reloads and re-renders do not", () => {
  let n = 0;
  const init = { newSid: () => `sess${++n}abcdefgh`, srcNow: () => "x" };
  const a = claimStep(null, "app_entry", init);
  assert.equal(a.fresh, true);
  assert.equal(a.sid, "sess1abcdefgh");
  assert.equal(a.src, "x");
  const b = claimStep(a.next, "app_entry", init);
  assert.equal(b.fresh, false, "same session, same step");
  assert.equal(b.sid, a.sid);
  const c = claimStep(b.next, "wallet_connected", init);
  assert.equal(c.fresh, true, "another step is its own claim");
  assert.equal(c.sid, a.sid, "one session id across steps");
  assert.equal(n, 1, "the session was built once");
  const d = claimStep("{not json", "app_entry", init);
  assert.equal(d.fresh, true, "a damaged blob starts a new session");
  assert.equal(n, 2);
  assert.equal(parseSession(JSON.stringify({ sid: "short", seen: [] })), null);
  assert.equal(parseSession(JSON.stringify({ sid: SID, seen: "x" })), null);
});

test("validation: allowed fields only, each step's own tag", () => {
  assert.deepEqual(validateEvent(ev("wallet_connected", { wallet: "0xabc", ip: "1.2.3.4" })), { ok: true, event: ev("wallet_connected") });
  assert.deepEqual(validateEvent(ev("landing_cta_click", { cta: "launch_the_lab", dest: "/lab", extra: 1 })).event, ev("landing_cta_click", { cta: "launch_the_lab", dest: "/lab" }));
  assert.equal(validateEvent(ev("landing_cta_click")).error, "bad_cta");
  assert.equal(validateEvent(ev("landing_cta_click", { cta: "Has Space" })).error, "bad_cta");
  assert.equal(validateEvent(ev("landing_cta_click", { cta: "ok", dest: "https://evil.example/x" })).error, "bad_dest");
  assert.equal(validateEvent(ev("landing_cta_click", { cta: "ok", dest: "/" + "a".repeat(80) })).error, "bad_dest");
  assert.equal(validateEvent(ev("app_entry")).error, "bad_route");
  assert.equal(validateEvent(ev("app_entry", { route: "admin" })).error, "bad_route");
  assert.equal(validateEvent(ev("app_entry", { route: "perp", src: "x y" })).error, "bad_src");
  assert.deepEqual(validateEvent(ev("app_entry", { route: "perp", src: "x" })).event, ev("app_entry", { route: "perp", src: "x" }));
  assert.equal(validateEvent(ev("first_order_submitted")).error, "bad_surface");
  assert.equal(validateEvent(ev("first_order_submitted", { surface: "perp", size: 5000 })).event.size, undefined, "order details are dropped");
  for (const surface of ["perp", "spot", "agent_live"]) assert.equal(validateEvent(ev("first_order_submitted", { surface })).ok, true);
  assert.equal(validateEvent({ ...ev("app_entry", { route: "lab" }), step: "nope" }).error, "bad_step");
  assert.equal(validateEvent({ ...ev("wallet_connected"), device: "tablet" }).error, "bad_device");
  assert.equal(validateEvent({ ...ev("wallet_connected"), sid: "short" }).error, "bad_sid");
  assert.equal(validateEvent({ ...ev("wallet_connected"), sid: "0x" + "a".repeat(40) + "!" }).error, "bad_sid");
  for (const junk of [null, undefined, 5, "x", [], [ev("wallet_connected")]]) assert.equal(validateEvent(junk).ok, false);
});

test("server-side dedupe key + seen set", () => {
  assert.equal(dedupeKey(ev("wallet_connected")), `${SID}|wallet_connected`);
  assert.notEqual(dedupeKey(ev("landing_cta_click", { cta: "a" })), dedupeKey(ev("landing_cta_click", { cta: "b" })), "one session, two different CTAs = two clicks");
  const seen = makeSeenSet(3);
  assert.equal(seen.claim("a"), true);
  assert.equal(seen.claim("a"), false);
  seen.claim("b"); seen.claim("c");
  assert.equal(seen.claim("d"), true, "full: forgets, never blocks");
  assert.equal(seen.size, 1);
});

test("rollup: counts per step and device, tags per step", () => {
  let d = emptyDay();
  d = applyEvent(d, ev("landing_cta_click", { cta: "launch_the_lab", dest: "/lab" }));
  d = applyEvent(d, ev("landing_cta_click", { cta: "launch_the_lab", dest: "/lab" }));
  d = applyEvent(d, { ...ev("app_entry", { route: "perp" }), device: "desktop" });
  d = applyEvent(d, ev("app_entry", { route: "lab", src: "landing" }));
  d = applyEvent(d, ev("first_order_submitted", { surface: "spot" }));
  assert.deepEqual(d.steps.landing_cta_click, { mobile: 2, desktop: 0 });
  assert.deepEqual(d.steps.app_entry, { mobile: 1, desktop: 1 });
  assert.deepEqual(d.steps.first_order_submitted, { mobile: 1, desktop: 0 });
  assert.deepEqual(d.ctas, { launch_the_lab: 2 });
  assert.deepEqual(d.dests, { "/lab": 2 });
  assert.deepEqual(d.routes, { perp: 1, lab: 1 });
  assert.deepEqual(d.srcs, { direct: 1, landing: 1 });
  assert.deepEqual(d.surfaces, { spot: 1 });
  assert.deepEqual(emptyDay().steps.app_entry, { mobile: 0, desktop: 0 }, "applyEvent never mutates its input");
});

test("rollup: tag maps are capped, and a tag named like an Object method is just a tag", () => {
  let d = emptyDay();
  for (let i = 0; i < FUNNEL_MAP_MAX_KEYS + 10; i++) d = applyEvent(d, ev("landing_cta_click", { cta: `cta_${i}` }));
  assert.equal(Object.keys(d.ctas).length, FUNNEL_MAP_MAX_KEYS + 1);
  assert.equal(d.ctas.other, 10);
  let e = emptyDay();
  e = applyEvent(e, ev("landing_cta_click", { cta: "constructor" }));
  e = applyEvent(e, ev("landing_cta_click", { cta: "constructor" }));
  assert.equal(e.ctas.constructor, 2);
});

test("stored day: round trip; foreign or damaged data is refused, never rewritten", () => {
  let d = emptyDay();
  d = applyEvent(d, ev("app_entry", { route: "proof", src: "x" }));
  assert.deepEqual(parseDay(JSON.stringify(d)), d);
  assert.equal(parseDay("{oops"), null);
  assert.equal(parseDay(JSON.stringify({ v: 2, steps: {} })), null);
  assert.equal(parseDay(JSON.stringify([1])), null);
  assert.equal(parseDay("null"), null);
  const dirty = parseDay(JSON.stringify({ v: 1, steps: { app_entry: { mobile: -3, desktop: "9" }, bogus: { mobile: 5 } }, ctas: { ok: 2, bad: -1, worse: "x" } }));
  assert.deepEqual(dirty.steps.app_entry, { mobile: 0, desktop: 0 });
  assert.equal(dirty.steps.bogus, undefined);
  assert.deepEqual(dirty.ctas, { ok: 2 });
});

test("days: clamp and range", () => {
  assert.equal(clampDays(undefined), 14);
  assert.equal(clampDays(null), 14);
  assert.equal(clampDays("abc"), 14);
  assert.equal(clampDays("0"), 14);
  assert.equal(clampDays("-5"), 14);
  assert.equal(clampDays("7"), 7);
  assert.equal(clampDays("7.9"), 7);
  assert.equal(clampDays("500"), 90);
  const now = Date.parse("2026-12-19T06:00:00Z");
  assert.equal(dayOf(now), "2026-12-19");
  assert.deepEqual(dayRange(now, 3), ["2026-12-17", "2026-12-18", "2026-12-19"]);
  assert.deepEqual(dayRange(Date.parse("2027-01-01T00:30:00Z"), 2), ["2026-12-31", "2027-01-01"], "UTC days across a year end");
});

test("report: totals, hops, mobile vs desktop, visit→first order, partial reads", () => {
  const day = (events) => events.reduce((d, e) => applyEvent(d, e), emptyDay());
  const d1 = day([
    ...Array.from({ length: 10 }, () => ev("app_entry", { route: "perp", src: "landing" })),
    ...Array.from({ length: 4 }, () => ({ ...ev("app_entry", { route: "lab" }), device: "desktop" })),
    ...Array.from({ length: 5 }, () => ev("wallet_connected")),
    ...Array.from({ length: 2 }, () => ({ ...ev("wallet_connected"), device: "desktop" })),
    ev("orderly_key_enabled"),
    ev("first_order_submitted", { surface: "perp" }),
    ev("landing_cta_click", { cta: "launch_the_lab", dest: "/lab" }),
  ]);
  const d2 = day([ev("app_entry", { route: "spot" }), { ...ev("first_order_submitted", { surface: "spot" }), device: "desktop" }]);
  const rep = buildReport([
    { day: "2026-12-17", record: null },
    { day: "2026-12-18", record: d1 },
    { day: "2026-12-19", record: d2 },
  ]);
  assert.equal(rep.days, 3);
  assert.equal(rep.from, "2026-12-17");
  assert.equal(rep.to, "2026-12-19");
  assert.deepEqual(rep.totals.app_entry, { mobile: 11, desktop: 4, all: 15 });
  assert.deepEqual(rep.totals.wallet_connected, { mobile: 5, desktop: 2, all: 7 });
  const hop = (c, to) => c.hops.find((h) => h.to === to);
  assert.deepEqual(hop(rep.conversion.all, "wallet_connected"), { from: "app_entry", to: "wallet_connected", fromCount: 15, toCount: 7, rate: 0.4667 });
  assert.equal(hop(rep.conversion.mobile, "wallet_connected").rate, 0.4545, "5 of 11");
  assert.equal(hop(rep.conversion.desktop, "wallet_connected").rate, 0.5, "2 of 4");
  assert.equal(hop(rep.conversion.all, "app_entry").rate, 15, "landing→app is a ratio of counts and can pass 1");
  assert.deepEqual(rep.conversion.all.visitToFirstOrder, { from: "app_entry", to: "first_order_submitted", fromCount: 15, toCount: 2, rate: 0.1333 });
  assert.equal(hop(rep.conversion.all, "orderly_key_enabled").rate, 0.1429);
  assert.equal(rep.conversion.desktop.visitToFirstOrder.toCount, 1);
  assert.deepEqual(rep.breakdown.ctas, { launch_the_lab: 1 });
  assert.deepEqual(rep.breakdown.routes, { perp: 10, lab: 4, spot: 1 });
  assert.deepEqual(rep.breakdown.surfaces, { perp: 1, spot: 1 });
  assert.equal(rep.partial, false);
  assert.equal(rep.daily[0].steps, null, "a day with no events is zeros, not an error");
  const partial = buildReport([{ day: "2026-12-18", record: undefined }, { day: "2026-12-19", record: d2 }]);
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.unreadDays, ["2026-12-18"]);
  const none = buildReport([{ day: "2026-12-19", record: null }]);
  assert.equal(none.conversion.all.visitToFirstOrder.rate, null, "nothing to divide: null, never 0 or NaN");
  assert.equal(JSON.stringify(none).includes("NaN"), false);
});
