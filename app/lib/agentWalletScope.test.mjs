// The Agent tab across a wallet switch / disconnect (agentWalletScope.mjs + its wiring in AgentView.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  walletKey, sameWallet, createWalletScope, goLiveSnapshot, snapshotRefusal, goLiveBody, BOX_CLOSED_LINE,
} from "./agentWalletScope.mjs";
import { armingStamp, liveConfirmRefusal, liveRiskSummary } from "./liveArming.mjs";
import { sendAgentLive } from "./agentSession.mjs";
import { CONNECT_LINE } from "./agentSig.mjs";

const A = "0xAbCd000000000000000000000000000000000001";
const B = "0xbbbb000000000000000000000000000000000002";
const SOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const cfg = (over = {}) => ({ mode: "AUTONOMOUS", maxDailyLossUsdc: 20, maxTradesPerDay: 3, capitalPerTrade: 25, leverage: 2, slPercent: 2, maxHoldHours: 24,
  symbols: ["PERP_ETH_USDC"], dca: { levels: [1, 2] }, ...over });
const both = (w) => ({ account: w, connected: w });

test("wallets compare by one spelling: EVM ignores case, Solana doesn't, missing never matches", () => {
  assert.equal(walletKey(A), A.toLowerCase());
  assert.equal(walletKey(null), "");
  assert.ok(sameWallet(A, A.toLowerCase()));
  assert.ok(sameWallet("0X" + A.slice(2), A));
  assert.ok(sameWallet(SOL, SOL));
  assert.ok(!sameWallet(SOL, SOL.toLowerCase()));
  assert.ok(!sameWallet(A, B));
  for (const none of [null, undefined, ""]) assert.ok(!sameWallet(none, none));
});

test("A → B with the go-live box open: the box's snapshot is refused, on either address", () => {
  const snap = goLiveSnapshot({ wallet: A, cfg: cfg(), kind: "save" });
  assert.equal(snapshotRefusal(snap, both(A)), null);
  assert.equal(snapshotRefusal(snap, both(A.toLowerCase())), null, "same wallet, other casing");
  assert.match(snapshotRefusal(snap, both(B)), /^Switch your wallet to 0xabcd/);
  // Orderly keeps A's account when B connects on a chain it doesn't support: the signing wallet still decides.
  assert.match(snapshotRefusal(snap, { account: A, connected: B }), /^Switch your wallet/);
  assert.match(snapshotRefusal(snap, { account: B, connected: A }), /^Switch your wallet/);
});

test("disconnect with the box open: refused, also when only one of the two addresses is gone", () => {
  const snap = goLiveSnapshot({ wallet: A, cfg: cfg(), kind: "activate" });
  for (const now of [both(null), both(undefined), { account: A, connected: null }, { account: null, connected: A }]) {
    assert.equal(snapshotRefusal(snap, now), CONNECT_LINE);
  }
});

test("A's slow answer landing after B's is dropped, and its request is aborted", async () => {
  let current = A;
  let shown = null;
  const gate = {};
  const read = async (scope, wallet) => {
    const data = await new Promise((done) => { gate[wallet] = done; });
    if (scope.live()) shown = data;
  };
  const a = createWalletScope(A, () => current);
  const readA = read(a, "A");
  // The stored address moves first: A is over before the screen even re-renders.
  current = B;
  assert.equal(a.live(), false);
  a.end();
  assert.equal(a.signal.aborted, true);
  const b = createWalletScope(B, () => current);
  const readB = read(b, "B");
  gate.B("B's agent"); await readB;
  gate.A("A's agent"); await readA;
  assert.equal(shown, "B's agent");
  // Back to A: the old scope stays over, a new one is needed.
  current = A;
  assert.equal(a.live(), false);
  assert.equal(createWalletScope(A, () => current).live(), true);
  assert.equal(createWalletScope(null, () => null).live(), false);
});

test("what is sent = what the box showed, whatever happens to the form behind it", () => {
  const form = cfg();
  const snap = goLiveSnapshot({ wallet: A, cfg: form, kind: "save" });
  const shown = liveRiskSummary(snap.cfg);
  form.maxDailyLossUsdc = 9000; form.symbols.push("PERP_BTC_USDC"); form.dca.levels[0] = 99;
  const sent = JSON.parse(JSON.stringify({ ...goLiveBody(snap.cfg), session: { sig: "0x1" } }));
  assert.deepEqual(sent.config, cfg());
  assert.deepEqual(liveRiskSummary(sent.config), shown);
  assert.equal(sent.armingStamp, armingStamp(cfg()));
  assert.deepEqual(sent.session, { sig: "0x1" });
  // The server's own check takes exactly this body.
  assert.equal(liveConfirmRefusal(null, sent.config, sent, { killPending: false, halt: { on: false } }), null);
  assert.throws(() => { snap.cfg.leverage = 50; }, TypeError);
  assert.throws(() => { snap.cfg.symbols.push("PERP_SOL_USDC"); }, TypeError);
  assert.throws(() => { snap.wallet = B; }, TypeError);
});

