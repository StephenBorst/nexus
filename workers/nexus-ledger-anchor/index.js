// ═══════════════════════════════════════════════════════════
// nexus-ledger-anchor — commits the agent trade ledger root on-chain
// Cron: hourly (the ops monitor below has its own, every 10 minutes). Reads the canonical SHA-256 ledgerHash from the public
// /agents/ledger endpoint and, when it has changed, writes it to the
// NexusLedgerAnchor contract on Arbitrum. Dedupes so it only spends gas
// when new trades have actually settled.
//
// Secrets:  ANCHOR_PRIVATE_KEY (0x… — DEDICATED hot wallet, gas only)
// Vars:     LEDGER_ANCHOR_CONTRACT (0x…), ARBITRUM_RPC_URL (optional)
// KV:       NEXUS_AGENT (writes agent:ledger:onchain for the verify UI)
// ═══════════════════════════════════════════════════════════

import { createWalletClient, createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum } from "viem/chains";
import { MONITOR_BEAT_KEY, report, runChecks } from "./monitor.mjs";

const ANCHOR_CRON = "0 * * * *";

const AGENT_LEDGER_URL = "https://og.nexustradinglabs.com/agents/ledger";
const THESES_LEDGER_URL = "https://og.nexustradinglabs.com/theses/ledger";
const ARENA_PAPER_ROOT_URL = "https://og.nexustradinglabs.com/arena/paper/root";

const ABI = [
  { type: "function", name: "anchor", stateMutability: "nonpayable",
    inputs: [{ name: "root", type: "bytes32" }, { name: "recordCount", type: "uint256" }], outputs: [] },
  { type: "function", name: "latestRoot", stateMutability: "view",
    inputs: [], outputs: [{ type: "bytes32" }] },
];

async function anchorOne(env, label, ledgerUrl, kvKey) {
  const rpc = env.ARBITRUM_RPC_URL || "https://arb1.arbitrum.io/rpc";
  const contract = env.LEDGER_ANCHOR_CONTRACT;

  const res = await fetch(ledgerUrl);
  if (!res.ok) { console.error(`[anchor:${label}] ledger fetch failed`, res.status); return { ok: false, reason: "ledger fetch" }; }
  const { ledgerHash, count } = await res.json();
  if (!ledgerHash || !/^[0-9a-f]{64}$/i.test(ledgerHash)) { console.error(`[anchor:${label}] bad ledgerHash`); return { ok: false, reason: "bad hash" }; }
  const root = `0x${ledgerHash}`;

  // Dedup against our last stored proof for THIS ledger (each ledger anchors
  // independently — its own event in the contract log).
  let lastRoot = null;
  try {
    const prev = env.NEXUS_AGENT ? await env.NEXUS_AGENT.get(kvKey) : null;
    if (prev) lastRoot = JSON.parse(prev).root;
  } catch { /* ignore */ }
  if (lastRoot && lastRoot.toLowerCase() === root.toLowerCase()) {
    console.log(`[anchor:${label}] root unchanged, skip`);
    return { ok: true, skipped: true, root };
  }

  const account = privateKeyToAccount(env.ANCHOR_PRIVATE_KEY);
  const wallet = createWalletClient({ account, chain: arbitrum, transport: http(rpc) });
  const txHash = await wallet.writeContract({
    address: contract, abi: ABI, functionName: "anchor", args: [root, BigInt(count || 0)],
  });
  console.log(`[anchor:${label}] committed ${root} (${count}) tx ${txHash}`);

  try {
    if (env.NEXUS_AGENT) {
      await env.NEXUS_AGENT.put(kvKey, JSON.stringify({
        root, txHash, recordCount: count || 0, ts: Date.now(),
        chain: "arbitrum", contract, explorer: `https://arbiscan.io/tx/${txHash}`,
      }));
    }
  } catch (e) { console.error(`[anchor:${label}] kv write failed:`, e.message); }

  return { ok: true, root, txHash };
}

// On-chain anchoring is PAUSED (ONCHAIN_ANCHOR_LIVE != "true"): no gas is spent on any
// ledger. The hash-chained ledgers in lab-api keep running; only the on-chain commit stops.
function anchoringLive(env) { return env.ONCHAIN_ANCHOR_LIVE === "true"; }

async function runAnchor(env) {
  if (!anchoringLive(env)) {
    console.log("[anchor] paused (ONCHAIN_ANCHOR_LIVE != true), no on-chain writes");
    return { ok: true, skipped: true, reason: "paused" };
  }
  if (!env.ANCHOR_PRIVATE_KEY || !env.LEDGER_ANCHOR_CONTRACT || env.LEDGER_ANCHOR_CONTRACT.startsWith("0x0000")) {
    console.warn("[anchor] not configured (need ANCHOR_PRIVATE_KEY + LEDGER_ANCHOR_CONTRACT)");
    return { ok: false, reason: "not configured" };
  }
  // Anchor both ledgers — agents (real trades) and theses (public calls) — each
  // as its own committed root + Arbiscan-visible event. Sequential to avoid nonce races.
  const agents = await anchorOne(env, "agents", AGENT_LEDGER_URL, "agent:ledger:onchain").catch((e) => ({ ok: false, error: e.message }));
  const theses = await anchorOne(env, "theses", THESES_LEDGER_URL, "theses:ledger:onchain").catch((e) => ({ ok: false, error: e.message }));
  // Arena paper ledger — one root over every agent's hash-chained paper head.
  const paper = await anchorOne(env, "arena-paper", ARENA_PAPER_ROOT_URL, "arena:paper:onchain").catch((e) => ({ ok: false, error: e.message }));
  return { ok: true, agents, theses, paper };
}

