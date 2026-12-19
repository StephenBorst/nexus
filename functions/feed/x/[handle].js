// Cloudflare Pages Function for /feed/x/:handle: the app with that handle's record as its link card (xHandleMeta.mjs,
// applied by gateXHandlePage in app/lib/seoGate.mjs). Fail open: any error serves the plain app exactly as before.
import { gateXHandlePage } from "../../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, env, next, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    return await gateXHandlePage({ handle: params.handle, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