test("a config that isn't live carries no go-live confirmation", () => {
  assert.deepEqual(goLiveBody({ mode: "PAPER" }), { config: { mode: "PAPER" } });
  assert.equal(goLiveBody({ mode: "ASSISTED" }).confirm, undefined);
});

test("a switch while the wallet prompt is open: the confirmed request never leaves", async () => {
  const snap = goLiveSnapshot({ wallet: A, cfg: cfg(), kind: "activate" });
  let now = both(A);
  const sent = [];
  await assert.rejects(sendAgentLive({
    session: async () => ({ session: "s" }), clear() {}, walletSig: async () => assert.fail("never the old signature"),
    confirm: async () => { now = both(B); return { nonce: "n", v2Sig: "0x2" }; },
    send: async (auth) => {
      const why = snapshotRefusal(snap, now);
      if (why) throw new Error(why);
      sent.push(auth);
      return { status: 401, data: { error: "challenge_required" } };
    },
  }), /Switch your wallet/);
  assert.equal(sent.length, 1, "only the first, unconfirmed ask went out");
  assert.equal(sent[0].v2Sig, undefined);
});

test("the closed-box line claims nothing about what was sent", () => {
  assert.doesNotMatch(BOX_CLOSED_LINE, /nothing/i);
});

// ── Wiring ───────────────────────────────────────────────────────────────────────────────────────
const view = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
const box = readFileSync(new URL("../pages/lab/LiveArmingConfirm.tsx", import.meta.url), "utf8");
const between = (a, b) => {
  const i = view.indexOf(a), j = view.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `${a} … ${b}`);
  return view.slice(i, j);
};

test("the tab remounts per wallet, so a switch or a disconnect resets every setting", () => {
  assert.match(view, /<AgentPanel key=\{walletKey\(getWalletAddress\(\)\)\} \/>/);
});

test("the box renders and sends one snapshot; nothing else opens it or saves the live form for it", () => {
  assert.match(view, /<LiveArmingConfirm [^>]*walletAddress=\{pendingLive\.wallet\} config=\{pendingLive\.cfg\}/);
  assert.match(view, /onConfirm=\{\(\) => confirmGoLive\(pendingLive\)\}/);
  // Closed in the render that sees another signing wallet, never drawn for it.
  assert.match(view, /if \(pendingLive && snapshotRefusal\(pendingLive, \{ account: walletAddress, connected: labWallet\?\.address \}\)\) \{\n\s*setPendingLive\(null\);/);
  const opens = [...view.matchAll(/setPendingLive\(([^;]*)\);/g)].map((m) => m[1]).filter((x) => x !== "null");
  assert.deepEqual(opens, ["why ? null : snap"]);
  for (const [from, to] of [["async function activateAgent(", "async function startPaper("], ["async function saveConfig(", "async function toggleAutocopy("]]) {
    const fn = between(from, to);
    assert.match(fn, /const cfg = snap\?\.cfg \?\? /);
    assert.match(fn, /assertStillMine\(snap\);\n\s*(if [^\n]*\n\s*)?return agentRequest\(/, "asked right before the request");
    assert.match(fn, /\.\.\.goLiveBody\(cfg\),\s*\.\.\.auth/);
  }
  assert.match(between("function confirmGoLive(", "function assertStillMine("), /snapshotRefusal\(snap, walletsNow\(\)\)/);
});

test("every read of the agent is tied to its wallet, and the box re-reads its checks for a new one", () => {
  const fn = between("async function fetchAgentData()", "// A refusal that means");
  assert.equal((fn.match(/await fetch\(/g) || []).length, (fn.match(/signal: scope\.signal/g) || []).length);
  // The late-answer check sits before a hand-off is consumed or anything is applied.
  assert.ok(fn.indexOf("if (!scope.live()) return;") < fn.indexOf("removeItem(AGENT_PREFILL_KEY)"));
  assert.ok(fn.indexOf("if (!scope.live()) return;") < fn.indexOf("setConfig("));
  assert.match(box, /let live = true;\n\s*setCheck\(\{ state: "reading" \}\);/);
});

test("Settings says what going live uses today (4b-3), and what the end-all button doesn't end", () => {
  const card = readFileSync(new URL("../components/TradingSessionsCard.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.doesNotMatch(card, /Going live still uses/);
  assert.match(card, /Going live uses the session and your trading key below\./);
  assert.match(card, /The older permanent signature has its own switch, under Old signature\./);
});
