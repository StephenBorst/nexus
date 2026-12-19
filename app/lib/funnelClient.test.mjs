import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createTracker, newFunnelId, FUNNEL_URL } from "./funnelClient.mjs";
import { validateEvent } from "./funnel.mjs";

const store = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; };
function env(over = {}) {
  const beacons = []; const fetches = [];
  return {
    beacons, fetches,
    local: store(), session: store(), crypto: webcrypto,
    nav: { sendBeacon: (url, blob) => { beacons.push({ url, blob }); return true; } },
    BlobCtor: class { constructor(parts, opts) { this.text = parts.join(""); this.type = opts.type; } },
    fetchFn: (url, init) => { fetches.push({ url, init }); return Promise.resolve({}); },
    search: "", referrer: "", width: 1280,
    ...over,
  };
}
const sent = (e) => JSON.parse(e.beacons[0].blob.text);

test("an app_entry beacon: step, id, viewport, route and source, nothing else; and it passes the server's validation", () => {
  const e = env({ search: "?src=landing&utm=zz", width: 360 });
  const track = createTracker(e);
  assert.equal(track("app_entry", "proof"), true);
  assert.equal(e.beacons[0].url, FUNNEL_URL);
  assert.equal(e.beacons[0].blob.type, "text/plain");
  const body = sent(e);
  assert.deepEqual(Object.keys(body).sort(), ["detail", "id", "src", "step", "vp"]);
  assert.equal(body.vp, "m"); assert.equal(body.src, "landing");
  assert.equal(validateEvent(body).ok, true);
});

test("each (step, detail) fires once per session, so a reload or a re-render can't inflate", () => {
  const e = env(); const track = createTracker(e);
  assert.equal(track("wallet_connected"), true);
  for (let i = 0; i < 4; i++) assert.equal(track("wallet_connected"), false);
  assert.equal(track("app_entry", "lab"), true);
  assert.equal(track("app_entry", "perp"), true, "another route is another event");
  assert.equal(track("app_entry", "lab"), false);
  assert.equal(e.beacons.length, 3);
  // a new session on the same browser keeps the id
  const e2 = env({ local: e.local }); createTracker(e2)("wallet_connected");
  assert.equal(JSON.parse(e2.beacons[0].blob.text).id, JSON.parse(e.beacons[0].blob.text).id);
});

test("the funnel id is random hex, kept in this browser", () => {
  assert.match(newFunnelId(webcrypto), /^[a-f0-9]{24}$/);
  assert.notEqual(newFunnelId(webcrypto), newFunnelId(webcrypto));
  const e = env(); createTracker(e)("wallet_connected");
  assert.match(e.local.m.get("nx_fid"), /^[a-f0-9]{24}$/);
});

test("Do Not Track and Global Privacy Control send nothing", () => {
  for (const nav of [{ doNotTrack: "1", sendBeacon: () => true }, { globalPrivacyControl: true, sendBeacon: () => true }]) {
    const e = env({ nav }); assert.equal(createTracker(e)("app_entry", "lab"), false);
    assert.equal(e.local.m.size, 0, "not even an id is stored");
  }
});

test("sendBeacon refusing falls back to fetch keepalive; every failure is swallowed", async () => {
  const e = env({ nav: { sendBeacon: () => false } });
  assert.equal(createTracker(e)("wallet_connected"), true);
  assert.equal(e.fetches.length, 1); assert.equal(e.fetches[0].init.keepalive, true);
  // a rejecting fetch, a throwing fetch, a throwing beacon, blocked storage: none of them throws
  const rej = env({ nav: {}, fetchFn: () => Promise.reject(new Error("net")) });
  assert.doesNotThrow(() => createTracker(rej)("wallet_connected"));
  await new Promise((r) => setTimeout(r, 5));
  const thr = env({ nav: { sendBeacon: () => { throw new Error("boom"); } }, fetchFn: () => { throw new Error("boom"); } });
  assert.equal(createTracker(thr)("wallet_connected"), false);
  const blocked = env({ local: { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } } });
  assert.equal(createTracker(blocked)("wallet_connected"), false);
  assert.equal(blocked.beacons.length, 0);
});

test("claim_share_click: a bare beacon the server accepts, once per session", () => {
  const e = env({ width: 360 });
  const track = createTracker(e);
  assert.equal(track("claim_share_click"), true);
  assert.equal(track("claim_share_click"), false);
  const body = sent(e);
  assert.deepEqual(Object.keys(body).sort(), ["id", "step", "vp"]);
  assert.equal(validateEvent(body).ok, true);
});
