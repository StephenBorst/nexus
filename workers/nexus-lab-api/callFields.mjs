// ── What a stored call may hold ───────────────────────────────────────────────────────────────
// The one list of fields a call, a journal and a profile may carry. Anything not named here is dropped: on the way in (labWrite.mjs, so it
// is never stored) and on the way out (/feed, /lab, /thesis, so an old row that already holds one can't show it).
// Before 2027-01-02 a save dropped three named fields and kept the rest. A list of bad names can't keep up with what a client may send (a key,
// a token, anything), so this is a list of good ones. A new call field is added HERE first, or it is silently not saved.
//
// Values are checked for shape too: a plain field holds text, a number, true / false or null, never an object something could hide in.
// Pure. Tested in callFields.test.mjs.
import { SERVER_FIELDS } from "./callLock.mjs";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPlain = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);

const PLAIN = (v) => (isPlain(v) ? v : undefined);
const PLAIN_LIST = (v) => (Array.isArray(v) ? v.filter(isPlain) : undefined);
const SHAPE = (fields) => (v) => (v === null ? null : isObj(v) ? pick(v, fields) : undefined);
const plainFields = (...names) => Object.fromEntries(names.map((n) => [n, PLAIN]));

/** The named fields of `obj`, each through its own check, in the order they came. */
function pick(obj, fields) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!Object.hasOwn(fields, k)) continue;
    const kept = fields[k](v);
    if (kept !== undefined) out[k] = kept;
  }
  return out;
}

/** Every field of a call: what the app and our own callers write, then what only the server writes. */
export const CALL_FIELDS = Object.freeze({
  // the server's own stamps (callLock.mjs); the ones that aren't plain are given their shape below
  ...plainFields(...SERVER_FIELDS),
  planFlags: PLAIN_LIST,
  publishMark: SHAPE(plainFields("px", "at", "src", "last", "stated")),
  publishLens: SHAPE({
    ...plainFields("smartSide", "smartL", "smartS", "stretched", "fundAnnual", "at"),
    regime: SHAPE(plainFields("trend", "vol", "macro", "rv", "builtAt")),
  }),
  // the call
  ...plainFields(
    "id", "symbol", "direction", "entryPrice", "stopLoss", "takeProfit1", "takeProfit2",
    "exitPlan", "timeStopH", "fillWithinH", "createdAt", "clientCreatedAt", "status", "isPublic", "holdersOnly",
    "riskPercent", "accountSize", "positionSize", "leverage", "riskReward", "actualPnl",
    "fundingRate", "fundingCost8h", "fundingCost24h", "fundingCost72h",
    "notes", "catalyst", "targetWindow", "lossReason", "chartUrl", "pfp", "displayName",
    "onChainId", "onChainTxHash", "copiedFromWallet", "copiedFromId", "startedFrom", "sourcePost",
  ),
  chartUrls: PLAIN_LIST,
  baseRateAtEntry: SHAPE(plainFields("hitRate", "expectancyR", "revertedPct", "samples", "tier")),
  updates: (v) => (Array.isArray(v) ? v.filter(isObj).map((u) => pick(u, UPDATE_FIELDS)) : undefined),
  // our own callers (logic.mjs, app/lib/readHouseCall.mjs, app/lib/sealedFire.mjs)
  ...plainFields("source", "sealedRead", "houseRead", "coin", "category", "rationale", "fundingVerdict", "horizonDays"),
});
const UPDATE_FIELDS = plainFields("at", "kind", "price", "sizePct", "note"); // app/lib/lifecycle.mjs
// A bot's own trade on the feed (nexus-agent-exec publishAgentEntry / publishAgentClose), and a closed call's row (resolutions.mjs).
const AGENT_ROW_FIELDS = { ...CALL_FIELDS, ...plainFields("strategy", "exitPrice", "closedAt") };
const RESOLUTION_FIELDS = plainFields("kind", "wallet", "thesisId", "symbol", "direction", "outcome", "r", "message", "createdAt");
const PROFILE_FIELDS = plainFields("pfp", "displayName", "bio");

/** A call with only the fields a call may hold. Not a call at all = returned as it came (every reader skips those). */
export const cleanCall = (t) => (isObj(t) ? pick(t, CALL_FIELDS) : t);
export const cleanAgentRow = (t) => pick(isObj(t) ? t : {}, AGENT_ROW_FIELDS);
export const cleanResolution = (t) => pick(isObj(t) ? t : {}, RESOLUTION_FIELDS);
export const cleanProfile = (p) => pick(isObj(p) ? p : {}, PROFILE_FIELDS);

/** The journal: a day ("2026-9-27", app/lib/pnlCalendar.mjs dayKey) → what was written that day. */
export function cleanNotes(notes) {
  const out = {};
  for (const [day, text] of Object.entries(isObj(notes) ? notes : {})) if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(day) && typeof text === "string") out[day] = text;
  return out;
}

/** A wallet's whole Lab record: its calls and its journal, nothing beside them. */
export const cleanLabRecord = (r) => ({ theses: Array.isArray(r?.theses) ? r.theses.map(cleanCall) : [], notes: cleanNotes(r?.notes) });
