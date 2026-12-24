// GET /intel/wire — the Wire (rules app/lib/wire.mjs, borst 2026-11-20): one stream of what changed, from boards the
// worker already serves, read in-process through its own handler: the news wire, the bell (registered reads' paper
// trades, funding past its line, the trend row, wallet tier changes), every registered read's paper run (house runs
// included), tracked wallets' moves (/smart/events), graded calls (/calls/pulse) and what's scheduled in the next 12h
// (/intel/calendar). Read-only, 60 s cache. A board that fails drops its rows and is named in `unread`.

import { swrServe } from "./swrCache.mjs";
import { readRows } from "../../app/lib/signals.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { coinRuns, coinHistory, finishCoinHistory, historyShort, lastPaperEvents } from "../../app/lib/wirePipeline.mjs";
import { pipelineStatus } from "../../app/lib/wireStatus.mjs";
import { withCloseWrapsWire } from "../../app/lib/paperCloseWrap.mjs";
import { readVolAt } from "./closeWrapVol.mjs";
import { newsRows, bellRows, walletRows, callRows, upcomingRows, wireStream, nextSeen } from "../../app/lib/wire.mjs";
import { readNews } from "./routes-news.mjs";
import { releasedView, releasedRows } from "../../app/lib/macroPrints.mjs";
import { readReleases } from "./macroResolve.mjs";
import { surgeWireRows } from "../../app/lib/volumeSurge.mjs";
import { SURGE_STATE_KEY } from "./surgeWatch.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { json } from "./shared.mjs";

export const WIRE_CACHE_KEY = "intel:wire:v10"; // v10 (2026-12-24): `coinHistory` + `strategies` (wins, losses, net R each, newest trades) and `coinHistoryShort`; v9 (2026-12-23): `pipeline` = running / live / stopped counts, no stage or verdict rows; v8 (2026-12-11): + SURGE rows (the 15m volume surge track, BTC / ETH / SOL, graduated from shadow, borst); v7 (2026-12-10): − `runs` (the paper peeks; open runs live on the Hero Table, borst); v6 (2026-12-04): + `summary` on each released cluster (the stored brief); v5 (2026-12-04): + `released` (macro prints out in the last 18h, macroPrints.mjs) + MACRO stream rows; v4 (2026-11-30): + `coinHistory` (closed paper trades per coin); v2 (2026-11-29): + `pipeline` (the board's own counts) + `runs` (paper peeks); v3: + `coins` (paper on one coin) + `paperRecent` (the quiet state)
export const WIRE_SEEN_KEY = "intel:wire:seen:v1";
export const WIRE_TTL_MS = 60_000;
const SOURCE_TIMEOUT_MS = 8_000;

export async function readBoard(dispatch, path, timeoutMs) {
  let timer;
  try {
    const res = await Promise.race([dispatch(path), new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); })]);
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Every registered read's paper run (own wallet, claim or house run), by axis; one that fails is left out. */
export async function readPaperRuns(dispatch, timeoutMs = SOURCE_TIMEOUT_MS) {
  const axes = REGISTERED_READS.map((r) => r.axis);
  const runs = await Promise.all(axes.map((a) => readBoard(dispatch, `/signals/paper-run/${encodeURIComponent(a)}`, timeoutMs)));
  return Object.fromEntries(axes.map((a, i) => [a, runs[i]]).filter(([, v]) => v && v.ok !== false));
}

