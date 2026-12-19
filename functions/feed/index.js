// Cloudflare Pages Function for /feed: the app with this page's own title, description and link card
// written into the HTML head (app/lib/routeMeta.mjs; ?board=x = the Verified X board's, xHandleMeta.mjs; applied by gateFeedPage in app/lib/seoGate.mjs).
// Fail open: any error serves the plain app exactly as before.
import { gateFeedPage } from "../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, env, next } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    const u = new URL(request.url);
    return await gateFeedPage({ pathname: u.pathname, search: u.search, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
