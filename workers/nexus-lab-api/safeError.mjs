// The worker's last-resort 500. The caller gets a fixed body; the error and its stack go to the log only
// (they used to ride the response: a stack trace and the error text, to any caller, with CORS open).
export function unhandledResponse(err, request) {
  try { console.error("[worker] unhandled:", request?.method, request?.url ? new URL(request.url).pathname : "", String(err?.stack || err)); } catch { /* logging must never throw */ }
  return new Response(JSON.stringify({ error: "internal_error" }), {
    status: 500,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

// A caught error that a route used to copy into its reply (String(e), e.message, e.stack). The detail goes to the log
// under the route's tag; the caller gets this fixed token, so an error body still reads as an error and never as a stack.
export const INTERNAL_ERROR = "internal_error";
export function logError(tag, err) {
  try { console.error("[" + tag + "]", String(err?.stack || err)); } catch { /* logging must never throw */ }
  return INTERNAL_ERROR;
}
