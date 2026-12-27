// "Can this wallet's agent go live?" against the REAL Orderly account, in a few seconds, before any real order (borst 2026-12-27).
//
//   node tools/live-check.mjs 0xYOURWALLET            asks for your session (hidden); press Enter to skip the balance
//
// Two parts, both read only:
//   1. No sign-in: the wallet's trading key as our server has it, then Orderly's own public record of that key: what it may do and until when.
//   2. With your 24h session: our server's go-live check (POST /agent/:address/live-check, #1072), which reads your balance and the
//      markets with the key it already holds. It switches nothing on and writes nothing.
//      The same request has it ask Orderly for one order that never existed (GET /v1/client/order/nexus-probe-nonexistent-0): the raw
//      answer is printed beside what the agent would make of it (orderProbe.mjs). It reads; it places nothing.
// It asks for no private key, no seed and no trading key, places no order and saves nothing. Step by step: docs/runbooks/live-check.md.
// Exit code 0 = nothing blocks, 1 = something does or couldn't be read. Needs Node 22+. Cloud sessions put NODE_USE_ENV_PROXY=1 in front.
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { keyItem } from "../workers/nexus-lab-api/liveCheck.mjs";
import { SESSION_STORE_PREFIX, readStoredSession } from "../app/lib/agentSession.mjs";

const OURS = "https://og.nexustradinglabs.com", ORDERLY = "https://api-evm.orderly.org";
const TIMEOUT_MS = 25_000;
/** A small trade to check with when the wallet has no agent saved yet. Never saved, never switched on. */
export const SAMPLE = Object.freeze({ mode: "AUTONOMOUS", signalMode: "FUNDING_ONLY", symbols: ["PERP_BTC_USDC"], capitalPerTrade: 10, leverage: 2, tpPercent: 3, slPercent: 2, maxHoldHours: 24, maxDailyLossUsdc: 5, maxTradesPerDay: 1 });

/** Every request this script can make. Anything else throws before it is sent. */
export function allowed(method, url) {
  const u = new URL(url);
  if (u.origin === ORDERLY) return method === "GET" && u.pathname === "/v1/get_orderly_key";
  return u.origin === OURS && ((method === "GET" && /^\/v2\/key\/0x[0-9a-f]{40}$/.test(u.pathname)) || (method === "POST" && /^\/agent\/0x[0-9a-f]{40}\/live-check$/.test(u.pathname)));
}
async function ask(doFetch, method, url, body) {
  if (!allowed(method, url)) throw new Error(`refused: ${method} ${url}`);
  try {
    const r = await doFetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: r.status, data: await r.json().catch(() => null) };
  } catch { return { status: 0, data: null }; }
}

/** What was pasted → the session, or why not. The browser's own copy of it is what is asked for. */
export function readSession(pasted, wallet, now = Date.now()) {
  const text = String(pasted ?? "").trim().replace(/^'([\s\S]*)'$/, "$1");
  if (!text) return { session: null };
  const s = readStoredSession({ getItem: () => text }, wallet, now);
  if (s) return { session: s };
  let rec = null; try { rec = JSON.parse(text); } catch { /* said below */ }
  if (!rec?.session) return { error: "That isn’t a session. Copy it again, whole (docs/runbooks/live-check.md, step 2)." };
  if (String(rec.wallet || "").toLowerCase() !== wallet) return { error: "That session is for another wallet." };
  return { error: "That session has run out. Sign in again on the Lab’s Agent tab and copy the new one." };
}

const PROBE_SAYS = {
  missing: "  OK     The agent reads that as “no such order”, as it should.",
  limited: "  AGAIN  Orderly was limiting requests, so this says nothing yet. Run it again in a minute.",
  unclear: "  LOOK   The agent does NOT read that as “no such order”. It stays safe: it checks the order list and waits a few minutes before it lets go. Send these lines so it can be fixed.",
  found: "  LOOK   Orderly showed an order under an id nobody has used. Send these lines.",
  no_answer: "  AGAIN  Orderly didn’t answer. Run it again in a minute.",
};
/** The probe's part of the printout. It never decides READY: the agent copes with every answer. */
export function probeLines(p) {
  if (p === undefined) return ["  Not asked: our server doesn’t have this check yet."];
  if (!p) return ["  Not asked: there is no trading key to ask with."];
  const said = p.status ? [`  Orderly answered: HTTP ${p.status} · code ${p.code ?? "none"} · “${p.message ?? ""}”`] : [];
  return [`  Asked: GET ${p.path}`, ...said, PROBE_SAYS[p.known] ?? PROBE_SAYS.unclear];
}

