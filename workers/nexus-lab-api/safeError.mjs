// The worker's last-resort 500. The caller gets a fixed body; the error and its stack go to the log only
// (they used to ride the response: a stack trace and the error text, to any caller, with CORS open).
export function unhandledResponse(err, request) {
  try { console.error("[worker] unhandled:", request?.method, request?.url ? new URL(request.url).pathname : "", String(err?.stack || err)); } catch { /* logging must never throw */ }
  return new Response(JSON.stringify({ error: "internal_error" }), {
    status: 500,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}
