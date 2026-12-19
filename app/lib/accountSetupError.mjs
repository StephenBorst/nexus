// Account setup errors, in words (cold-phone audit 2026-12-19). Orderly's connect dialog turns EVERY failed
// "Create account" / "Enable trading" into "Something went wrong" (ui-connector paseErrorMsg drops the reason),
// so a fresh wallet that fails three times leaves no clue for the trader or for us. The SDK's createAccount /
// createOrderlyKey throw `new Error(res.message)` with Orderly's own reason: we show THAT, once, beside the
// generic toast, and keep the last one on the device for "copy error details".

export const SETUP_STEPS = { createAccount: "Create account", createOrderlyKey: "Enable trading" };
export const LAST_SETUP_ERROR_KEY = "nx_last_setup_error_v1";

const MAX_REASON = 160;

function rawMessage(err) {
  if (err == null) return "";
  if (typeof err === "string") return err;
  if (typeof err.message === "string") return err.message;
  try { return String(err); } catch { return ""; }
}

// A wallet refusal is already said by Orderly ("User rejected"); nothing to add.
export function isUserRejection(err) {
  const code = err && (err.code ?? err?.cause?.code);
  if (code === 4001 || code === "ACTION_REJECTED") return true;
  return /reject|denied|cancel+ed by user/i.test(rawMessage(err));
}

// One plain line, or null when there is nothing to add. Never "Something went wrong".
export function setupErrorText(step, err) {
  if (err === -1 || isUserRejection(err)) return null;
  const label = SETUP_STEPS[step] || "Account setup";
  let reason = rawMessage(err).replace(/\s+/g, " ").trim();
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(reason)) {
    return `${label} didn’t reach Orderly (network). Your signature moved no money. Check the connection and try again.`;
  }
  if (!reason) reason = "Orderly gave no reason";
  if (reason.length > MAX_REASON) reason = `${reason.slice(0, MAX_REASON - 1)}…`;
  return `${label} refused by Orderly: ${reason}. Your signature moved no money.`;
}

// What the device keeps (no signature, no key: only step, reason, wallet kind, time).
export function setupErrorRecord(step, err, { at, connector, chainId } = {}) {
  return {
    step,
    reason: rawMessage(err).slice(0, 400),
    connector: typeof connector === "string" ? connector.slice(0, 60) : null,
    chainId: Number.isFinite(chainId) ? chainId : null,
    at: Number.isFinite(at) ? at : null,
  };
}
