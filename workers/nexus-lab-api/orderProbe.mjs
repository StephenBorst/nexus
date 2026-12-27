// ── What does Orderly say about an order that was never sent? (borst 2026-12-27) ─────────────────────────────────────────────
// After a lost reply exec asks Orderly for the order by our own id, and takes one answer as "no such order": saysMissing
// (nexus-agent-exec/orderlyLine.mjs). It was written from Orderly's documentation. This asks for an id nobody ever used, once, signed
// with the wallet's own key, and hands back the raw status, code and message beside what exec would make of them.
// ONE GET request. It places, changes and cancels nothing. Asked for only by tools/live-check.mjs (POST /agent/:a/live-check {probe:true});
// going live never asks it and never waits for it.
import bs58 from "bs58";
import { saysMissing } from "../nexus-agent-exec/orderlyLine.mjs";
import { orderlyHeaders, orderlyKeyOf } from "./v2Keys.mjs";

export const PROBE_ID = "nexus-probe-nonexistent-0";
export const PROBE_PATH = `/v1/client/order/${PROBE_ID}`;
const PROBE_MS = 5_000;

/**
 * What exec makes of a reply, as orderlyRequest + orderIo.find read it. "missing" = no such order; "limited" = a 429; "found" = an order
 * under an id nobody used; "unclear" = anything else, so exec would go on to the order list.
 */
export function readProbe(status, text) {
  let body = null;
  try { body = JSON.parse(text); } catch { /* a page, not an answer */ }
  const known = status === 429 ? "limited" : saysMissing(body) ? "missing" : status < 500 && body?.success === true ? "found" : "unclear";
  const plain = (v) => String(v).replace(/[^\x20-\x7e]/g, " ").slice(0, 160);
  return { status, code: Number.isFinite(Number(body?.code ?? NaN)) ? Number(body.code) : null, message: body ? (body.message == null ? null : plain(body.message)) : plain(text), known };
}

/** @param {{ secret: string, accountId: string }|{ unread: true }|null} creds  storedCreds' answer. null = there was no key to ask with. */
export async function probeUnknownOrder(creds, { base = "https://api-evm.orderly.org", fetchImpl = fetch, timeoutMs = PROBE_MS } = {}) {
  if (!creds || creds.unread) return null;
  try {
    const secret = String(creds.secret).replace(/^ed25519:/, "");
    const headers = await orderlyHeaders({ seed: bs58.decode(secret), orderlyKey: await orderlyKeyOf(secret), accountId: creds.accountId, method: "GET", path: PROBE_PATH });
    const res = await fetchImpl(`${base}${PROBE_PATH}`, { method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) });
    return { path: PROBE_PATH, ...readProbe(res.status, await res.text()) };
  } catch (e) {
    console.error("[live-check] unknown-order probe:", e?.message);
    return { path: PROBE_PATH, status: null, code: null, message: null, known: "no_answer" };
  }
}
