// ── Switching an agent off, as exec runs it: KILL (agent:kill:{addr}) and DEACTIVATE (agent:stop:{addr}, agentStop.mjs) ──
// KILL = close the open position, then stop the agent and delete its key. In that order: the key is what places the close,
// so it is deleted only once the account is flat.
//
// Before 2026-11-06 the route deleted the key and dropped the wallet from agent:users itself, so exec
// never saw the flag and couldn't have closed anyway; and this branch read `config` before it was
// defined (a ReferenceError every tick). A killed live position sat open with no stop at all.
//
// A close Orderly doesn't confirm keeps the flag and the key, and is tried again every tick until it is confirmed (borst
// 2026-12-26: it used to give up after ten tries, delete the key and leave the position open). The owner AND the ops chat are
// told at the tenth try, then once an hour. One case can't be retried: no key stored at all. Then nothing here can close it,
// so the agent stops, the record stays, and both are told to close it by hand.
// Pure orchestration: every side effect is an injected `io`.

export const KILL_ALERT_AT = 10; // tries (about minutes) before anyone is told it isn't going through
export const KILL_ALERT_EVERY = 60;

/**
 * @param {object} p
 * @param {object} p.state   the agent state (mutated: active, current_position, kill_* fields)
 * @param {object} p.io      { close(): Promise<void>  (closePosition with reason KILLED; clears
 *                             state.current_position only on a confirmed close),
 *                             recover?(): Promise<"clear"|"opened"|"wait"> (an entry order a dead tick left unsettled),
 *                             hasKey?(): Promise<boolean>  (false = no key record is stored at all),
 *                             saveState(state), clearFlag(), clearDirective(), deleteKey(),
 *                             alert(text)  (owner + ops), notify(text)  (owner),
 *                             sweep?(): Promise<Array<{id, symbol}>>  (retries the queued backstop cancels,
 *                             state.backstop_cleanup, with the key; returns what still rests) }
 * @returns {Promise<{ outcome: "DONE" | "RETRY" | "NO_KEY", attempts: number }>}
 */
export async function runKill({ state, io }) {
  if (!state.current_position && typeof io.recover === "function") {
    let r;
    try { r = await io.recover(); } catch { r = "wait"; } // "opened" puts the position on state: closed below
    if (r === "wait") return again(state, io, () => `🚨 <b>Kill: an entry may still be open</b>\nThe agent sent an order just before the kill and Orderly hasn't said what became of it after ${state.kill_attempts} tries. It opens nothing and keeps asking every minute. Check your positions on the Trade page now.`);
  }
  if (state.current_position) {
    try { await io.close(); } catch { /* an error is an unconfirmed close: tried again */ }
    const p = state.current_position;
    if (p) {
      const tk = String(p.symbol || "").replace("PERP_", "").replace("_USDC", "");
      const rest = p.backstop?.trigger && !p.backstop.foreign ? ` Its exchange backstop stop is still resting at $${p.backstop.trigger}.` : "";
      let keyed = true;
      if (typeof io.hasKey === "function") { try { keyed = (await io.hasKey()) !== false; } catch { keyed = true; } }
      if (!keyed) {
        const attempts = (Number(state.kill_attempts) || 0) + 1;
        p.key_gone = p.key_gone || { at: Date.now() }; // the Agent tab keeps saying it (agentTrouble.mjs)
        await finish(state, io); // the record stays: it is a real open position
        await safe(() => io.alert(`🚨 <b>Kill: couldn't close ${p.direction || ""} ${tk}</b>\nThe agent has no trading key any more, so it can't place the close. It is stopped.${rest} Close it yourself on the Trade page now.`));
        return { outcome: "NO_KEY", attempts };
      }
      return again(state, io, () => `🚨 <b>Kill: ${p.direction || ""} ${tk} still isn't closed</b>\nOrderly hasn't confirmed the close after ${state.kill_attempts} tries. The agent opens nothing and tries again every minute.${rest} Close it yourself on the Trade page now. If your trading key has expired, register a new one in Settings: the agent uses it at once.`);
    }
  }
  const attempts = Number(state.kill_attempts) || 0;
  await switchOff({ state, io, name: "Kill" });
  return { outcome: "DONE", attempts };
}

/** Flat, with nothing left to settle: sweep old stops with the key, then stop the agent and delete the key. */
export async function switchOff({ state, io, name }) {
  await sweepStale(state, io, name);
  await finish(state, io);
}

// Not done: the flag and the key stay for the next tick. Said at KILL_ALERT_AT tries, then every KILL_ALERT_EVERY.
async function again(state, io, text) {
  const attempts = state.kill_attempts = (Number(state.kill_attempts) || 0) + 1;
  await io.saveState(state);
  if (attempts >= KILL_ALERT_AT && (attempts - KILL_ALERT_AT) % KILL_ALERT_EVERY === 0) await safe(() => io.alert(text()));
  return { outcome: "RETRY", attempts };
}

// A backstop whose cancel didn't go through sits in state.backstop_cleanup, normally retried before
// the next entry. Switching off deletes the key, so there is no next entry: retry now, with the key, and tell
// the owner about any still resting (a position stop left on a flat market closes their next
// position there). The same for a market whose resting exits couldn't be read right after its trade closed (state.leftovers).
async function sweepStale(state, io, name) {
  if (typeof io.sweep !== "function" || !((state.backstop_cleanup || []).length || (state.leftovers || []).length)) return;
  let left;
  try { left = await io.sweep(); } catch { left = [...(state.backstop_cleanup || []), ...(state.leftovers || [])]; }
  if (!Array.isArray(left) || !left.length) return;
  const where = [...new Set(left.map((it) => String(it.symbol || "").replace("PERP_", "").replace("_USDC", "")))].join(", ");
  await safe(() => io.notify(`⚠️ <b>${name}: an old backstop stop may still rest on ${where}</b>\nThe agent couldn't cancel it and its key is now removed. Cancel it on the Trade page (TP/SL orders) before you trade ${where} on this account.`));
}

async function finish(state, io) {
  state.active = false;
  state.kill_requested = false;
  state.off_at = Date.now();
  delete state.kill_attempts;
  delete state.stopping;
  await io.saveState(state);   // first: a crash after this re-runs an idempotent finish next tick
  await io.clearFlag();
  await io.clearDirective();   // an armed directive goes with it
  await io.deleteKey();
}

async function safe(fn) { try { await fn(); } catch { /* best-effort */ } }
