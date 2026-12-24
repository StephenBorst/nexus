// A TWAP and a live agent never run on the same wallet (borst 2026-12-24, until TWAP moves onto the guarded order path).
// TWAP slices are bare market orders with no stop, no lock and no fill check. Orderly nets everything in a market into ONE
// position, so a slice would grow (or shrink) a position the agent has sized its exits and its stop for.
// "Live" = an AUTONOMOUS agent that is switched on, or any agent still holding a live position (ASSISTED manages one too).
// Asked three times: lab-api before a TWAP starts, lab-api before an agent goes live, exec before every slice.
// Pure. Tests: twapGate.test.mjs.

export const TWAP_AGENT_LIVE_LINE = "Your live agent is on, and a TWAP can’t run beside it: its orders skip the agent’s safety checks. Switch the agent to paper or deactivate it, then start the TWAP. Nothing was placed.";
export const TWAP_STOPPED_LINE = "Stopped: your live agent is on, and a TWAP can’t run beside it. Slices already filled remain your position.";
export const TWAP_UNREAD_LINE = "Couldn’t check whether a live agent is running on this wallet. Nothing was placed: try again in a minute.";

export const liveAgentOn = (state, config) =>
  (state?.active === true && config?.mode === "AUTONOMOUS") || !!(state?.current_position && !state.current_position.paper);

/** Reads both records. true = blocked · false = free · null = unread (never "free"). */
export async function twapBlocked(kv, address) {
  try {
    const [state, config] = await Promise.all([kv.get(`agent:state:${address}`), kv.get(`agent:config:${address}`)]);
    return liveAgentOn(JSON.parse(state || "null"), JSON.parse(config || "null"));
  } catch { return null; }
}

/** Is a TWAP still working on this wallet? null = unread. */
export async function twapRunning(kv, address) {
  try { return JSON.parse((await kv.get(`twap:${address}`)) || "null")?.status === "ACTIVE"; } catch { return null; }
}