// ─── Ops monitoring ────────────────────────────────────────
// Every 10 minutes → Telegram. The rules and every word are in monitor.mjs (tested); this only connects them.
async function sendTg(env, text) {
  if (!env.TELEGRAM_TOKEN || !env.OPS_TELEGRAM_CHAT_ID) { console.warn("[monitor] telegram not configured"); return false; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.OPS_TELEGRAM_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    if (!r.ok) console.error("[monitor] telegram refused:", r.status);
    return r.ok;
  } catch (e) { console.error("[monitor] tg send failed:", e.message); return false; }
}

// The two anchoring checks. Off while anchoring is paused: nothing is spent, so low gas is not an incident.
function anchorChecks(env) {
  const off = (id, label) => ({ id, label, state: "off" });
  return [
    { id: "gas", label: "anchor gas", run: async () => {
      if (!env.ANCHOR_PRIVATE_KEY || !anchoringLive(env)) return off("gas", "anchor gas");
      const account = privateKeyToAccount(env.ANCHOR_PRIVATE_KEY);
      const pub = createPublicClient({ chain: arbitrum, transport: http(env.ARBITRUM_RPC_URL || "https://arb1.arbitrum.io/rpc") });
      const eth = Number(await pub.getBalance({ address: account.address })) / 1e18;
      if (eth >= 0.0004) return { id: "gas", label: "anchor gas", state: "ok" };
      return { id: "gas", label: "anchor gas", state: "bad", msg: `⛽ Anchor wallet LOW: <b>${eth.toFixed(5)} ETH</b> on Arbitrum. Top up or on-chain anchoring stops.\n<code>${account.address}</code>` };
    } },
    { id: "anchor", label: "on-chain anchoring", run: async () => {
      if (!anchoringLive(env)) return off("anchor", "on-chain anchoring");
      const oc = JSON.parse((await env.NEXUS_AGENT.get("agent:ledger:onchain")) || "null");
      const led = await fetch(AGENT_LEDGER_URL).then((r) => r.json());
      if (!oc?.root || !led?.ledgerHash) return { id: "anchor", label: "on-chain anchoring", state: "unread" };
      const ageH = (Date.now() - (oc.ts || 0)) / 3600000;
      if (`0x${led.ledgerHash}`.toLowerCase() === oc.root.toLowerCase() || ageH <= 6) return { id: "anchor", label: "on-chain anchoring", state: "ok" };
      return { id: "anchor", label: "on-chain anchoring", state: "bad", msg: `⚓ Agent ledger has drifted from its on-chain anchor for <b>${ageH.toFixed(1)}h</b>. Anchoring may be failing.` };
    } },
  ];
}

async function runMonitor(env) {
  const checks = await runChecks(env, { extra: anchorChecks(env) });
  for (const c of checks) if (c.state === "bad" || c.state === "unread") console.error(`[monitor] ${c.id}: ${c.state}`);
  const sent = await report(env, checks, { send: (text) => sendTg(env, text) });
  await env.NEXUS_AGENT.put(MONITOR_BEAT_KEY, String(Date.now()));
  return { checks: checks.map((c) => ({ id: c.id, state: c.state })), sent };
}

export default {
  async scheduled(event, env) {
    // Two crons (wrangler.toml): the hourly one anchors, the 10-minute one watches.
    if (event.cron === ANCHOR_CRON) {
      try { await runAnchor(env); } catch (e) { console.error("[anchor] fatal:", e.message); }
      return;
    }
    try { await runMonitor(env); } catch (e) { console.error("[monitor] fatal:", e.message); }
  },
  // Manual triggers for testing: GET /anchor-now , GET /monitor-now
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/anchor-now" || url.pathname === "/monitor-now") {
      // Manual triggers spend gas / send ops alerts: fail closed without the token.
      const token = req.headers.get("x-anchor-token") || "";
      if (!env.ANCHOR_TRIGGER_TOKEN || token !== env.ANCHOR_TRIGGER_TOKEN) {
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
      }
    }
    if (url.pathname === "/anchor-now") {
      const r = await runAnchor(env).catch((e) => ({ ok: false, error: e.message }));
      return new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    if (url.pathname === "/monitor-now") {
      const r = await runMonitor(env).catch((e) => ({ ok: false, error: e.message }));
      return new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    return new Response("nexus-ledger-anchor: anchors the ledger root + ops monitoring");
  },
};
