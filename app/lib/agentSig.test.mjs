// agentSig: agent actions sign through the CONNECTED wallet (WalletConnect / embedded on phones), the
// injected extension only as the fallback, and every failure is a plain line, never "No wallet found".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  signAgentMessage, AGENT_SIG_MESSAGE, CONNECT_LINE, EVM_ONLY_LINE, DECLINED_LINE, NO_ANSWER_LINE, NO_SIG_LINE, switchLine,
} from "./agentSig.mjs";

const ADDR = "0x34dF000000000000000000000000000000B45c00";
const SIG = "0x" + "ab".repeat(65);
const hex = (s) => "0x" + Buffer.from(s, "utf8").toString("hex");

function provider({ accounts = [ADDR], sign = async () => SIG } = {}) {
  const calls = [];
  return {
    calls,
    request: async ({ method, params }) => {
      calls.push({ method, params });
      if (method === "eth_accounts") return accounts;
      if (method === "personal_sign") return sign(params);
      throw new Error("unexpected " + method);
    },
  };
}

test("signs the fixed message through the connected provider, as the matching account", async () => {
  const p = provider({ accounts: [ADDR.toLowerCase()] });
  let injectedUsed = false;
  const sig = await signAgentMessage(ADDR, { provider: p, address: ADDR }, { injected: async () => { injectedUsed = true; return SIG; } });
  assert.equal(sig, SIG);
  assert.equal(injectedUsed, false, "a connected provider always wins over window.ethereum");
  const ps = p.calls.find((c) => c.method === "personal_sign");
  assert.deepEqual(ps.params, [hex(AGENT_SIG_MESSAGE), ADDR.toLowerCase()]);
});

test("WalletConnect may report no eth_accounts: the connector's own address still signs", async () => {
  const p = provider({ accounts: [] });
  assert.equal(await signAgentMessage(ADDR, { provider: p, address: ADDR }), SIG);
});

test("a different connected account = switch line, nothing signed", async () => {
  const p = provider({ accounts: ["0x" + "1".repeat(40)] });
  await assert.rejects(signAgentMessage(ADDR, { provider: p, address: "0x" + "1".repeat(40) }), { message: switchLine(ADDR) });
  assert.equal(p.calls.some((c) => c.method === "personal_sign"), false);
});

test("no provider: the extension wallet is the fallback; none at all = connect line", async () => {
  assert.equal(await signAgentMessage(ADDR, null, { injected: async (a, m) => (a === ADDR && m === AGENT_SIG_MESSAGE ? SIG : "") }), SIG);
  await assert.rejects(signAgentMessage(ADDR, { provider: undefined, address: null }), { message: CONNECT_LINE });
  await assert.rejects(signAgentMessage(null, null, { injected: async () => SIG }), { message: CONNECT_LINE });
});

test("Solana: an account or a provider that isn't EVM = the EVM-only line, nothing signed", async () => {
  const sol = "6uB2ugTM4m7P1BpEG6pLAc2B327nb75JUqVE6svoMRWT";
  await assert.rejects(signAgentMessage(sol, { provider: { signMessage: async () => new Uint8Array(64) }, address: sol }), { message: EVM_ONLY_LINE });
  // An EVM agent address but a Solana wallet connected.
  await assert.rejects(signAgentMessage(ADDR, { provider: { signMessage: async () => new Uint8Array(64) }, address: sol }), { message: EVM_ONLY_LINE });
  const p = provider({ accounts: [] });
  await assert.rejects(signAgentMessage(ADDR, { provider: p, address: sol }), { message: EVM_ONLY_LINE });
});

test("declined in the wallet = a plain line (4001, ACTION_REJECTED, 'User rejected')", async () => {
  for (const err of [Object.assign(new Error("x"), { code: 4001 }), { code: "ACTION_REJECTED" }, new Error("User rejected the request.")]) {
    const p = provider({ sign: async () => { throw err; } });
    await assert.rejects(signAgentMessage(ADDR, { provider: p, address: ADDR }), { message: DECLINED_LINE });
  }
});

