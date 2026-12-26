// ── Storing a dry run agent (borst 2026-12-26, Agent Tier 2 #2; app/lib/dryRun.mjs) ─────────────────────────────────────────
// A dry run places nothing, so it needs no trading key and no go-live confirmation. It does need what a live agent needs to be
// checked against (real limits), and nothing live still under way: an open trade or an order being settled would be left without
// its keeper. exec asks the same again; this is the answer a person can read.
import { capsRefusal } from "../../app/lib/liveArming.mjs";
import { isDryRun, DRY_RUN } from "../../app/lib/dryRun.mjs";
import { coinLabel } from "../../app/lib/ticker.mjs";

const no = (status, error, hint) => ({ status, body: { error, hint } });

/** A config as stored: any spelling of the mode becomes the one exec and the brain read. Everything else untouched. */
export const withStoredMode = (config) => (isDryRun(config) && config.mode !== DRY_RUN ? { ...config, mode: DRY_RUN } : config);

/** Why this config can't be stored as a dry run: { status, body } or null. null for every other mode, with nothing read. */
export async function dryRunRefusal(kv, address, config) {
  if (!isDryRun(config)) return null;
  const caps = capsRefusal(config);
  if (caps) return no(400, "caps_invalid", caps);
  let state, settling;
  try { [state, settling] = [JSON.parse((await kv.get(`agent:state:${address}`)) || "null"), await kv.get(`agent:entry:${address}`)]; }
  catch { return no(503, "agent_unread", "Couldn’t read what your agent holds, so nothing was changed. Try again in a minute."); }
  const p = state?.current_position;
  if (p && !p.paper) return no(409, "live_trade_open", `Your agent still holds a live ${p.direction === "SHORT" ? "short" : "long"} on ${coinLabel(p.symbol)}. Let it finish (Deactivate) or press KILL, then start the dry run.`);
  if (settling) return no(409, "live_order_settling", "A live order is still being settled. Try again in a minute.");
  return null;
}
