// One request to the agent API that always ends (borst 2026-12-19, Paper-to-Live Hardening PR 2). Activate, Save,
// Arm and KILL used a bare fetch with no timeout: a slow or dropped answer left the button on "SAVING…" forever and
// never said whether the change went through. This aborts after AGENT_REQUEST_MS and reports one of three outcomes:
//   { ok: true, status, data }            the server answered 2xx
//   { ok: false, status, data, line }     the server answered and refused (its own hint when it gave one)
//   { ok: false, status: 0, unknown: true, line }  no answer: it MAY have gone through, so re-read before saying more
// Only the network request is timed: a wallet signature waits for the person. Tests: app/lib/agentRequest.test.mjs.

export const AGENT_REQUEST_MS = 20_000;

export const NO_ANSWER_LINE = "No answer from the server in time. It may have gone through: re-reading your agent now.";

export async function agentRequest(url, init = {}, { timeoutMs = AGENT_REQUEST_MS, fetchImpl = fetch, fallback = "The server refused the request." } = {}) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => ctrl?.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, { ...init, ...(ctrl ? { signal: ctrl.signal } : {}) });
  } catch {
    clearTimeout(timer);
    return { ok: false, status: 0, unknown: true, data: null, line: NO_ANSWER_LINE };
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  clearTimeout(timer);
  if (res.ok) return { ok: true, status: res.status, data };
  const hint = data && typeof data.hint === "string" && data.hint ? data.hint : null;
  return { ok: false, status: res.status, data, line: hint || fallback };
}
