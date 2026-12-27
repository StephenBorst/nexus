// ── POST /agent/:address/start { strategy, mode?, margin?, leverage?, coins? } (borst 2026-12-27) ────────────────────────────
// An agent started by a strategy's name (rules app/lib/strategyStart.mjs), on Paper or as a Dry run. It works out the config the fork
// sheet would send and hands it to PUT /agent/:address, the one way an agent is switched on: every refusal there is asked as it is
// for the sheet. It writes nothing itself, and has no way to say "live". Call it only after the owner check (requireOwner) passed.
import { onto, planStart } from "../../app/lib/strategyStart.mjs";
import { placesNoOrders } from "../../app/lib/dryRun.mjs";
import { coinLabel } from "../../app/lib/ticker.mjs";
import { readJsonStrict } from "./strictRead.mjs";

const no = (status, error, hint) => ({ status, body: { error, hint } });

/** `activate(config)` = PUT /agent/:address with this config and the caller's own proof → Response. */
export async function handleAgentStart({ kv, address, body, activate }) {
  const { session, walletSig, walletAddress, ...asked } = body || {}; // who is asking: the owner check has read it
  const plan = planStart(asked);
  if (!plan.ok) return { status: plan.status, body: plan.body };
  let saved, state;
  try { [saved, state] = await Promise.all([readJsonStrict(kv, `agent:config:${address}`), readJsonStrict(kv, `agent:state:${address}`)]); }
  catch { return no(503, "agent_unread", "Couldn’t read what your agent is doing, so nothing was started. Try again in a minute."); }
  // The sheet's own two rules: a start from elsewhere never takes over a live agent, nor one that holds a trade.
  if (state?.active === true && saved && !placesNoOrders(saved.mode)) return no(409, "agent_is_live", "Your agent is live, so nothing was started. Deactivate it first.");
  const p = state?.current_position;
  if (p) return no(409, "trade_open", `Your agent holds an open ${p.direction === "SHORT" ? "short" : "long"} on ${coinLabel(p.symbol)}, so nothing was started. Try again once it closes.`);
  const config = onto(saved, plan.config);
  if (!placesNoOrders(config.mode)) return no(409, "paper_and_dry_only", "Nothing was started."); // can't happen: the last line of defence
  const res = await activate(config), reply = await res.json().catch(() => null);
  if (!res.ok || !reply) return { status: res.ok ? 502 : res.status, body: reply ?? { error: "no_answer", hint: "The start didn’t go through. Check your agent before trying again." } };
  const a = plan.about;
  return { status: 200, body: { ok: true, started: a, state: reply.state, message: `${a.fork ? `Your version of ${a.name}` : a.name} is on, as ${a.runsAs === "Paper" ? "paper" : "a dry run"}: ${a.coins.length > 4 ? `${a.coins.length} coins` : a.coins.join(", ")}, $${a.positionUsd} a trade. No real orders.` } };
}
