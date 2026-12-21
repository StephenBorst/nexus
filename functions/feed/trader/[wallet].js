// Cloudflare Pages Function for /feed/trader/:wallet: the app with that trader's profile
// as its link card (traderMeta.mjs, applied by gateTraderPage in app/lib/seoGate.mjs).
// Fail open: any error serves the plain app exactly as before.
import { gateTraderPage } from "../../../app/lib/seoGate.mjs";

export async function onRequest(context) {
  const { request, env, next, params } = context;
  if (request.method !== "GET" && request.method !== "HEAD") return next();
  const loadApp = () => env.ASSETS.fetch(new Request(new URL("/", request.url)));
  try {
    return await gateTraderPage({ wallet: params.wallet, loadApp });
  } catch {
    try { return await loadApp(); } catch { return next(); }
  }
}