test("a wallet that never answers frees the button with a plain line", async () => {
  const p = provider({ sign: () => new Promise(() => {}) });
  await assert.rejects(signAgentMessage(ADDR, { provider: p, address: ADDR }, { timeoutMs: 20 }), { message: NO_ANSWER_LINE });
  const stuckAccounts = { request: () => new Promise(() => {}) };
  await assert.rejects(signAgentMessage(ADDR, { provider: stuckAccounts, address: ADDR }, { timeoutMs: 20 }), { message: NO_ANSWER_LINE });
});

test("a reply that isn't a hex signature is refused", async () => {
  for (const bad of [null, "", "nope", 42]) {
    const p = provider({ sign: async () => bad });
    await assert.rejects(signAgentMessage(ADDR, { provider: p, address: ADDR }), { message: NO_SIG_LINE });
  }
});

test("the lines are plain words: no snake_case, no 'No wallet found'", () => {
  for (const l of [CONNECT_LINE, EVM_ONLY_LINE, DECLINED_LINE, NO_ANSWER_LINE, NO_SIG_LINE, switchLine(ADDR)]) {
    assert.doesNotMatch(l, /[a-z]+_[a-z]+/);
    assert.doesNotMatch(l, /No wallet found/i);
  }
});

// Pin: every agent action hands the connected wallet to getAgentSig, and no agent screen reaches for
// window.ethereum itself (that is what broke phones). Arena keeps ONE extension fallback for the address.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Since auth v2 PR 4a most agent actions go through agentAuthed (a 24h session, agentSession.mjs); these
// getAgentSig calls are the ones that still need walletSig: backtest / sweep / validate, Arena, Simulate, TWAP start.
const SITES = {
  "pages/lab/AgentView.tsx": 3,
  "pages/arena/index.tsx": 1,
  "pages/lab/Simulate.tsx": 1,
  "pages/perp/TwapPanel.tsx": 1,
};

test("every getAgentSig call passes the connected wallet", () => {
  for (const [file, n] of Object.entries(SITES)) {
    const src = readFileSync(join(root, file), "utf8");
    const calls = src.match(/getAgentSig\(([^)]*)\)/g) || [];
    assert.equal(calls.length, n, `${file}: ${calls.length} getAgentSig calls, expected ${n}`);
    for (const c of calls) assert.match(c, /getAgentSig\([^,()]+,\s*[\w.]+\)/, `${file}: ${c} has no wallet`);
    assert.match(src, /useLabWallet\(\)/, `${file} reads the connected wallet`);
  }
  // No other screen calls it (a new one must be added above, with its wallet).
  const others = [];
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { if (f.name !== "node_modules") walk(p); continue; }
      if (!/\.(tsx?|mjs)$/.test(f.name) || /\.test\./.test(f.name)) continue;
      const rel = p.slice(root.length + 1);
      if (rel in SITES || rel === "pages/lab/agentKeys.ts") continue;
      if (/getAgentSig\(/.test(readFileSync(p, "utf8"))) others.push(rel);
    }
  };
  walk(root);
  assert.deepEqual(others, []);
});

test("no agent screen signs through window.ethereum directly", () => {
  for (const file of Object.keys(SITES)) {
    const src = readFileSync(join(root, file), "utf8");
    const hits = (src.match(/\.ethereum\b/g) || []).length;
    assert.equal(hits, file === "pages/arena/index.tsx" ? 1 : 0, `${file} touches window.ethereum ${hits}×`);
    assert.doesNotMatch(src, /signWithInjected/, `${file} signs through the extension directly`);
  }
  const keys = readFileSync(join(root, "pages/lab/agentKeys.ts"), "utf8");
  assert.match(keys, /signAgentMessage\(address, wallet,/, "getAgentSig signs through agentSig.mjs with the wallet");
});

