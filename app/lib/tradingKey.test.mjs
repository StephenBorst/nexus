import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KEY_ACTIONS, KEY_CHAIN_HEX, KEY_CHAIN_ID, DAY, HOUR, keyWarnMs, entriesPauseAt, keyDate, keyRowView,
  keyRefusalLine, switchToKeyChain, registerKey, removeKey, withSession, SOLANA_LINE, SWITCH_DECLINED_LINE,
  SWITCH_FAILED_LINE, KEY_DECLINED_LINE, CONNECT_KEY_LINE, CONFIRM_ACTIONS, confirmAction, keyStepView, KEY_STEP_NEEDED_LINE,
  oldSignatureView, retireOldSignature, OLD_SIG_BANKR_LINE,
} from "./tradingKey.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const ADDR = "0x" + "ab".repeat(20);
const NOW = Date.UTC(2026, 11, 20, 12, 0);

test("warning window = max(3 days, max hold + 1 day)", () => {
  assert.equal(keyWarnMs(null), 3 * DAY);
  assert.equal(keyWarnMs(4), 3 * DAY);
  assert.equal(keyWarnMs(48), 3 * DAY);
  assert.equal(keyWarnMs(72), 4 * DAY);
  assert.equal(keyWarnMs(168), 8 * DAY);
  assert.equal(keyWarnMs("nope"), 3 * DAY);
  assert.equal(entriesPauseAt(NOW, 168), NOW - 168 * HOUR);
  assert.equal(entriesPauseAt(NOW, null), null);
});

test("keyDate prints UTC", () => {
  assert.equal(keyDate(Date.UTC(2027, 0, 12, 9, 5)), "Jan 12, 09:05 UTC");
});

