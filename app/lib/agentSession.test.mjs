// Auth v2 PR 4a: the agent's buttons on a 24h trading session (app/lib/agentSession.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";
import {
  readStoredSession, getTradingSession, clearStoredSession, sessionStoreKey, SESSION_REUSE_MARGIN_MS,
  sendAgentAuthed, sessionRefused, sessionsOff, activationIsLive, configIsLive, endAllSessions,
  sessionStatusLine, SESSION_ENDED_LINE, sendAgentLive, challengeAsked, keyMissing, LIVE_CONFIRM_ACTIONS,
} from "./agentSession.mjs";
import { verifyTradingSession, TRADING_SESSION_MAX_MS } from "./tradingSession.mjs";
import { agentOwnerRefusal } from "../../workers/nexus-lab-api/agentAuth.mjs";
import { verifyMessage } from "ethers";

const W = Wallet.createRandom();
const ADDR = W.address.toLowerCase();
const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);

function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const signer = () => {
  const calls = [];
  return { calls, sign: async (message) => { calls.push(message); return W.signMessage(message); } };
};

test("a session is signed once, stored for the wallet, and reused until 10 min before it expires", async () => {
  const store = memStore(); const s = signer();
  const a = await getTradingSession(ADDR, { store, sign: s.sign, now: T0 });
  assert.equal(s.calls.length, 1);
  assert.equal(a.expires - a.issued, TRADING_SESSION_MAX_MS, "24 hours");
  const b = await getTradingSession(ADDR, { store, sign: s.sign, now: T0 + 3 * 3600e3 });
  assert.equal(s.calls.length, 1, "reused: no second signature in the day");
  assert.equal(b.session, a.session);
  const late = a.expires - SESSION_REUSE_MARGIN_MS;
  const c = await getTradingSession(ADDR, { store, sign: s.sign, now: late });
  assert.equal(s.calls.length, 2, "near expiry: signs a fresh one");
  assert.notEqual(c.session, a.session);
});

test("the stored session is the one the server verifies (same message, same wallet)", async () => {
  const store = memStore(); const s = signer();
  const auth = await getTradingSession(ADDR, { store, sign: s.sign, now: T0 });
  const v = verifyTradingSession({ address: ADDR, auth, now: T0 + 60e3, recover: (m, sig) => verifyMessage(m, sig) });
  assert.equal(v.ok, true, JSON.stringify(v));
  // And the worker's own owner check takes it with sessions on.
  const env = { AUTH_V2_KEYS: "true", NEXUS_AGENT: { get: async () => null } };
  assert.equal(await agentOwnerRefusal(env, ADDR, { session: auth }, { now: T0 + 60e3, recover: () => null }), null);
});

test("another wallet's or a broken stored record is never used", async () => {
  const store = memStore();
  store.setItem(sessionStoreKey(ADDR), JSON.stringify({ wallet: "0x" + "1".repeat(40), session: "a".repeat(32), issued: T0, expires: T0 + 86400e3, sig: "0x00" }));
  assert.equal(readStoredSession(store, ADDR, T0), null, "wrong wallet");
  store.setItem(sessionStoreKey(ADDR), "{not json");
  assert.equal(readStoredSession(store, ADDR, T0), null, "corrupt");
  store.setItem(sessionStoreKey(ADDR), JSON.stringify({ wallet: ADDR, session: "a".repeat(32), issued: T0, expires: "soon", sig: "0x00" }));
  assert.equal(readStoredSession(store, ADDR, T0), null, "bad numbers");
  assert.equal(readStoredSession(null, ADDR, T0), null, "no storage");
  clearStoredSession(store, ADDR);
  assert.equal(store.getItem(sessionStoreKey(ADDR)), null);
});

test("storage that throws still signs (and just signs again next time)", async () => {
  const s = signer();
  const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  const a = await getTradingSession(ADDR, { store: bad, sign: s.sign, now: T0 });
  assert.ok(a.sig);
  clearStoredSession(bad, ADDR); // never throws
});

function harness(replies) {
  const sent = []; let cleared = 0; let fresh = 0; let sigs = 0;
  return {
    sent, get cleared() { return cleared; }, get fresh() { return fresh; }, get sigs() { return sigs; },
    o: (live) => ({
      live,
      session: async (opts) => { if (opts?.fresh) fresh++; return { session: `s${fresh}` }; },
      walletSig: async () => { sigs++; return "0xsig"; },
      clear: () => { cleared++; },
      send: async (auth) => { sent.push(auth); return replies.shift() || { ok: true, status: 200, data: {} }; },
    }),
  };
}