/** deps: dispatch (the worker's own handler), news (reads the news wire), now, timeoutMs. */
export async function composeWire(env, { dispatch, news = (e) => readNews(e), releases = (e, t) => readReleases(e, t), now = Date.now(), timeoutMs = SOURCE_TIMEOUT_MS } = {}) {
  const [wire, bell, sc, smart, pulse, cal] = await Promise.all([
    Promise.resolve().then(() => news(env)).catch(() => null),
    readBoard(dispatch, "/intel/bell", timeoutMs),
    readBoard(dispatch, "/intel/axis-backtest", timeoutMs),
    readBoard(dispatch, "/smart/events", timeoutMs),
    readBoard(dispatch, "/calls/pulse", timeoutMs),
    readBoard(dispatch, "/intel/calendar", timeoutMs),
  ]);
  // every registered read's paper run (own wallet, claim or house run), so a house run opening a trade is on the wire
  const paperRuns = await readPaperRuns(dispatch, timeoutMs);
  // The Lab's status line: how many strategies are running, and how many are switched live (wireStatus.mjs).
  const pipeline = sc ? pipelineStatus(sc) : null;
  const reads = sc ? readRows(sc, paperRuns, now) : [];
  const coins = sc ? coinRuns(sc, paperRuns, now) : null;
  // Close post-mortem wraps (borst 2026-12-07, synthesis pass step 4): one finished string on each closed trade here.
  const closes = withCloseWrapsWire(sc ? coinHistory(sc, paperRuns) : null, { paperRuns, volAt: sc ? await readVolAt(env) : null });
  const coinHist = finishCoinHistory(closes.coinHistory);
  const paperRecent = sc ? lastPaperEvents(sc, paperRuns) : [];
  // Macro prints out in the last 18h (borst 2026-12-04): the stored records (macroResolve.mjs) + any release the
  // calendar shows as out that isn't recorded yet. Same id every build (`macro-<at>`), so a row updates in place.
  let macroRecords = null;
  try { macroRecords = await releases(env, now); } catch { macroRecords = null; }
  const released = releasedView({ records: macroRecords || [], calendar: cal?.events || [], paperRuns: Object.keys(paperRuns).length ? paperRuns : null, now });

  // Volume surges (borst 2026-12-11): the stored 15m events as rows. A log that can't be read is named in `unread`, never
  // an empty list; the paper count is left out when the board or the runs are unread (never "0 reads").
  let surgeRows = [], surgeUnread = false;
  try {
    const st = await readJsonStrict(env.LAB_STORE, SURGE_STATE_KEY, { empty: { events: [] }, isShape: (v) => Array.isArray(v?.events) });
    surgeRows = surgeWireRows(st.events, { now, paperOpen: (coin) => (coins ? (coins[coin] || []).filter((r) => r.open).length : null) });
  } catch { surgeUnread = true; }

  let seen = {};
  try { seen = JSON.parse((await env.LAB_STORE.get(WIRE_SEEN_KEY)) || "{}") || {}; } catch { seen = {}; }
  const bellList = Array.isArray(bell?.list) ? bell.list : [];
  const fromBell = bellRows(bellList, seen, now);
  const standing = fromBell.filter((r) => r.kind === "FUNDING" || r.kind === "MOMENTUM").map((r) => r.id);
  const nextS = nextSeen(seen, standing, now);
  try { await env.LAB_STORE.put(WIRE_SEEN_KEY, JSON.stringify(nextS), { expirationTtl: 3 * 86400 }); } catch { /* best-effort */ }

  const rows = wireStream([
    bellRows(reads, nextS, now),
    fromBell,
    newsRows(wire?.items, now),
    walletRows(smart?.events, now),
    callRows(pulse, now),
    releasedRows(released),
    surgeRows,
  ], now);
  const unread = [["news", wire], ["signals", bell], ["scoreboard", sc], ["wallets", smart], ["calls", pulse], ["calendar", cal], ["macro prints", macroRecords]]
    .filter(([, v]) => !v).map(([k]) => k);
  for (const u of closes.unread) unread.push(u);
  if (surgeUnread) unread.push("volume surges");
  if (wire && Array.isArray(wire.sources)) for (const s of wire.sources) if (!s.ok) unread.push(`news: ${s.name}`);
  return { v: 10, builtAt: now, rows, upcoming: upcomingRows(cal?.events, now), released, unread, pipeline, coins, coinHistory: coinHist, coinHistoryShort: historyShort(REGISTERED_READS.map((r) => r.axis), paperRuns), paperRecent };
}

export async function handleWire(parts, request, env, deps = {}) {
  if (!(parts[0] === "intel" && parts[1] === "wire" && !parts[2] && request.method === "GET")) return null;
  const now = deps.now ?? Date.now();
  // A visitor never waits on a build while a copy exists (swrCache.mjs): an older copy is served and refreshed after.
  const { body } = await swrServe({ kv: env.LAB_STORE, key: WIRE_CACHE_KEY, now, freshMs: WIRE_TTL_MS, waitUntil: deps.waitUntil || null,
    compose: () => composeWire(env, { ...deps, now }) });
  return json(body, request);
}