const MARK = { pass: "PASS ", warn: "WARN ", block: "BLOCK" };
/** The whole run. `getSession()` is asked only after the key part printed. → exit code */
export async function run({ wallet, getSession, fetchImpl = fetch, print = console.log, now = Date.now() }) {
  const w = String(wallet ?? "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(w)) { print("Use it like this:  node tools/live-check.mjs 0xYOURWALLET"); return 1; }
  let bad = false, warned = false;
  const line = (status, text) => { bad ||= status === "block"; warned ||= status === "warn"; print(`  ${MARK[status]}  ${text}`); };

  print(`\nTrading key of ${w.slice(0, 6)}…${w.slice(-4)}`);
  const ours = (await ask(fetchImpl, "GET", `${OURS}/v2/key/${w}`)).data;
  if (!ours || typeof ours.active !== "boolean") line("block", "Our server didn’t answer about your key. Try again in a minute.");
  else if (!ours.orderlyKey) line("block", "No trading key is set up for this wallet. Set one up in Settings → Trading key, then run this again.");
  else {
    const reply = (await ask(fetchImpl, "GET", `${ORDERLY}/v1/get_orderly_key?account_id=${encodeURIComponent(ours.accountId)}&orderly_key=${encodeURIComponent(ours.orderlyKey)}`)).data;
    const i = keyItem({ creds: { v: 2, expiresAt: ours.expiresAt }, reply, holdHours: 24, now }), d = reply?.data;
    line(i.status, i.line);
    if (d) print(`         Orderly’s own words: may ${d.scope || "(nothing said)"} · status ${d.key_status ?? "(not sent)"} · until ${Number(d.expiration) > 0 ? `${new Date(Number(d.expiration)).toISOString().slice(0, 16).replace("T", " ")} UTC` : "(not sent)"}`);
  }

  const got = readSession(await getSession(w), w, now);
  print("\nBalance and markets");
  if (got.error) { line("block", got.error); return 1; }
  if (!got.session) { print("  Skipped: no session given."); print(bad ? "\nNOT READY.\n" : `\n${warned ? "Nothing blocks, but read the line above" : "The key is fine"}. Run it again with your session to check the balance.\n`); return bad ? 1 : 0; }
  const check = (config) => ask(fetchImpl, "POST", `${OURS}/agent/${w}/live-check`, { session: got.session, probe: true, ...(config ? { config } : {}) });
  let r = await check(), sample = false;
  if (r.data?.error === "no_agent") { sample = true; r = await check(SAMPLE); }
  if (!Array.isArray(r.data?.items)) { line("block", r.data?.hint || (r.status ? `Our server answered ${r.status} and gave no reason.` : "Our server didn’t answer. Try again in a minute.")); print("\nNOT READY.\n"); return 1; }
  if (sample) print("  No agent is saved yet, so this checked a $10 BTC trade at 2×. Nothing was saved.");
  for (const i of r.data.items) line(i.status, i.line);
  print("\nAn order that never existed");
  for (const l of probeLines(r.data.probe)) print(l);
  print(bad || r.data.ready !== true ? "\nNOT READY: fix what says BLOCK.\n" : "\nREADY. Nothing was switched on and no order was sent.\n");
  return bad || r.data.ready !== true ? 1 : 0;
}

/** Asks without showing what is typed or pasted. */
function hidden(question) {
  if (!process.stdin.isTTY) return Promise.resolve("");
  let quiet = false;
  const out = new Writable({ write(chunk, _enc, done) { if (!quiet) process.stdout.write(chunk); done(); } }), rl = createInterface({ input: process.stdin, output: out, terminal: true });
  return new Promise((resolve) => { rl.question(question, (a) => { rl.close(); process.stdout.write("\n"); resolve(a); }); quiet = true; });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run({ wallet: process.argv[2], getSession: (w) => hidden(`\nPaste your session and press Enter (it stays hidden; just Enter skips the balance).\nWhere it is: the Lab, F12, Console:  copy(localStorage.getItem("${SESSION_STORE_PREFIX}${w}"))\n> `) });
}
