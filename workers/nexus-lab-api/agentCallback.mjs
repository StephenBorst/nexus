// ── An agent's push-callback settings: what a public read shows, what a save keeps ─────────────────
// `config.webhookSecret` signs every callback exec POSTs to `config.callbackUrl`. Whoever holds the secret
// can send that endpoint a trade event that checks out, so neither field leaves the server:
//   • a read carries `callbackSet: true` in their place (publicAgentConfig), saved strategies carry nothing;
//   • a save that sends the config back with that mark keeps what is stored (keepCallback). `callbackUrl: ""`
//     turns callbacks off, and a save with neither field nor mark removes them, as it always did.
// Exec still reads both from the stored config. Tests: agentCallback.test.mjs.
import { readJsonStrict, SeriesUnread } from "./strictRead.mjs";

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function split(config) {
  const { webhookSecret, callbackUrl, callbackSet, ...rest } = config;
  return { webhookSecret, callbackUrl, callbackSet, rest };
}

/** The config any reader may see. null stays null. */
export function publicAgentConfig(config) {
  if (!config || typeof config !== "object") return config ?? null;
  const { callbackUrl, rest } = split(config);
  return callbackUrl ? { ...rest, callbackSet: true } : rest;
}

/** A saved strategy without its author's callback settings: they belong to the agent, not to the rules. */
export function publicStrategy(s) {
  if (!s || typeof s !== "object" || !s.config || typeof s.config !== "object") return s;
  return { ...s, config: split(s.config).rest };
}
export const publicStrategies = (list) => (Array.isArray(list) ? list.map(publicStrategy) : []);

/**
 * The config to store for a save. The stored config is read only when the save leans on it.
 * @param {any} kv
 * @param {string} address
 * @param {any} incoming
 * @returns {Promise<{ ok: true, config: any } | { ok: false, status: number, body: object }>}
 */
export async function keepCallback(kv, address, incoming) {
  if (!incoming || typeof incoming !== "object") return { ok: true, config: incoming };
  const { callbackSet, rest, ...sent } = split(incoming);
  let { callbackUrl, webhookSecret } = sent;
  if (has(incoming, "callbackUrl") && !callbackUrl) return { ok: true, config: rest }; // switched off
  if (callbackSet === true && (!callbackUrl || !webhookSecret)) {
    let stored;
    try { stored = await readJsonStrict(kv, `agent:config:${address}`); }
    catch (e) {
      if (!(e instanceof SeriesUnread)) throw e;
      return { ok: false, status: 503, body: { error: "config_unread", hint: "Couldn’t read your saved callback settings. Nothing was changed: try again." } };
    }
    // A new address needs its own secret: the stored one is only ever kept for the address it was set with.
    if (!webhookSecret && (!callbackUrl || callbackUrl === stored?.callbackUrl)) webhookSecret = stored?.webhookSecret;
    if (!callbackUrl) callbackUrl = stored?.callbackUrl;
  }
  if (!callbackUrl) return { ok: true, config: rest };
  return { ok: true, config: { ...rest, callbackUrl, ...(webhookSecret ? { webhookSecret } : {}) } };
}