test("non-live actions send ONLY a session, never walletSig beside it", async () => {
  const h = harness([]);
  const r = await sendAgentAuthed(h.o(false));
  assert.equal(r.ok, true);
  assert.deepEqual(h.sent, [{ session: { session: "s0" } }]);
  assert.equal(h.sigs, 0, "the permanent signature isn't asked for");
});

test("live actions send ONLY walletSig", async () => {
  const h = harness([]);
  await sendAgentAuthed(h.o(true));
  assert.deepEqual(h.sent, [{ walletSig: "0xsig" }]);
});

test("a refused session (expired / ended) is cleared and re-signed ONCE, never a loop", async () => {
  const refused = { ok: false, status: 401, data: { error: "session_required", reason: "ended" } };
  const h = harness([refused, refused]);
  const r = await sendAgentAuthed(h.o(false));
  assert.equal(h.sent.length, 2, "one retry only");
  assert.equal(h.cleared, 1);
  assert.equal(h.fresh, 1);
  assert.deepEqual(h.sent[1], { session: { session: "s1" } });
  assert.equal(sessionRefused(r), true, "the second refusal reaches the screen");
});

test("sessions switched off on the server (a rollback) = falls back to walletSig", async () => {
  const off = { ok: false, status: 400, data: { error: "v2_keys_off" } };
  const h = harness([off]);
  const r = await sendAgentAuthed(h.o(false));
  assert.equal(r.ok, true);
  assert.deepEqual(h.sent, [{ session: { session: "s0" } }, { walletSig: "0xsig" }]);
  assert.equal(sessionsOff(off), true);
});

test("any other refusal (a real 4xx, no answer) is returned as is, nothing re-sent", async () => {
  for (const reply of [{ ok: false, status: 409, data: { error: "kill_pending" } }, { ok: false, status: 0, unknown: true, data: null }]) {
    const h = harness([reply]);
    const r = await sendAgentAuthed(h.o(false));
    assert.equal(h.sent.length, 1);
    assert.equal(r, reply);
  }
});

test("which actions stay on walletSig in 4a", () => {
  assert.equal(activationIsLive({ mode: "PAPER" }), false);
  assert.equal(activationIsLive({ mode: "ASSISTED" }), true, "v1 stores the browser's key for ASSISTED / AUTONOMOUS");
  assert.equal(activationIsLive({ mode: "AUTONOMOUS" }), true);
  assert.equal(configIsLive({ mode: "PAPER" }), false);
  assert.equal(configIsLive({ mode: "ASSISTED" }), false, "an assisted config save needs no key and no challenge");
  assert.equal(configIsLive({ mode: "AUTONOMOUS" }), true);
});

test("End all: signs a FRESH session, sends it, stores it only once the server took it", async () => {
  const store = memStore(); const s = signer();
  const old = await getTradingSession(ADDR, { store, sign: s.sign, now: T0 });
  const posted = [];
  const r = await endAllSessions(ADDR, { store, sign: s.sign, now: T0 + 3600e3, post: async (b) => { posted.push(b); return { ok: true, status: 200, data: {} }; } });
  assert.deepEqual(r, { ok: true, line: SESSION_ENDED_LINE });
  assert.equal(posted[0].wallet, ADDR);
  assert.notEqual(posted[0].session.session, old.session, "a new session, so the old one is among those ended");
  assert.equal(posted[0].session.issued, T0 + 3600e3);
  assert.equal(readStoredSession(store, ADDR, T0 + 3600e3).session, posted[0].session.session);

  const r2 = await endAllSessions(ADDR, { store, sign: s.sign, now: T0 + 7200e3, post: async () => ({ ok: false, status: 0, unknown: true, line: "No answer" }) });
  assert.equal(r2.ok, false);
  assert.equal(r2.line, "No answer");
  assert.equal(readStoredSession(store, ADDR, T0 + 7200e3), null, "not confirmed: nothing kept, the next action signs afresh");
});

test("End all: a declined signature sends nothing", async () => {
  let posted = 0;
  await assert.rejects(endAllSessions(ADDR, { store: memStore(), sign: async () => { throw new Error("Signature declined"); }, post: async () => { posted++; return { ok: true }; } }));
  assert.equal(posted, 0);
});

