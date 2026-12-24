// GET /intel/paper-history/:coin — the coin drawer's PAPER HISTORY, after costs (rules app/lib/paperHistory.mjs). Read when a
// drawer opens, never on the Wire's one-minute poll. Same records, funding and fee rate as /signals/story (its own readers),
// so the drawer and /proof can't print different money. ONE build holds every coin and is stored for as long as the story is
// fresh; a request takes its coin's slice, so asking about many coins (or made-up ones) costs no extra build.
// Read-only; a mostly unread build is served and never stored. Unread claims fail it: 503, never an empty history.
import { swrServe } from "./swrCache.mjs";
import { readBots, readFunding, STORY_FRESH_MS, STORY_MAX_UNREAD } from "./routes-story.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { readVolAt } from "./closeWrapVol.mjs";
import { json } from "./shared.mjs";
import { paperFeeRate } from "../../app/lib/paperCosts.mjs";
import { paperHistory, coinHistoryReply } from "../../app/lib/paperHistory.mjs";

export const PAPER_HISTORY_KEY = "paper:history:v1";

export async function composePaperHistory(env, { now = Date.now() } = {}) {
  const bots = await readBots(env, await readPaperClaims(env));
  const [fundingBySymbol, volAt] = await Promise.all([readFunding(env, bots), readVolAt(env)]);
  return paperHistory({ bots, fundingBySymbol, feeBps: paperFeeRate(env.PAPER_TAKER_FEE_BPS).feeBps, volAt, now });
}

export async function handlePaperHistory(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "paper-history" && parts[2] && parts.length === 3 && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  try {
    const { body } = await swrServe({ kv: env.LAB_STORE, key: PAPER_HISTORY_KEY, now, freshMs: STORY_FRESH_MS, waitUntil: deps.waitUntil || null,
      keep: (o) => o.unread.length <= STORY_MAX_UNREAD, compose: () => composePaperHistory(env, { now }) });
    return json(coinHistoryReply(body, decodeURIComponent(parts[2]).slice(0, 32)), request);
  } catch (e) {
    console.error("[paper-history] unread:", String(e?.message || e));
    return json({ ok: false, error: "history_unread" }, request, 503);
  }
}
