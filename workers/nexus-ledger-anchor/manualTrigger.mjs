// The two "run it now" links of this worker are the owner's: /anchor-now can spend gas, /monitor-now sends Telegram alerts.
// Header x-anchor-token = the worker secret ANCHOR_TRIGGER_TOKEN, never the URL. FAIL CLOSED: no secret, one under 16
// characters, or a wrong header = 401 and nothing runs. The crons never come through here. Tests: manualTrigger.test.mjs.
import { adminTokenOk } from "../../app/lib/funnel.mjs";

export const MANUAL_TRIGGERS = Object.freeze(["/anchor-now", "/monitor-now"]);
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });

/** @param {{ anchor: () => Promise<object>, monitor: () => Promise<object> }} jobs */
export async function handleManual(req, env, jobs) {
  const { pathname } = new URL(req.url);
  if (!MANUAL_TRIGGERS.includes(pathname)) return new Response("nexus-ledger-anchor: anchors the ledger root + ops monitoring");
  if (!adminTokenOk(req.headers.get("x-anchor-token"), env?.ANCHOR_TRIGGER_TOKEN)) return reply({ error: "unauthorized" }, 401);
  return reply(await (pathname === "/anchor-now" ? jobs.anchor() : jobs.monitor()).catch((e) => ({ ok: false, error: e.message })));
}