test("the device status line", async () => {
  const store = memStore();
  assert.match(sessionStatusLine(store, null, T0), /Connect your wallet/);
  assert.match(sessionStatusLine(store, ADDR, T0), /No trading session on this device/);
  await getTradingSession(ADDR, { store, sign: signer().sign, now: T0 });
  assert.equal(sessionStatusLine(store, ADDR, T0), "This device holds a trading session until 09:00 UTC tomorrow.");
});

// Pin: the agent screens send the session through agentAuthed with the connected wallet, and never both fields.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AUTHED = {
  "pages/lab/AgentView.tsx": 17,
  "pages/feed/index.tsx": 1,
  "pages/perp/TwapPanel.tsx": 2,
  "pages/lab/Simulate.tsx": 1,
  "pages/arena/index.tsx": 1,
  "pages/lab/CreatorEarnings.tsx": 1,
};
// Going live (4b-3): these calls go through agentLive (session + confirmation), each loaded on demand.
const LIVE = { "pages/lab/AgentView.tsx": 4, "pages/feed/index.tsx": 1 };

test("every agentAuthed call passes the connected wallet and spreads `auth` (never a walletSig beside it)", () => {
  for (const [file, n] of Object.entries(AUTHED)) {
    const src = readFileSync(join(root, file), "utf8");
    const calls = src.match(/agentAuthed\([^,]+,\s*[\w.]+,/g) || [];
    assert.equal(calls.length, n, `${file}: ${calls.length} agentAuthed calls, expected ${n}`);
    for (const c of calls) assert.doesNotMatch(c, /agentAuthed\([^,]+,\s*(null|undefined),/, `${file}: ${c} has no wallet`);
    assert.equal((src.match(/\.\.\.auth\b/g) || []).length, n, `${file}: each call puts its auth fields in the body`);
    assert.equal((src.match(/\.ethereum\b/g) || []).length, file === "pages/arena/index.tsx" ? 1 : 0, `${file} touches window.ethereum`);
  }
  const keys = readFileSync(join(root, "pages/lab/agentKeys.ts"), "utf8");
  assert.match(keys, /signAgentMessage\(address, wallet, \{ injected: injectedSigner\(\), message \}\)/, "the session signs through the connected wallet");
  // No other screen calls agentAuthed (a new one is added above).
  const others = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { if (f.name !== "node_modules") walk(p); continue; }
      if (!/\.(tsx?|mjs)$/.test(f.name) || /\.test\./.test(f.name)) continue;
      const rel = p.slice(root.length + 1);
      if (rel in AUTHED || rel === "pages/lab/agentKeys.ts") continue;
      if (/agentAuthed\(/.test(readFileSync(p, "utf8"))) others.push(rel);
    }
  };
  walk(root);
  assert.deepEqual(others, []);
});

test("the settings card ends sessions through agentKeys, never window.ethereum", () => {
  const card = readFileSync(join(root, "components/TradingSessionsCard.tsx"), "utf8");
  assert.match(card, /endAllAgentSessions\(address, wallet\)/);
  assert.doesNotMatch(card, /\.ethereum\b|signWithInjected/);
  assert.match(readFileSync(join(root, "pages/portfolio/Setting.tsx"), "utf8"), /<TradingSessionsCard \/>/, "mounted on Settings");
});

// ── 4b-3: going live on the session ───────────────────────────────────────────────────────────────────
function liveHarness(replies) {
  const sent = [], log = [];
  let n = 0;
  return {
    sent, log,
    o: {
      session: async (opts = {}) => { log.push(opts.fresh ? "fresh" : "session"); return { s: ++n }; },
      clear: () => log.push("clear"),
      confirm: async () => { log.push("confirm"); return { nonce: "n" + n, v2Sig: "0xc" }; },
      walletSig: async () => { log.push("walletSig"); return "0xold"; },
      send: async (auth) => { sent.push(auth); return replies.shift() || { ok: true, status: 200, data: {} }; },
    },
  };
}
const R = (status, error) => ({ ok: false, status, data: { error } });

test("live: the session alone when the server asks nothing more", async () => {
  const h = liveHarness([{ ok: true, status: 200, data: {} }]);
  const r = await sendAgentLive(h.o);
  assert.equal(r.ok, true);
  assert.deepEqual(h.sent, [{ session: { s: 1 } }]);
  assert.deepEqual(h.log, ["session"], "no confirmation asked, no walletSig");
});

test("live: challenge_required → ONE confirmation, sent beside the same session", async () => {
  const h = liveHarness([R(401, "challenge_required"), { ok: true, status: 200, data: {} }]);
  const r = await sendAgentLive(h.o);
  assert.equal(r.ok, true);
  assert.deepEqual(h.sent, [{ session: { s: 1 } }, { session: { s: 1 }, nonce: "n1", v2Sig: "0xc" }]);
  assert.deepEqual(h.log, ["session", "confirm"]);
  // a second refusal of the confirmation is returned, never another prompt
  const h2 = liveHarness([R(401, "challenge_required"), R(401, "challenge_failed")]);
  assert.equal((await sendAgentLive(h2.o)).data.error, "challenge_failed");
  assert.equal(h2.log.filter((x) => x === "confirm").length, 1);
});

test("live: a refused session is re-signed once (and may then be asked to confirm)", async () => {
  const h = liveHarness([R(401, "session_required"), R(401, "challenge_required"), { ok: true, status: 200, data: {} }]);
  const r = await sendAgentLive(h.o);
  assert.equal(r.ok, true);
  assert.deepEqual(h.log, ["session", "clear", "fresh", "confirm"]);
  assert.deepEqual(h.sent.at(-1), { session: { s: 2 }, nonce: "n2", v2Sig: "0xc" });
});

test("live: sessions off on the server → the old walletSig path; no trading key = returned for the key step", async () => {
  const h = liveHarness([R(400, "v2_keys_off"), { ok: true, status: 200, data: {} }]);
  await sendAgentLive(h.o);
  assert.deepEqual(h.sent[1], { walletSig: "0xold" });
  for (const e of ["key_required", "key_expired"]) {
    const k = liveHarness([R(409, e)]);
    const r = await sendAgentLive(k.o);
    assert.equal(keyMissing(r), true, e);
    assert.equal(k.sent.length, 1, "nothing retried, no walletSig fallback for a missing key");
    assert.deepEqual(k.log, ["session"]);
  }
  assert.equal(keyMissing(R(409, "agent_position_open")), false);
  assert.equal(challengeAsked(R(401, "session_required")), false);
});

test("live: never both proofs in one body", async () => {
  for (const replies of [[R(401, "challenge_required")], [R(400, "v2_keys_off")], [R(401, "session_required"), R(401, "challenge_required")]]) {
    const h = liveHarness(replies);
    await sendAgentLive(h.o);
    for (const b of h.sent) assert.ok(!(b.session && b.walletSig), JSON.stringify(b));
  }
});

test("live confirmations name going live only; KILL is never one and never goes through agentLive", () => {
  assert.deepEqual([...LIVE_CONFIRM_ACTIONS].sort(), ["agent.activate", "agent.config", "agent.mode"]);
  const av = readFileSync(join(root, "pages/lab/AgentView.tsx"), "utf8");
  const i = av.indexOf("/kill`");
  const killCall = av.slice(av.lastIndexOf("agentAuthed(", i), i);
  assert.doesNotMatch(killCall, /agentLive/);
});

test("going live loads on demand: agentLive and the go-live box never ride a first load", () => {
  for (const [file, n] of Object.entries(LIVE)) {
    const src = readFileSync(join(root, file), "utf8");
    const calls = src.match(/\(await import\("(\.\/agentLive|@\/pages\/lab\/agentLive)"\)\)\.agentLive\([^,]+,\s*[\w.]+,\s*"agent\.(activate|config)",/g) || [];
    assert.equal(calls.length, n, `${file}: ${calls.length} on-demand agentLive calls, expected ${n}`);
    assert.doesNotMatch(src, /from "(\.\/agentLive|@\/pages\/lab\/agentLive)"/, `${file} imports agentLive statically`);
  }
  const av = readFileSync(join(root, "pages/lab/AgentView.tsx"), "utf8");
  assert.match(av, /const LiveArmingConfirm = lazy\(\(\) => import\("\.\/LiveArmingConfirm"\)\);/);
  assert.doesNotMatch(av, /from "\.\/LiveArmingConfirm"|tradingKeyClient/);
  // Nothing else imports the box or the key client statically (the Settings row is lazy too).
  const others = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { if (f.name !== "node_modules") walk(p); continue; }
      if (!/\.(tsx?|mjs)$/.test(f.name) || /\.test\./.test(f.name)) continue;
      const rel = p.slice(root.length + 1);
      if (rel === "pages/lab/LiveArmingConfirm.tsx" || rel === "components/TradingKeyRow.tsx") continue;
      if (/from "[^"]*(LiveArmingConfirm|tradingKeyClient|agentLive)"/.test(readFileSync(p, "utf8"))) others.push(rel);
    }
  };
  walk(root);
  assert.deepEqual(others, []);
});
