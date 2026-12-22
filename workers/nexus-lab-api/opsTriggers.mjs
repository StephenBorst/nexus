// The three "run this job now" links are the owner's, not the public's (borst 2026-12-22). They had no auth at all:
//   GET /signals/deliver-now (?send=1 pushes the Telegram signal; without it, the dry run lists our subscriber count)
//   GET /theses/grade-now    (a full grading pass over every Lab record)
//   /smart/refresh           (any method; pulls Hyperliquid's 33 MB leaderboard)
// They now need header x-admin-token = the worker secret FUNNEL_ADMIN_TOKEN, the same owner token GET /admin/funnel uses.
// Fail closed: no secret, a short one or a wrong header = 401 and nothing runs. index.js asks this before any route.
// The cron never comes through here: scheduled() calls gradePublicTheses / deliverSignals / refreshSmartSeed directly.
import { adminTokenOk } from "../../app/lib/funnel.mjs";

export const OPS_TRIGGERS = Object.freeze(["signals/deliver-now", "theses/grade-now", "smart/refresh"]);

/** null = not one of the three, or the owner's token is right; else { status, body } to answer with. */
export function opsTriggerRefusal(parts, request, env) {
  if (!OPS_TRIGGERS.includes(`${parts?.[0]}/${parts?.[1]}`)) return null;
  if (adminTokenOk(request.headers.get("x-admin-token"), env?.FUNNEL_ADMIN_TOKEN)) return null;
  return { status: 401, body: { error: "unauthorized" } };
}
