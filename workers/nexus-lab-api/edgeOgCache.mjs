// ── Edge cache helper for /og/* share card PNGs & fonts ───────────────────────
// Shared between workers/nexus-lab-api/index.js and tests.
export const FONT_CACHE_URL = "https://og.nexustradinglabs.com/_internal/font/JetBrainsMono-Regular-v2.304.ttf";

export function isOgPngRoute(method, pathname) {
  if (method !== "GET") return false;
  const parts = String(pathname || "").split("/").filter(Boolean);
  if (parts.length === 0 || parts[0] !== "og") return false;
  const last = parts[parts.length - 1];
  return typeof last === "string" && last.endsWith(".png");
}

export function makeEdgeCacheKey(urlStr) {
  return new Request(urlStr, { method: "GET" });
}

export function shouldPutEdgeCache(response) {
  if (!response || response.status !== 200) return false;
  const ct = response.headers ? response.headers.get("content-type") : null;
  return typeof ct === "string" && ct.includes("image/png");
}
