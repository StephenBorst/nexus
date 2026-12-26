// GET /24h-stats (/stats), /mark-price, /funding-rate ?symbol=BTC: one market from Orderly's public API. No auth, read
// only, writes nothing but fundingPeriods' own cache. What each reply says, and its units: app/lib/marketStats.mjs.
import { json } from "./shared.mjs";
import { logError } from "./safeError.mjs";
import { orderlyGet } from "./orderlyGet.mjs";
import { fundingPeriods } from "./marketFunding.mjs";
import { marketSymbol, markPriceReply, statsReply, fundingReply } from "../../app/lib/marketStats.mjs";

const ORDERLY = "https://api-evm.orderly.org/v1/public";
const ROUTES = {
  "mark-price": { path: "futures", funding: false, reply: markPriceReply },
  "24h-stats": { path: "futures", funding: true, reply: statsReply },
  "funding-rate": { path: "funding_rate", funding: true, reply: fundingReply },
};
const INVALID_SYMBOL = -1005; // Orderly's own "invalid symbol"

export async function handleMarketData(name, request, env, { get = orderlyGet } = {}) {
  const route = ROUTES[name], q = new URL(request.url).searchParams;
  const raw = q.get("symbol") || q.get("sym") || "";
  if (!raw) return json({ error: `symbol required — GET /${name}?symbol=BTC` }, request, 400);
  const symbol = marketSymbol(raw);
  if (!symbol) return json({ error: "symbol not found", symbol: raw.slice(0, 40) }, request, 404);
  let body, periods = null;
  try {
    [body, periods] = await Promise.all([
      get(`${ORDERLY}/${route.path}/${symbol}`, { tries: 2, httpErrors: "return" }),
      route.funding ? fundingPeriods(env.LAB_STORE, { get }) : null, // never throws: unread = null
    ]);
  } catch (e) {
    logError(`${name}-fetch-failed`, e);
    return json({ error: "market data unread", hint: "Orderly didn't answer. Try again in a few seconds.", symbol }, request, 502);
  }
  // Only Orderly saying so makes a market unknown. Any other refusal is a failed read, never "not found".
  if (body?.success === true && body.data) return json(route.reply(body.data, symbol, periods?.[symbol]), request);
  if (body?.success === true || body?.code === INVALID_SYMBOL) return json({ error: "symbol not found", symbol }, request, 404);
  logError(`${name}-refused`, new Error(String(body?.message || "no message").slice(0, 80)));
  return json({ error: "market data unread", hint: "Orderly refused the read. Try again in a few seconds.", symbol }, request, 502);
}
