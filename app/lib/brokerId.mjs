/** Who Orderly credits an account's trades to. Orderly ties an account to one broker for good when it is created, so a wrong id
 *  here is volume we never get back. Set in public/config.js; when that file doesn't load, this is what the app runs on. */
export const BROKER_ID = "nexus_trading";

/** runtime = public/config.js, env = the build's own variable. "demo" is Orderly's test broker: only a local dev server may use it.
 *  @param {{ runtime?: string | null, env?: string | null, dev?: boolean }} [from] */
export function brokerIdFrom({ runtime, env, dev = false } = {}) {
  const id = runtime || env || BROKER_ID;
  return id === "demo" && !dev ? BROKER_ID : id;
}
