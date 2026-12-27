// ── Two passes a minute: live agents first, paper bots on their own (borst 2026-12-26, Tier 1 PR F) ─────────────
// One run used to go through every wallet in the order it joined, so an agent holding real money could wait behind 60 paper
// bots, share their time and request limits, and stop with them. Now the every-minute run handles whatever touches real
// money and nothing else before it; paper bots run on their own schedule, which Cloudflare starts as a separate run.
//
// A new schedule can take 15 minutes to start and miss runs until then (Cloudflare's docs), and a paper record must not lose
// minutes. So whoever gets there first claims the paper pass from the lock worker (strongly consistent, KV isn't): normally its
// own schedule; if nobody holds the claim PAPER_TAKEOVER_MS into the live run, that run does it, after its own work.
//
// Cloudflare starts each schedule at its own second of the minute, so the claim can't assume who comes first. A paper run that
// finds it taken WAITS for it and then holds it for longer, which shuts the live run out from the next minute on. Turning it
// away instead kept its schedule out for good: the live run covered at second 50 and the claim was still held when the paper
// schedule came (71 minutes on 2026-12-26, no pass missed).
import { isHousePaper } from "../../app/lib/housePaper.mjs";
import { isDryRun } from "../../app/lib/dryRun.mjs";

export const LIVE_CRON = "* * * * *";
/** Every minute, written as two schedules (even, odd): their names must differ from the live one, that is how a run knows its job. */
export const PAPER_CRONS = Object.freeze(["*/2 * * * *", "1-59/2 * * * *"]);
export const PAPER_BEAT_KEY = "ops:exec:paper:heartbeat"; // stamped by whichever run does the paper pass
export const PAPER_OWN_BEAT_KEY = "ops:exec:paper:own:heartbeat"; // only by its own schedule: a dead one, covered by the live run for good, must not read as fine
export const PAPER_TAKEOVER_MS = 10_000;
export const PAPER_CLAIM_MS = 45_000; // the live run's: free again before its next turn, so a dead schedule is covered every minute
export const PAPER_OWN_CLAIM_MS = 55_000; // the schedule's own: just under a minute, so the live run finds it taken
export const PAPER_WAIT_MS = 110_000; // two claims long, so a paper run gets its turn even behind another one
export const PAPER_RETRY_MS = 2_000;

/** Which pass a run does. Anything but a paper schedule is the live run: an unknown one must never leave real money unmanaged. */
export const isPaperRun = (cron) => PAPER_CRONS.includes(cron);

/**
 * Does this wallet belong to the live pass? Only a wallet that is surely paper is left to the paper pass: a paper or dry run config, and
 * nothing of a live run still open (a position, a trade to save, a stop to cancel). Unreadable or missing = live.
 */
export function needsLivePass(address, stateRaw, configRaw) {
  if (isHousePaper(address)) return false;
  let state, config;
  try { state = JSON.parse(stateRaw); config = JSON.parse(configRaw); } catch { return true; }
  const dry = isDryRun(config);
  if (!state || (config?.mode !== "PAPER" && !dry)) return true;
  // A dry run can't cancel an old stop (it opens no key), so one left over doesn't hold it here for good.
  return (!!state.current_position && state.current_position.paper !== true) || !!state.unsaved_trades?.length || (!dry && !!state.backstop_cleanup?.length);
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * The paper pass's claim. Its own schedule waits for one that is taken, and still runs with the lock down (nothing it does
 * needs one). The live run never waits, and takes over only on a claim it really got: two passes never run side by side.
 * @param {(ttlMs: number) => Promise<object | null>} claim holdLease: null = taken, throws = the lock can't be reached
 */
export async function paperPassMine(claim, ownSchedule, sleep = realSleep) {
  try {
    if (!ownSchedule) return !!(await claim(PAPER_CLAIM_MS));
    for (let waited = 0; ; waited += PAPER_RETRY_MS) {
      if (await claim(PAPER_OWN_CLAIM_MS)) return true;
      if (waited >= PAPER_WAIT_MS) return false;
      await sleep(PAPER_RETRY_MS);
    }
  } catch { return ownSchedule; }
}
