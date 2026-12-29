// /xray is an alias of /analyze: answer 200 with the X-Ray page itself (its meta and frame), so a cold load shows at
// once; the router then moves the address bar to /analyze (app/pages/analyze/XrayAlias.tsx). Fail open to the plain app.
import { gateAnalyzePage } from "../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, env, next } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    const { search } = new URL(request.url);
    return await gateAnalyzePage({ pathname: "/analyze", search, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
