// Cloudflare Pages Function for /lab: the app with this page's own title, description and link card
// written into the HTML head (app/lib/routeMeta.mjs), plus the Lab's top drawn as a fixed layer before the app
// boots (GET /lab/boot → app/lib/labBootSnapshot.mjs, applied by gateLabPage in app/lib/seoGate.mjs).
// Fail open: any error serves the plain app exactly as before.
import { gateLabPage } from "../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, env, next } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    return await gateLabPage({ pathname: new URL(request.url).pathname, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