test("row: no wallet, Solana, off, unread, none", () => {
  assert.equal(keyRowView({ address: null, status: null }).line, CONNECT_KEY_LINE);
  const sol = keyRowView({ address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", status: { active: true } });
  assert.equal(sol.state, "solana");
  assert.equal(sol.line, SOLANA_LINE);
  assert.deepEqual(sol.actions, []); // a note, never a dead button
  assert.equal(keyRowView({ address: ADDR, status: null, off: true }).state, "off");
  assert.equal(keyRowView({ address: ADDR, status: null }).state, "unread");
  const none = keyRowView({ address: ADDR, status: { active: false }, now: NOW });
  assert.equal(none.state, "none");
  assert.deepEqual(none.actions, ["register"]);
});

test("row: active, then the warning with BOTH dates from max(3d, hold + 1d)", () => {
  const exp = NOW + 20 * DAY;
  const status = { active: true, expiresAt: exp, orderlyKey: "ed25519:abcdefghijk" };
  const calm = keyRowView({ address: ADDR, status, hold: { maxHoldHours: 168 }, now: NOW });
  assert.equal(calm.state, "active");
  assert.equal(calm.warn, null);
  assert.deepEqual(calm.actions, ["rotate", "remove"]);
  // 168h hold → warn from 8 days out.
  const at8 = keyRowView({ address: ADDR, status, hold: { maxHoldHours: 168 }, now: exp - 8 * DAY });
  assert.equal(at8.state, "expiring");
  assert.ok(at8.warn.includes(`New entries pause ${keyDate(exp - 168 * HOUR)}`));
  assert.ok(at8.warn.includes(`key expires ${keyDate(exp)}`));
  assert.equal(keyRowView({ address: ADDR, status, hold: { maxHoldHours: 168 }, now: exp - 8 * DAY - 1 }).warn, null);
  // 4h hold → the 3-day floor.
  assert.equal(keyRowView({ address: ADDR, status, hold: { maxHoldHours: 4 }, now: exp - 3 * DAY - 1 }).warn, null);
  assert.ok(keyRowView({ address: ADDR, status, hold: { maxHoldHours: 4 }, now: exp - 3 * DAY }).warn.includes("New entries pause"));
  // Past the pause.
  assert.match(keyRowView({ address: ADDR, status, hold: { maxHoldHours: 168 }, now: exp - 2 * DAY }).warn, /New entries are paused/);
  // Hold unread: says so, never a made-up pause date.
  const u = keyRowView({ address: ADDR, status, hold: { unread: true }, now: exp - DAY });
  assert.match(u.warn, /Couldn’t read your agent’s max hold/);
  assert.doesNotMatch(u.warn, /pause [A-Z][a-z]{2} \d/);
  // Expired.
  assert.equal(keyRowView({ address: ADDR, status: { expired: true, expiresAt: NOW - 1 }, now: NOW }).state, "expired");
});

test("refusals read in plain words", () => {
  assert.match(keyRefusalLine({ data: { error: "agent_position_open" } }), /live position/);
  assert.match(keyRefusalLine({ data: { error: "twap_active" } }), /TWAP/);
  assert.match(keyRefusalLine({ data: { error: "orderly_refused", message: "bad" } }), /Orderly refused the key: bad/);
  assert.equal(keyRefusalLine({ data: null, line: "hint" }), "hint");
});

function fakeProvider({ chain = "0x1", switchErr = null, addErr = null, stay = false, typedErr = null } = {}) {
  const calls = [];
  let cur = chain;
  return {
    calls,
    request: async ({ method, params }) => {
      calls.push(method);
      if (method === "eth_chainId") return cur;
      if (method === "eth_accounts") return [ADDR];
      if (method === "wallet_switchEthereumChain") { if (switchErr) throw switchErr; if (!stay) cur = KEY_CHAIN_HEX; return null; }
      if (method === "wallet_addEthereumChain") { if (addErr) throw addErr; cur = KEY_CHAIN_HEX; return null; }
      if (method === "eth_signTypedData_v4") {
        if (typedErr) throw typedErr;
        assert.equal(cur, KEY_CHAIN_HEX, "typed data is signed only once the wallet is on Arbitrum");
        assert.equal(params[0], ADDR);
        assert.equal(JSON.parse(params[1]).domain.chainId, KEY_CHAIN_ID);
        return "0x" + "11".repeat(65);
      }
      throw new Error("unexpected " + method);
    },
  };
}

test("switch to Arbitrum: already there, switched, added (4902), declined, stayed put", async () => {
  assert.deepEqual(await switchToKeyChain(fakeProvider({ chain: KEY_CHAIN_HEX })), { switched: false });
  const p = fakeProvider();
  assert.deepEqual(await switchToKeyChain(p), { switched: true });
  const add = fakeProvider({ switchErr: Object.assign(new Error("Unrecognized chain"), { code: 4902 }) });
  await switchToKeyChain(add);
  assert.ok(add.calls.includes("wallet_addEthereumChain"));
  await assert.rejects(switchToKeyChain(fakeProvider({ switchErr: Object.assign(new Error("User rejected"), { code: 4001 }) })), { message: SWITCH_DECLINED_LINE });
  await assert.rejects(switchToKeyChain(fakeProvider({ stay: true })), { message: SWITCH_FAILED_LINE });
});

const TYPED = { primaryType: "AddOrderlyKey", domain: { chainId: KEY_CHAIN_ID }, types: {}, message: {} };

function server(overrides = {}) {
  const log = [];
  return {
    log,
    get: async (path) => { log.push(["get", path]); return { ok: true, status: 200, data: { challenge: "nexus:v2\n" + path, nonce: "n1" } }; },
    post: async (path, body) => {
      log.push(["post", path, body]);
      if (overrides[path]) return overrides[path](body);
      if (path === "/v2/key/begin") return { ok: true, status: 200, data: { pendingId: "p1", typedData: TYPED } };
      if (path === "/v2/key/complete") return { ok: true, status: 200, data: { ok: true, expiresAt: NOW + 30 * DAY, rotated: false, retiredStillLive: [] } };
      if (path === "/v2/key/remove") return { ok: true, status: 200, data: { ok: true, status: "removed" } };
      return { ok: false, status: 404, data: null };
    },
  };
}

test("register: session → begin → switch → typed sig → THEN the key.register challenge → complete", async () => {
  const p = fakeProvider();
  const s = server();
  const signed = [];
  const r = await registerKey(ADDR, {
    provider: p, walletAddress: ADDR, ...s,
    session: async () => ({ s: 1 }), clear: () => {},
    signMessage: async (m) => { signed.push(m); return "0xsig"; },
  });
  assert.equal(r.ok, true);
  assert.match(r.line, /Key registered: active until/);
  assert.deepEqual(s.log.map((x) => x[1]), ["/v2/key/begin", `/auth/challenge?wallet=${ADDR}&action=key.register`, "/v2/key/complete"]);
  const order = p.calls.filter((m) => m !== "eth_accounts" && m !== "eth_chainId");
  assert.deepEqual(order, ["wallet_switchEthereumChain", "eth_signTypedData_v4"]);
  const complete = s.log[2][2];
  assert.deepEqual(Object.keys(complete).sort(), ["eip712Sig", "nonce", "pendingId", "session", "v2Sig", "wallet"]);
  assert.equal(signed.length, 1);
});

test("register: a declined typed signature stops before the challenge; a refusal is worded", async () => {
  const s = server();
  await assert.rejects(registerKey(ADDR, {
    provider: fakeProvider({ typedErr: { code: 4001, message: "User rejected" } }), walletAddress: ADDR, ...s,
    session: async () => ({}), signMessage: async () => "0x1",
  }), { message: KEY_DECLINED_LINE });
  assert.equal(s.log.some((x) => x[0] === "get"), false);
  const s2 = server({ "/v2/key/complete": () => ({ ok: false, status: 502, data: { error: "orderly_refused", message: "nope" } }) });
  const r = await registerKey(ADDR, { provider: fakeProvider(), walletAddress: ADDR, ...s2, session: async () => ({}), signMessage: async () => "0x1" });
  assert.equal(r.ok, false);
  assert.match(r.line, /Orderly refused the key: nope/);
});

test("register refuses a Solana / provider-less wallet before any request", async () => {
  const s = server();
  await assert.rejects(registerKey("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", { provider: fakeProvider(), ...s, session: async () => ({}) }), { message: SOLANA_LINE });
  await assert.rejects(registerKey(ADDR, { provider: null, ...s, session: async () => ({}) }), { message: SOLANA_LINE });
  assert.equal(s.log.length, 0);
});

test("remove: key.remove challenge, refusal while a position is open", async () => {
  const s = server();
  const r = await removeKey(ADDR, { provider: fakeProvider(), walletAddress: ADDR, ...s, session: async () => ({}), signMessage: async () => "0x1" });
  assert.equal(r.ok, true);
  assert.equal(s.log[0][1], `/auth/challenge?wallet=${ADDR}&action=key.remove`);
  const s2 = server({ "/v2/key/remove": () => ({ ok: false, status: 409, data: { error: "agent_position_open" } }) });
  const r2 = await removeKey(ADDR, { provider: fakeProvider(), walletAddress: ADDR, ...s2, session: async () => ({}), signMessage: async () => "0x1" });
  assert.equal(r2.ok, false);
  assert.match(r2.line, /live position/);
});

test("session refused once = one fresh re-sign", async () => {
  const seen = [];
  let n = 0;
  const res = await withSession({
    session: async (o) => { seen.push(o.fresh); return { n: ++n }; }, clear: () => seen.push("clear"),
  }, async (sess) => sess.n === 1 ? { ok: false, status: 401, data: { error: "session_required" } } : { ok: true, status: 200 });
  assert.equal(res.ok, true);
  assert.deepEqual(seen, [false, "clear", true]);
});

test("go-live key step (4b-3): set-up offered for none / expired, re-read for unread, ok only when active", () => {
  assert.equal(keyStepView(null).reading, true);
  assert.equal(keyStepView(null).ok, false);
  const none = keyStepView(keyRowView({ address: ADDR, status: { active: false }, now: NOW }));
  assert.deepEqual([none.ok, none.register, none.line], [false, true, KEY_STEP_NEEDED_LINE]);
  const expired = keyStepView(keyRowView({ address: ADDR, status: { expired: true, expiresAt: NOW - DAY }, now: NOW }));
  assert.equal(expired.register, true);
  assert.match(expired.line, /expired Dec 19.*30 days/);
  const unread = keyStepView(keyRowView({ address: ADDR, status: null, now: NOW }));
  assert.deepEqual([unread.ok, unread.retry, unread.register], [false, true, false]);
  const active = keyStepView(keyRowView({ address: ADDR, status: { active: true, expiresAt: NOW + 20 * DAY, orderlyKey: "ed25519:abcdefghij" }, now: NOW }));
  assert.equal(active.ok, true);
  assert.match(active.line, /active until/);
  const soon = keyStepView(keyRowView({ address: ADDR, status: { active: true, expiresAt: NOW + DAY, orderlyKey: "ed25519:abcdefghij" }, now: NOW }));
  assert.equal(soon.ok, true, "an expiring key still goes live");
  assert.match(soon.line, /Rotate/);
  assert.equal(keyStepView(keyRowView({ address: ADDR, status: null, now: NOW, off: true })).ok, false, "sessions off = nothing goes live (4c: no old path left)");
  const sol = keyStepView(keyRowView({ address: "So1ana1111111111111111111111111111111111111", status: null, now: NOW }));
  assert.deepEqual([sol.ok, sol.register, sol.line], [false, false, SOLANA_LINE]);
  assert.equal(keyStepView(keyRowView({ address: null, status: null, now: NOW })).ok, false);
});

test("Remove refused while a live agent is on (4b-3), or when the server couldn't check, reads in plain words", () => {
  assert.match(keyRefusalLine({ data: { error: "agent_live" } }), /live agent is on/);
  assert.match(keyRefusalLine({ data: { error: "key_use_unread" } }), /Nothing was removed/);
});

test("confirmation: key actions + going live only; KILL is never confirmed", async () => {
  assert.deepEqual([...CONFIRM_ACTIONS].sort(), ["agent.activate", "agent.config", "agent.mode", "key.register", "key.remove", "key.retire-old"]);
  const asked = [];
  const deps = { address: ADDR, get: async (p) => { asked.push(p); return { ok: true, data: { challenge: "c", nonce: "n1" } }; }, signMessage: async () => "0xsig" };
  assert.deepEqual(await confirmAction({ ...deps, action: "agent.activate" }), { nonce: "n1", v2Sig: "0xsig" });
  assert.match(asked[0], /action=agent\.activate$/);
  for (const action of ["agent.kill", "agent.deactivate", "withdraw", "trade", ""]) {
    await assert.rejects(confirmAction({ ...deps, action }), /Not an action/);
  }
  assert.equal(asked.length, 1, "a refused action asks the server nothing");
});

test("pins: key code asks only key actions, never window.ethereum; KILL needs no confirmation", () => {
  assert.deepEqual(Object.values(KEY_ACTIONS).sort(), ["key.register", "key.remove", "key.retire-old"]);
  const lib = read("./tradingKey.mjs");
  assert.doesNotMatch(lib, /agent\.kill/);
  for (const f of ["./tradingKey.mjs", "../pages/lab/tradingKeyClient.ts", "../components/TradingKeyRow.tsx"]) {
    assert.doesNotMatch(read(f), /\.ethereum|signWithInjected|injectedWallet/, f);
  }
  assert.match(read("../pages/lab/tradingKeyClient.ts"), /injected: null/);
  // The Lab's KILL rides the session path (live=false) with no challenge fields.
  const av = read("../pages/lab/AgentView.tsx");
  const i = av.indexOf("/kill`");
  assert.ok(i > 0);
  const around = av.slice(av.lastIndexOf("agentAuthed(", i), i + 400);
  assert.match(around, /agentAuthed\(walletAddress, labWalletRef\.current, false,/);
  assert.doesNotMatch(around, /nonce|v2Sig|auth\/challenge/);
  // The Settings card loads the key row on demand.
  const card = read("../components/TradingSessionsCard.tsx");
  assert.match(card, /lazy\(\(\) => import\("\.\/TradingKeyRow"\)\)/);
  assert.doesNotMatch(card, /from "\.\/TradingKeyRow"|tradingKeyClient/);
});

test("old signature row (4c): unread is never 'off'; a wallet with an old key is warned and needs a trading key", () => {
  const act = { state: "active" }, none = { state: "none" };
  for (const bad of [null, undefined, { off: null, keyOnRecord: false }, { off: false, keyOnRecord: null }]) {
    const v = oldSignatureView(bad, act);
    assert.match(v.line, /Couldn’t read/);
    assert.equal(v.canRetire, false);
  }
  assert.deepEqual(oldSignatureView({ off: true, keyOnRecord: null }, none).canRetire, false);
  assert.match(oldSignatureView({ off: true, keyOnRecord: true }, act).line, /Off for good/);
  const plain = oldSignatureView({ off: false, keyOnRecord: false }, none);
  assert.deepEqual([plain.canRetire, plain.warn], [true, null]);
  const rec = oldSignatureView({ off: false, keyOnRecord: true }, act);
  assert.deepEqual([rec.canRetire, rec.warn], [true, OLD_SIG_BANKR_LINE]);
  const need = oldSignatureView({ off: false, keyOnRecord: true }, none);
  assert.equal(need.canRetire, false);
  assert.match(need.line, /Set up a trading key first/);
  for (const state of ["disconnected", "solana", "off"]) assert.equal(oldSignatureView({ off: false, keyOnRecord: false }, { state }), null);
});

test("turning it off: one confirmation, the session, and never the old message", async () => {
  const signed = [];
  const run = (s) => retireOldSignature(ADDR, { provider: fakeProvider(), walletAddress: ADDR, ...s, session: async () => ({ s: 1 }), clear: () => {}, signMessage: async (m) => { signed.push(m); return "0xsig"; } });
  const s = server({ "/v2/key/retire-old": () => ({ ok: true, status: 200, data: { ok: true, status: "no_old_key" } }) });
  const r = await run(s);
  assert.equal(r.ok, true);
  assert.deepEqual(s.log.map((x) => x[1]), [`/auth/challenge?wallet=${ADDR}&action=key.retire-old`, "/v2/key/retire-old"]);
  assert.deepEqual(Object.keys(s.log[1][2]).sort(), ["nonce", "session", "v2Sig", "wallet"]);
  assert.ok(signed.every((m) => !/nexus-trading-key/.test(m)));
  for (const e of ["v1_agent_live", "v1_agent_position_open", "v1_twap_active", "v1_use_unread", "unread", "key_required", "still_active", "lookup_failed"]) {
    const f = await run(server({ "/v2/key/retire-old": () => ({ ok: false, status: 409, data: { error: e }, line: "RAW" }) }));
    assert.equal(f.ok, false);
    assert.doesNotMatch(f.line, /RAW|_/, e);
  }
  const lost = await run(server({ "/v2/key/retire-old": () => ({ ok: false, status: 0, unknown: true, line: "re-reading your agent now" }) }));
  assert.match(lost.line, /may have gone through/);
});

test("registering says when the old signature went off with it, and only then", async () => {
  const reg = async (oldSignature) => (await registerKey(ADDR, { provider: fakeProvider(), walletAddress: ADDR, session: async () => ({}), signMessage: async () => "0x1",
    ...server({ "/v2/key/complete": () => ({ ok: true, status: 200, data: { expiresAt: NOW + 30 * DAY, oldSignature } }) }) })).line;
  assert.match(await reg({ status: "no_old_key", off: true }), /old permanent signature is switched off/);
  for (const o of [undefined, { status: "already_off", off: true }, { status: "has_old_key", off: false }, { status: "unread", off: false }]) assert.doesNotMatch(await reg(o), /old permanent/);
});
