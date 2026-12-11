// Cloudflare Pages Function for /proof/paper/:axis/autopsy: the autopsy's own title, description and link card in the
// HTML head (a shared post-mortem link), a real 404 for a read with no autopsy. Rules + tests: app/lib/seoGate.mjs
// (gateAutopsyPage, autopsyMeta) and app/lib/shadowLane.mjs (the words). Fail open: any error serves the plain app.
import { gateAutopsyPage } from "../../../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, params, env, next } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    return await gateAutopsyPage({ axis: params.axis, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
