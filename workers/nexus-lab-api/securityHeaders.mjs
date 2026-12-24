// ── Security headers on every lab-api reply (applied once, in edgeFetch.mjs) ───────────────────────
// nosniff: a stored chart image or a JSON body is never run as a script or a page. HSTS: always https.
// A page (/share/*, /register-orderly-key, which asks for a wallet signature) can't be framed by another
// site. An SVG card opened on its own runs no script. A reply to a write is never cached.
// A header a route sets itself is kept. Tests: securityHeaders.test.mjs.
export function withSecurityHeaders(response, method = "GET") {
  const out = new Response(response.body, response);
  const h = out.headers;
  const add = (k, v) => { if (!h.has(k)) h.set(k, v); };
  add("X-Content-Type-Options", "nosniff");
  add("Strict-Transport-Security", "max-age=31536000");
  add("Referrer-Policy", "strict-origin-when-cross-origin");
  const type = (h.get("Content-Type") || "").toLowerCase();
  if (type.startsWith("text/html")) {
    add("X-Frame-Options", "DENY");
    add("Content-Security-Policy", "frame-ancestors 'none'");
  } else if (type.startsWith("image/svg+xml")) add("Content-Security-Policy", "script-src 'none'");
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") add("Cache-Control", "no-store");
  return out;
}
