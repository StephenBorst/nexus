// GET /signals/strategies: every running strategy, its setup and its paper record, in one public read (rules and words:
// app/lib/strategyList.mjs). Read-only, no auth, any site may read it. It has no numbers of its own: the record is
// GET /signals/story and the random comparison GET /intel/axis-backtest, both asked through this worker's own handlers, as
// /proof asks them. The story unread = 503. The comparison or Orderly's market list unread = null and named in `unread`.
import { json } from "./shared.mjs";
import { readPart } from "./routes-labsnapshot.mjs";
import { fundingPeriods } from "./marketFunding.mjs";
import { strategyList } from "../../app/lib/strategyList.mjs";

const defaultCache = () => { try { return globalThis.caches?.default || null; } catch { return null; } };
const pickStory = (status, b) => (status === 200 && Array.isArray(b?.board?.rows) ? { builtAt: b.builtAt, board: { rows: b.board.rows }, luck: b.luck } : null);
/** The scoreboard is ~380 KB; this list needs what /proof's Vs random reads: the separate bets and the share beaten (separateBets.mjs). */
const pickRandom = (status, b) => (status === 200 && Array.isArray(b?.pipeline?.reads)
  ? { pipeline: { reads: b.pipeline.reads.map((r) => ({ axis: r.axis, numbers: { bets: r.numbers?.bets ?? null } })) } } : null);

/** @param {{ dispatch: (path: string) => Promise<Response>, waitUntil?: (p: Promise<unknown>) => void, cache?: any, timeoutMs?: number }} deps */
export async function handleStrategies(parts, request, env, { dispatch, waitUntil, cache = defaultCache(), timeoutMs, periods = fundingPeriods }) {
  if (!(parts[0] === "signals" && parts[1] === "strategies" && parts.length === 2 && request.method === "GET")) return null;
  const deps = { dispatch, waitUntil, cache, timeoutMs, ttlS: 60 };
  const [story, random, listed] = await Promise.all([
    readPart("strategies.story", "/signals/story", pickStory, deps),
    readPart("strategies.random", "/intel/axis-backtest", pickRandom, deps),
    periods(env.LAB_STORE), // its keys = the markets Orderly lists; never throws, unread = null
  ]);
  const body = story.data ? strategyList(story.data, random.data ?? null, { listed }) : null;
  const res = body ? json(body, request) : json({ error: "strategies_unread", hint: "The paper records couldn't be read. Try again in a minute." }, request, 503);
  res.headers.set("Access-Control-Allow-Origin", "*"); // the same answer for every origin, like /signals/story
  return res;
}
