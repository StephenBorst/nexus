// A TWAP and a live agent never run on the same wallet (borst 2026-12-24, until TWAP moves onto the guarded order path).
// TWAP slices are bare market orders with no stop, no lock and no fill check. Orderly nets everything in a market into ONE
// position, so a slice would grow (or shrink) a position the agent has sized its exits and its stop for.
// "Live" = an AUTONOMOUS agent that is switched on, or one still managing a live position (ASSISTED does too), or a KILL still
// closing one. An agent that is off manages nothing: a kill that gave up leaves its position on the record for good, and
// counting that would lock its owner out of TWAPs forever.
// Asked three times: lab-api before a TWAP starts, lab-api before an agent goes live, exec before every slice.
// Pure. Tests: twapGate.test.mjs.

// Closed for everyone (borst 2026-12-26): every TWAP trades real money, and its slices are still bare orders, so one that times
// out can be sent twice. lab-api starts none and exec stops any still running. Opening it = processTwap sends through sendOrder
// first (twapGate.test.mjs fails otherwise); the live-agent rule below still applies then.
export const TWAP_OPEN = false;
export const TWAP_CLOSED_LINE = "TWAP is switched off for now: we’re moving its orders onto the same checked path the agent uses. Nothing was placed.";
export const TWAP_CLOSED_STOP_LINE = "Stopped: TWAP is switched off while we move its orders onto the agent’s checked path. Slices already filled remain your position.";

export const TWAP_AGENT_LIVE_LINE = "Your live agent is on, and a TWAP can’t run beside it: its orders skip the agent’s safety checks. Switch the agent to paper or deactivate it, then start the TWAP. Nothing was placed.";
export const TWAP_STOPPED_LINE = "Stopped: your live agent is on, and a TWAP can’t run beside it. Slices already filled remain your position.";
export const TWAP_UNREAD_LINE = "Couldn’t check whether a live agent is running on this wallet. Nothing was placed: try again in a minute.";

export const liveAgentOn = (state, config, killPending = false) => {
  const holding = !!(state?.current_position && !state.current_position.paper);
  return state?.active === true ? config?.mode === "AUTONOMOUS" || holding : !!killPending && holding;
};

/** Reads all three records. true = blocked · false = free · null = unread (never "free"). */
export async function twapBlocked(kv, address) {
  try {
    const [state, config, kill] = await Promise.all(["state", "config", "kill"].map((k) => kv.get(`agent:${k}:${address}`)));
    return liveAgentOn(JSON.parse(state || "null"), JSON.parse(config || "null"), !!kill);
  } catch { return null; }
}

/** Is a TWAP still working on this wallet? null = unread. */
export async function twapRunning(kv, address) {
  try { return JSON.parse((await kv.get(`twap:${address}`)) || "null")?.status === "ACTIVE"; } catch { return null; }
}
