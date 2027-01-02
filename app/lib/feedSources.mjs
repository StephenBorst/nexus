// The Lab feed's shared sources (Spine S2, borst 2026-12-11): ONE url, saved-copy key and check per board, so every
// component that reads the Wire, the table or the scoreboard watches the same entry in the one feed (app/lib/labFeed.mjs)
// and draws the same saved copy. Before, the Hero Table and the raw market table kept two copies of one reply under two
// keys, and the coin card, the Inspector and /proof each read on their own. Constants only; tested (labFeed.test.mjs).

export const API = "https://og.nexustradinglabs.com";

/** The Wire (GET /intel/wire): the Wire, the status bar, the paper toasts, the coin paper card + history. */
export const WIRE_URL = `${API}/intel/wire`;
export const WIRE_COPY = "nx_wire_last_v1";
export const wireOk = (b) => Array.isArray(b?.rows);

/** One coin's closed paper trades, after costs (GET /intel/paper-history/:coin): read while its drawer is open. */
export const historyUrl = (coin) => (coin ? `${API}/intel/paper-history/${encodeURIComponent(coin)}` : null);
export const historyOk = (b) => b?.ok === true && Array.isArray(b.strategies) && Array.isArray(b.trades);
export const HISTORY_EVERY_MS = 3 * 60_000; // the server's own build is good for 3 minutes

/** One coin's open interest on each venue (GET /intel/oi-venues/:coin): read while its drawer is open. */
export const oiVenuesUrl = (coin) => `${API}/intel/oi-venues/${encodeURIComponent(coin)}`;
export const oiVenuesOk = (b) => b?.ok === true && !!b.venues;
export const OI_VENUES_EVERY_MS = 5 * 60_000; // the series are hourly

/** Every market (GET /intel/table): the Hero Table, the raw market table and the drawer's Inspector sections. */
export const TABLE_URL = `${API}/intel/table`;
export const TABLE_COPY = "nx_table_last_v1";
export const tableOk = (b) => Array.isArray(b?.rows) && b.rows.length > 0;

/** Every fee on the liquid perps (GET /intel/mispriced): the full funding read in a coin's sheet, read once one is open. */
export const FEES_URL = `${API}/intel/mispriced`;
export const FEES_COPY = "nx_fees_last_v1";
export const feesOk = (b) => Array.isArray(b?.markets) && b.markets.length > 0;

/** The Macro board: US releases + dated events (GET /intel/calendar) and world events with their markets (GET /intel/catalysts-board). */
export const CALENDAR_URL = `${API}/intel/calendar`;
export const CALENDAR_COPY = "nx_calendar_last_v1";
export const calendarOk = (b) => Array.isArray(b?.events);
export const CATALYSTS_URL = `${API}/intel/catalysts-board`;
export const CATALYSTS_COPY = "nx_catalysts_last_v1";
export const catalystsOk = (b) => Array.isArray(b?.catalysts) && !b.error;
export const catalystsStamp = (b) => Date.parse(b?.asOf ?? "");

/** The scoreboard (GET /intel/axis-backtest): /proof and its studies page. It stamps its build as an ISO `asOf`. */
export const BOARD_URL = `${API}/intel/axis-backtest`;
export const BOARD_COPY = "nx_proof_board_last_v1";
export const boardOk = (b) => Array.isArray(b?.axes);
export const boardStamp = (b) => Date.parse(b?.asOf ?? "");

/** /proof's boards change at most hourly (the scoreboard is rebuilt at :53): read every 5 minutes while the tab shows. */
export const PROOF_EVERY_MS = 5 * 60_000;

/** The market story (GET /signals/story): the Lab's status bar, /proof's headline, the family radar (marketStory.mjs). */
export const STORY_URL = `${API}/signals/story`;
export const STORY_COPY = "nx_story_last_v3";
export const storyOk = (b) => b?.v === 1 && Array.isArray(b.windows) && Array.isArray(b.families) && Array.isArray(b.consensus?.items);
export const STORY_EVERY_MS = 3 * 60_000;

/** Positions open right now (GET /agents/live): the live alerts, and any strip that shows them. The server keeps its reply 30 s. */
export const LIVE_URL = `${API}/agents/live`;
export const LIVE_EVERY_MS = 30_000;
export const liveOk = (b) => Array.isArray(b?.positions);

/** A wallet's own calls (GET /theses/status/:wallet): the Wire's "Your call" rows and the table's ● dots. */
export const statusUrl = (wallet) => (wallet ? `${API}/theses/status/${encodeURIComponent(wallet)}` : null);
export const statusOk = (b) => Array.isArray(b?.calls);

/** The Lab snapshot (GET /lab/snapshot, Spine S3): the Strategy Shelf, every read block and the logged-out agent
 *  preview, in one request with per-part etags (labSnapshot.mjs). Paper counts move when a trade opens or closes: every
 *  2 minutes while the tab shows; an unchanged snapshot costs a bodiless 304. */
export const SNAPSHOT_URL = `${API}/lab/snapshot`;
export const SNAPSHOT_EVERY_MS = 2 * 60_000;

/** The Flow Map (GET /intel/flow): every table market by 4h price vs 4h open interest (app/lib/flowMap.mjs). */
export const FLOW_URL = `${API}/intel/flow`;
export const FLOW_COPY = "nx_flow_last_v1";
export const flowOk = (b) => Array.isArray(b?.points) && !(b?.unread || []).includes("markets");
