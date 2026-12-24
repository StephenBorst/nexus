// ── How big a request body may be, checked before anything reads it ───────────────────────────────
// The signature gates at the top of the worker copy and parse every POST / PUT / DELETE body, so an
// unlimited body was memory and CPU anyone could spend. A declared size over the cap is refused unread; a
// body that declares none is read up to the cap and no further. Tests: requestBody.test.mjs.
export const BODY_MAX_DEFAULT = 1024 * 1024;
export const BODY_MAX_CHART = 2 * 1024 * 1024;
export const BODY_MAX_LAB = 10 * 1024 * 1024; // a whole Lab record travels in one save

export function bodyMax([area, name] = []) {
  if (area === "upload" && name === "chart") return BODY_MAX_CHART;
  return area === "lab" ? BODY_MAX_LAB : BODY_MAX_DEFAULT;
}

export const BODY_TOO_LARGE = Object.freeze({ error: "body_too_large", hint: "This request is too large. Nothing was changed." });

/**
 * Reads a COPY of the body as JSON, leaving the request itself unread for the route.
 * @param {Request} request
 * @param {string[]} parts  the URL path split on "/"
 * @returns {Promise<{ tooLarge: boolean, body: any }>} body = null when there is none, or it isn't JSON
 */
export async function peekJson(request, parts) {
  if (request.method === "GET" || request.method === "HEAD") return { tooLarge: false, body: null };
  const max = bodyMax(parts);
  if (Number(request.headers.get("content-length")) > max) return { tooLarge: true, body: null };
  try {
    const stream = request.clone().body;
    if (!stream) return { tooLarge: false, body: null };
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { reader.cancel().catch(() => {}); return { tooLarge: true, body: null }; }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    return { tooLarge: false, body: JSON.parse(new TextDecoder().decode(all)) };
  } catch { return { tooLarge: false, body: null }; }
}
