import { test } from "node:test";
import assert from "node:assert/strict";
import { createMwaTrace, errorText, mwaWhere, traceMwaAdapter, traceText } from "./mwaTrace.mjs";

class Target { h = {}; addEventListener(k, f) { (this.h[k] ??= []).push(f); } fire(k, e = {}) { for (const f of this.h[k] ?? []) f(e); } }
class Socket extends Target { static all = []; constructor(url) { super(); this.url = url; Socket.all.push(this); } }
function page({ active = true, allow = "granted", kept } = {}) {
  Socket.all = [];
  const win = new Target(), store = new Map(kept ? [["nx_mwa_trace_v1", kept]] : []);
  win.document = Object.assign(new Target(), { visibilityState: "visible" });
  win.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  win.navigator = { userActivation: { isActive: active }, permissions: { query: async () => Object.assign(new Target(), { state: allow }) } };
  win.WebSocket = Socket;
  return { win, store };
}
function library() { // shaped like the real one: connect() returns at once, the answer is an event
  const on = {};
  return { connected: false, calls: 0, async connect() { this.calls++; }, async signMessage(m) { return m; }, on: (k, f) => (on[k] ??= new Set()).add(f), off: (k, f) => on[k]?.delete(f), emit: (k, v) => [...(on[k] ?? [])].forEach((f) => f(v)) };
}
const tick = () => new Promise((r) => setTimeout(r));
const steps = (t) => t.log.map((x) => x.step);
const MWA_URL = "ws://localhost:50123/solana-wallet";

test("each place a phone can stop has its own sentence", async () => {
  const { win } = page(), t = createMwaTrace(win), lib = traceMwaAdapter(library(), t);
  const done = lib.connect(); await tick();
  assert.match(mwaWhere(t.log), /wallet app hasn’t opened yet/);
  new win.WebSocket(MWA_URL); assert.match(mwaWhere(t.log), /no wallet app came to the front/);
  win.fire("blur"); new win.WebSocket(MWA_URL); const ws = new win.WebSocket(MWA_URL);
  assert.match(mwaWhere(t.log), /opened but hasn’t answered \(2 tries\)/);
  ws.fire("open"); assert.match(mwaWhere(t.log), /hasn’t finished the handshake/);
  ws.fire("message", { data: { size: 65 } }); assert.match(mwaWhere(t.log), /approval in the wallet/);
  ws.fire("message", { data: { size: 90 } }); assert.match(mwaWhere(t.log), /account or signature hasn’t arrived/);
  lib.emit("connect"); await done; assert.equal(mwaWhere(t.log), "Connected.");
  assert.match(traceText(t.log), /Looking for the wallet’s answer ×2/);
});

test("Chrome's permission, asked or refused, is named", async () => {
  for (const [allow, re] of [["prompt", /Allow connections/], ["denied", /blocking local network/]]) {
    const { win } = page({ allow }), t = createMwaTrace(win);
    void traceMwaAdapter(library(), t).connect(); await tick();
    assert.match(mwaWhere(t.log), re);
  }
});

test("connect settles with the wallet, once, and a failure keeps the whole reason", async () => {
  const { win } = page(), t = createMwaTrace(win), raw = library(); let warmed = 0;
  const lib = traceMwaAdapter(raw, t, () => { warmed++; });
  const a = lib.connect(), b = lib.connect(); await tick();
  assert.deepEqual([raw.calls, warmed], [1, 1], "asked twice, opened once");
  raw.emit("error", { message: "wrapped", error: { cause: { code: "ERROR_SESSION_TIMEOUT", message: "no answer" } } });
  await assert.rejects(a); await assert.rejects(b);
  assert.match(mwaWhere(t.log), /Stopped: wrapped ← ERROR_SESSION_TIMEOUT no answer/);
  void lib.connect(); await tick(); assert.equal(raw.calls, 2, "a new tap starts again");
});

test("a stale tap asks for a new one before the wallet is opened; Cancel opens nothing", async () => {
  const { win } = page({ active: false }), t = createMwaTrace(win), raw = library(); let signed = 0;
  raw.signMessage = async () => { signed++; return "sig"; };
  const lib = traceMwaAdapter(raw, t);
  const first = lib.signMessage("m"); await tick();
  assert.equal(signed, 0); assert.match(mwaWhere(t.log), /your tap/);
  t.waiting.open(); assert.equal(await first, "sig"); assert.equal(t.waiting, null); assert.ok(steps(t).includes("signed"));
  const second = lib.signMessage("m"); await tick(); t.waiting.cancel();
  await assert.rejects(second, /User rejected/); assert.equal(signed, 1);
});

test("a page Android dropped mid-connection says so after the reload; a finished one doesn't", () => {
  const log = (step) => JSON.stringify([{ t: Date.now() - 5000, step: "connect", detail: "", n: 1 }, { t: Date.now() - 4000, step, detail: "", n: 1 }]);
  assert.match(mwaWhere(createMwaTrace(page({ kept: log("left") }).win).log), /page was reloaded/);
  assert.equal(mwaWhere(createMwaTrace(page({ kept: log("connected") }).win).log), "Connected.");
  assert.equal(createMwaTrace(page({ kept: JSON.stringify([{ t: 1, step: "left" }]) }).win).log.length, 0, "an old one is forgotten");
});

test("other sockets are untouched, and nothing signed is ever kept", async () => {
  const { win, store } = page(), t = createMwaTrace(win), raw = library(), lib = traceMwaAdapter(raw, t);
  await lib.signMessage("SECRET-MESSAGE");
  const n = t.log.length; const ws = new win.WebSocket("wss://ws-evm.orderly.org/ws");
  ws.fire("open"); assert.equal(t.log.length, n); assert.ok(ws instanceof Socket);
  assert.doesNotMatch(JSON.stringify([...store.values()]) + traceText(t.log), /SECRET/);
  assert.equal(errorText(null), "");
});
