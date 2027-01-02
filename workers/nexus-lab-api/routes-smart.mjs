// ── Smart Money routes (vertical slice) ──
// The multi-source on-chain trader-discovery subsystem: Orderly's public dashboard
// indexer as the primary source, Hyperliquid as secondary, plus the consensus board,
// per-trader x-ray, activity feed and watchlist.
//
// First family lifted out of index.js's 74-route fetch handler. Chosen deliberately:
// it is almost entirely READ-ONLY public data (the one mutation is a wallet-signed
// watchlist write), so a mistake here cannot move funds. Its helpers were already a
// contiguous cluster, which makes this a true vertical slice rather than a pile of
// loose pieces.
//
// ⚠️ Pure move — logic is byte-identical to what shipped in index.js.
//
// Contract: handleSmart returns a Response when it owns the path, or null so the
// remaining routes in index.js get their turn. Never throws for "not mine".
import { json, normalizeAddress, recoverEthAddress } from "./shared.mjs";
import { sessionOrV1Caller } from "./sessionCaller.mjs";
import { orderlyAccountId, xrayTrack, dedupeDaily } from "./logic.mjs";
import { readWatchlists } from "./walletWatch.mjs";
import { mapLimit } from "./orderlyGet.mjs";
import { syncHlTape, readTape } from "./routes-hltape.mjs";
import { nextHlRow } from "../../app/lib/hlRecord.mjs";
import { leanByCoin, readCounted, readMakers, storeCounted } from "./smartMakers.mjs";
import { countedWallets, tagMakers, MAKER_MIN_MARKETS, MAKER_RULE } from "../../app/lib/smartMakers.mjs";
import { readBoard } from "./smartBoardReads.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { SWEEP_LAST_KEY, DOWN_STREAK, nextFailing } from "./xraySweepHealth.mjs";
import { mostFresh, stampJob } from "./jobBeats.mjs";

// ── Smart Money (Phase 1) ─────────────────────────────────────────────────────
// Curated seed of top Hyperliquid traders (snapshotted from the public HL
// leaderboard, ranked by 30d PnL, gated on real size + volume + profitability).
// Auto-refresh from the live leaderboard is Phase 1.5 (the full leaderboard JSON
// is ~33MB — too heavy for a hot path). r=month ROI, p=month PnL$, v=month vol$.
const SMART_SEED = [
  { a: "0xd47587702a91731dc1089b5db0932cf820151a91", r: 0.222, p: 15399366, v: 145317737 },
  { a: "0xb83de012dba672c76a7dbbbf3e459cb59d7d6e36", r: 0.394, p: 14071694, v: 167764018 },
  { a: "0x4e23288cee4960f9f962195c22948e4bc7ae20c3", r: 0.974, p: 12498366, v: 2129937212 },
  { a: "0xf822fa0fd364c573fcdb7009fcf47601bc8be01a", r: 0.141, p: 7557365, v: 171467747 },
  { a: "0x49e96e255ba418d08e66c35b588e2f2f3766e1d0", r: 0.312, p: 6985881, v: 1845673377 },
  { a: "0x4c78a97cef589b01bb91dbf893fffa14243d2444", r: 0.447, p: 6815542, v: 74310281 },
  { a: "0xebe126adabe1a8f08d3ce53b45e7cc994ca14070", r: 0.387, p: 6758750, v: 97628391 },
  { a: "0x45d26f28196d226497130c4bac709d808fed4029", r: 0.563, p: 6688135, v: 2104367 },
  { a: "0xfe7ce058edc7cfcde9ef8262ba51f8d4796ab7ae", r: 0.366, p: 6685355, v: 220771995 },
  { a: "0x5b5d51203a0f9079f8aeb098a6523a13f298c060", r: 0.629, p: 6647371, v: 95008793 },
  { a: "0xa312114b5795dff9b8db50474dd57701aa78ad1e", r: 0.587, p: 5784246, v: 209753340 },
  { a: "0xf02d16a272a842f8bac1d9a9e773aba1933454c6", r: 2.317, p: 5393746, v: 170521923 },
  { a: "0x856c35038594767646266bc7fd68dc26480e910d", r: 0.123, p: 5098872, v: 1336805870 },
  { a: "0xdfd526409007db0d524a62dedaaba7706736d88e", r: 1.147, p: 4693152, v: 31930324 },
  { a: "0xfc27136e42af1732ddc9ce2605ea9bff1b959d9d", r: 0.152, p: 4254603, v: 2063810275 },
  { a: "0x2d23b731e5f04996a2dfdbe434c7d922afdb5e00", r: 1, p: 4189403, v: 200843327 },
  { a: "0x48d826da83e69844f2f84b2db50703a933d137a2", r: 1.03, p: 4168538, v: 75207656 },
  { a: "0x469e9a7f624b04c24f0e64edf8d8a277e6bf58a5", r: 0.893, p: 4160121, v: 809778767 },
  { a: "0x7fba7e745bd97f828c824589680749b55a8c04ab", r: 0.666, p: 4157120, v: 623734104 },
  { a: "0x9e8b1e51c642f4c8b87c6ba11c53d516a218afc4", r: 0.581, p: 4116404, v: 122554657 },
  { a: "0x64a4fbb71858f681f3fa10a42b34180a9a48088d", r: 0.27, p: 4006643, v: 228840168 },
  { a: "0x3dc908374e11623d8eb9f07dfc7a2e5e803a54b0", r: 0.353, p: 3671798, v: 31557331 },
  { a: "0x6bb971430554e3af58fbd469bce46ab2359a2d23", r: 1.208, p: 3502970, v: 70449619 },
  { a: "0x484bc1608211d0604bf70bae72792a56884562f8", r: 0.422, p: 3432802, v: 38432293 },
];

// Orderly's PUBLIC dashboard indexer (on-chain settlement → analytics). Unlike the
// trading API (auth-gated, own-account only), this exposes per-account rankings +
// positions across the whole Orderly broker network with no auth.
async function orderlyDashboard(path) {
  const r = await fetch(`https://orderly-dashboard-query-service.orderly.network${path}`);
  if (!r.ok) throw new Error(`ord-dash ${r.status}`);
  return r.json();
}

// The sweep's read (2026-12-06): the indexer is public and rate-limited per IP, and the Worker shares
// Cloudflare's egress. A 429 / 5xx / network blip is retried with a growing wait (it used to count the
// venue as failed at once, which made the whole wallet "partial" and unstorable). A 4xx other than 429
// stays a failure. Exported for the test.
export const DASH_RETRY_WAITS_MS = [500, 1500, 4000];
export async function dashboardWithRetry(path, { dash = orderlyDashboard, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let lastErr;
  for (let i = 0; i <= DASH_RETRY_WAITS_MS.length; i++) {
    try { return await dash(path); }
    catch (e) {
      lastErr = e;
      const m = /ord-dash (\d+)/.exec(String(e?.message || e));
      const status = m ? Number(m[1]) : 0; // 0 = network error
      if (status && status !== 429 && status < 500) throw e;
      if (i < DASH_RETRY_WAITS_MS.length) await sleep(DASH_RETRY_WAITS_MS[i]);
    }
  }
  throw lastErr;
}

// Brokers probed by the public wallet x-ray. OURS FIRST so a Nexus trader's own
// venue leads the result, then the highest-volume brokers by ranking presence.
// One indexer call each (all parallel) — keep this list bounded.
const NEXUS_BROKER_ID = "nexus_trading";
const ORDERLY_BROKERS = [NEXUS_BROKER_ID, "orderly", "woofi_pro", "raydium", "btse_dex", "aden", "vooi", "logx"];
// Single source of truth for the board cache key — the board route WRITES it and the
// Tracked-Record sweep READS it, so a version bump must not silently desync the two.
const SM_BOARD_CACHE = "sm:board:v6"; // v6 (2027-01-01): + maker tags

// ── Public multi-venue wallet aggregate (the x-ray core) ─────────────────────
// Probe every broker's ranking by the address's derived account_id and fold the
// per-symbol realized/unrealized rows into one cross-venue record. Shared by the
// live /smart/xray read AND the snapshotter that builds the accruing Tracked
// Record, so the two can never grade different numbers. Returns null-safe zeros.
export async function xrayAggregate(address, { dash = orderlyDashboard, paced = false, sleep } = {}) {
  const coin = (s) => String(s).replace("PERP_", "").replace("_USDC", "");
  // paced (the sweep): 2 reads in flight, starts 250 ms apart, each retried on 429 / 5xx. The live route
  // keeps the 8-wide burst (one wallet, a person waiting).
  const probe = paced
    ? (items, fn) => mapLimit(items, 2, fn, { gapMs: 250, ...(sleep ? { sleep } : {}) })
    : (items, fn) => Promise.all(items.map(fn));
  const read = paced ? (path) => dashboardWithRetry(path, { dash, ...(sleep ? { sleep } : {}) }) : dash;
  const probed = await probe(ORDERLY_BROKERS, async (brokerId) => {
    let accountId;
    // Derivation failure and indexer failure are both "couldn't read this venue" —
    // never silently counted as an empty venue downstream.
    try { accountId = orderlyAccountId(address, brokerId); } catch { return { brokerId, failed: true }; }
    try {
      const d = await read(`/ranking/realized_pnl?account_id=${accountId}&limit=100`);
      const rows = d?.data?.rows || [];
      if (!rows.length) return null;
      let realized = 0, unrealized = 0, wins = 0, losses = 0;
      const bySymbol = rows.map((r) => {
        const rp = parseFloat(r.total_realized_pnl || "0");
        const up = parseFloat(r.un_realized_pnl || "0");
        const holding = parseFloat(r.holding || "0");
        realized += rp; unrealized += up;
        if (rp > 0) wins++; else if (rp < 0) losses++;
        return {
          sym: coin(r.symbol),
          realized: Math.round(rp), unrealized: Math.round(up),
          open: Math.abs(holding) > 1e-9,
          side: holding > 0 ? "LONG" : holding < 0 ? "SHORT" : null,
          szUsd: Math.round(Math.abs(parseFloat(r.holding_value || "0"))),
          entry: parseFloat(r.average_entry_price || "0"),
        };
      }).sort((a, b) => Math.abs(b.realized) - Math.abs(a.realized));
      const graded = wins + losses;
      return {
        brokerId, accountId, isNexus: brokerId === NEXUS_BROKER_ID,
        realized: Math.round(realized), unrealized: Math.round(unrealized),
        // limit=100: a full page means markets exist beyond the cap, so the summed
        // realized UNDERSTATES. Flag it; the page/tool disclose instead of hiding it.
        markets: rows.length, marketsCapped: rows.length >= 100, wins, losses,
        profitableMarketsPct: graded ? Math.round((wins / graded) * 1000) / 10 : 0,
        openPositions: bySymbol.filter((s) => s.open).length,
        bySymbol,
      };
    } catch { return { brokerId, failed: true }; }
  });
  const brokersFailed = probed.filter((p) => p && p.failed).map((p) => p.brokerId);
  const venues = probed.filter((p) => p && !p.failed)
    .sort((a, b) => (b.isNexus ? 1 : 0) - (a.isNexus ? 1 : 0) || b.realized - a.realized);
  return {
    address, venues,
    totalRealized: venues.reduce((s, v) => s + v.realized, 0),
    totalUnrealized: venues.reduce((s, v) => s + v.unrealized, 0),
    markets: venues.reduce((s, v) => s + v.markets, 0),
    totalWins: venues.reduce((s, v) => s + v.wins, 0),
    totalLosses: venues.reduce((s, v) => s + v.losses, 0),
    totalOpen: venues.reduce((s, v) => s + v.openPositions, 0),
    brokersChecked: ORDERLY_BROKERS.length,
    brokersFailed,
    marketsCapped: venues.some((v) => v.marketsCapped),
  };
}

// ── Tracked Record: persist the x-ray aggregate as a daily time-series ───────
// Turns the point-in-time x-ray into an ACCRUING, self-grading record. Each
// snapshot stores the cumulative aggregate; xrayTrack (logic.mjs) grades the
// DELTAS between snapshots — the realized PnL the wallet actually earned while
// tracked. Throttled to ~1/day so a busy read path can't manufacture noise.
const XRAY_HIST_PREFIX = "xray:hist:";
const XRAY_SNAP_MIN_MS = 20 * 3600 * 1000; // ≥20h between stored snapshots (≈1/day)
const XRAY_HIST_CAP = 240;                  // ~8 months of daily points
const XRAY_HIST_TTL = 400 * 86400;

export async function readXrayHist(env, address) {
  const raw = await env.LAB_STORE.get(XRAY_HIST_PREFIX + address.toLowerCase());
  if (!raw) return [];
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch { return []; }
}

// ── A Hyperliquid wallet's watched record (2026-11-21, rules app/lib/hlRecord.mjs) ──
// Its own series: realized = closed P&L net of fees on the collected fill tape since the record's first row. Same
// row shape and the same xrayTrack grade as the Orderly record; a read that can't be complete is never stored.
const XRAY_HL_PREFIX = "xray:hlhist:";

export async function readHlHist(env, address) {
  const raw = await env.LAB_STORE.get(XRAY_HL_PREFIX + address.toLowerCase());
  if (!raw) return [];
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch { return []; }
}

export async function snapshotHlRecord(env, address, { sync = syncHlTape, now = Date.now } = {}) {
  const a = address.toLowerCase();
  const hist = await readHlHist(env, a);
  const t = now();
  const last = hist[hist.length - 1];
  if (last && Number.isFinite(last.t) && t - last.t < XRAY_SNAP_MIN_MS) return hist;
  let tape = null;
  try { tape = (await sync(env, a, { now: t }))?.record || null; } catch { tape = null; }
  const r = nextHlRow(hist, tape, { now: t, minGapMs: XRAY_SNAP_MIN_MS });
  if (!r.row) return Object.assign(hist, r.refused ? { partial: true, refused: r.refused } : {});
  hist.push(r.row);
  const trimmed = hist.slice(-XRAY_HIST_CAP);
  await env.LAB_STORE.put(XRAY_HL_PREFIX + a, JSON.stringify(trimmed), { expirationTtl: XRAY_HIST_TTL });
  return trimmed;
}

/** The record a wallet is graded on: its Orderly record once it has two rows, else its Hyperliquid one. */
export async function readWatchedRecord(env, address) {
  const orderly = await readXrayHist(env, address);
  if (orderly.length >= 2) return { hist: orderly, venue: "orderly" };
  const hl = await readHlHist(env, address);
  if (hl.length >= 2 || (hl.length && !orderly.length)) return { hist: hl, venue: "hl" };
  return { hist: orderly, venue: orderly.length ? "orderly" : null };
}

// Append a snapshot if the last one is stale AND there's real indexed data to
// record (markets>0). Returns the (possibly unchanged) series. Never throws.
// A PARTIAL read (any broker unread) is never stored (fixed 2026-11-21): its summed realized
// understates the wallet, and the next full read would book the gap as a day of P&L. It returns
// the series unchanged with `partial` set, so the sweep can retry it and count what it skipped.
// That check comes BEFORE "nothing indexed" (2026-12-22): with every broker unread the wallet has 0 markets, so a full
// indexer outage used to read as a wallet with no record. `why` names what went wrong, `down` = no broker answered,
// `failed` = the read or the save threw.
export async function snapshotXray(env, address, agg, { aggregate = xrayAggregate, now = Date.now } = {}) {
  try {
    const a = agg || await aggregate(address);
    if (Array.isArray(a?.brokersFailed) && a.brokersFailed.length) {
      const hist = await readXrayHist(env, address);
      const down = a.brokersFailed.length >= ORDERLY_BROKERS.length;
      return Object.assign(hist, { partial: true, down, why: down ? "no Orderly venue answered" : `unread: ${a.brokersFailed.join(", ")}` });
    }
    if (!a || a.markets <= 0) return await readXrayHist(env, address); // nothing indexed → don't store noise
    const hist = await readXrayHist(env, address);
    const last = hist[hist.length - 1];
    if (last && Number.isFinite(last.t) && now() - last.t < XRAY_SNAP_MIN_MS) return hist; // fresh enough
    hist.push({
      t: now(), realized: a.totalRealized, unrealized: a.totalUnrealized,
      markets: a.markets, wins: a.totalWins, losses: a.totalLosses, open: a.totalOpen,
    });
    const trimmed = hist.slice(-XRAY_HIST_CAP);
    await env.LAB_STORE.put(XRAY_HIST_PREFIX + address.toLowerCase(), JSON.stringify(trimmed), { expirationTtl: XRAY_HIST_TTL });
    return trimmed;
  } catch (e) {
    console.error(`[xray] snapshot failed for ${address}:`, String(e?.message || e));
    return Object.assign(await readXrayHist(env, address), { failed: true, why: "the read or the save failed" });
  }
}

// The board traders the sweep targets. Order: the warm board cache; else build the board now (warmBoard, which also
// re-warms the cache); else the last list a sweep stored. Only a live board WITH Orderly rows replaces the stored list,
// so a degraded build (the ranking unread, nothing recent to carry) can't shrink it. { source, traders:[{address, source}] }.
const SM_TRACKED_BOARD = "sm:tracked:board";
const SM_TRACKED_TTL = 30 * 86400;
const ADDR_LC = /^0x[a-f0-9]{40}$/i;
const slimTraders = (traders) => (Array.isArray(traders) ? traders : [])
  .filter((t) => ADDR_LC.test(t?.address || ""))
  .map((t) => ({ address: t.address.toLowerCase(), source: t.source === "hl" ? "hl" : "orderly" }));

export async function resolveSweepBoard(env, { warm = warmBoard } = {}) {
  const persist = async (list) => { try { await env.LAB_STORE.put(SM_TRACKED_BOARD, JSON.stringify(list), { expirationTtl: SM_TRACKED_TTL }); } catch { /* record only */ } };
  try {
    const braw = await env.LAB_STORE.get(SM_BOARD_CACHE);
    const list = braw ? slimTraders(JSON.parse(braw).traders) : [];
    if (list.length) { await persist(list); return { source: "cache", traders: list }; }
  } catch { /* unreadable cache: build it */ }
  let live = [];
  try { live = slimTraders((await warm(env))?.traders); } catch (e) { console.error("[xray] board build failed, using the stored list:", String(e)); }
  if (live.some((t) => t.source === "orderly")) { await persist(live); return { source: "live", traders: live }; }
  let prev = [];
  try { const raw = await env.LAB_STORE.get(SM_TRACKED_BOARD); prev = raw ? slimTraders(JSON.parse(raw)) : []; } catch { prev = []; }
  const merged = new Map();
  for (const t of [...live, ...prev]) if (!merged.has(t.address)) merged.set(t.address, t);
  const traders = [...merged.values()];
  return { source: prev.length ? "persisted" : live.length ? "live" : "none", traders };
}

// Cron sweep: snapshot every wallet anyone has starred (union of all watchlists)
// so a Tracked Record accrues even when nobody is viewing it. Bounded + best-effort.
// Exported: the 12h cron in index.js drives it.
export async function sweepTrackedXray(env, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), hlSync = syncHlTape, hlNow = Date.now, readTapeFn = readTape, warm = warmBoard, ...deps0 } = {}) {
  const deps = { aggregate: (a) => xrayAggregate(a, { paced: true, sleep }), ...deps0 };
  const addrs = new Set((await readWatchlists(env.LAB_STORE)).lists.flatMap((l) => l.watch));
  // Also snapshot the current board's traders so the leaderboard itself becomes a
  // GRADED-consistency board over time, not a raw single-number one (the moat move:
  // one big realized print can be luck; an accruing record can't).
  // Self-warming (2026-12-11): the board cache lives 10 min and was only filled by a board view or the :17 hourly
  // cron, so at :00 / :12:00 it was cold and the sweep silently snapshotted 0 board wallets. It now builds the board
  // itself when cold, and falls back to the last tracked list it stored if that build fails.
  const board = await resolveSweepBoard(env, { warm });
  for (const t of board.traders) addrs.add(t.address);
  const targets = [...addrs].slice(0, 200);
  // One wallet at a time, starts ≥ 1 s apart (fixed 2026-11-21): each wallet is 8 indexer reads, and
  // the old 6-wide batches fired 48 at once; live records showed 3 snapshots in 44 days. A partial
  // read is retried once after 2 s, then skipped (never stored). Every wallet that didn't read lands in `bad`
  // (xraySweepHealth.mjs); DOWN_STREAK wallets in a row with no venue answering ends this half, so the sweep still
  // finishes and records it instead of being killed mid-retry.
  let snapped = 0, events = 0, partial = 0, failed = 0, downRun = 0, aborted = false;
  const bad = [], reached = new Set();
  await mapLimit(targets, 1, async (a) => {
    if (aborted) return;
    reached.add(`orderly:${a}`);
    try {
      const before = (await readXrayHist(env, a)).length;
      let series = await snapshotXray(env, a, null, deps);
      if (series.partial && !series.down) { await sleep(2000); series = await snapshotXray(env, a, null, deps); }
      downRun = series.down ? downRun + 1 : 0;
      if (downRun >= DOWN_STREAK) aborted = true;
      if (series.partial || series.failed) { if (series.partial) partial++; else failed++; bad.push({ wallet: a, venue: "orderly", why: series.why }); return; }
      if (series.length > before) { snapped++; if (await emitTierEvent(env, a, series)) events++; }
    } catch (e) { failed++; bad.push({ wallet: a, venue: "orderly", why: "the read or the save failed" }); console.error(`[xray] ${a}:`, String(e?.message || e)); } // one wallet never stops the sweep
  }, { gapMs: 1000, sleep });

  // Hyperliquid wallets (2026-11-21): the board's HL wallets + any watched wallet we hold an HL tape for. Each sync
  // can page HL's fill history (a first seed is ~9 reads), so they start ≥ 6 s apart.
  const hlAddrs = new Set();
  for (const t of board.traders) if (t.source === "hl") hlAddrs.add(t.address);
  for (const a of addrs) { if (hlAddrs.size >= 30) break; if (!hlAddrs.has(a) && await readTapeFn(env, a)) hlAddrs.add(a); }
  // `gap` = the wallet outran HL's 10k-fill window, so its record can't be continued: a limit of the source, for good,
  // not a failed read. Counted apart: it never makes the sweep look broken.
  let hlSnapped = 0, hlPartial = 0, hlGap = 0;
  await mapLimit([...hlAddrs].slice(0, 30), 1, async (a) => {
    reached.add(`hl:${a}`);
    try {
      const before = (await readHlHist(env, a)).length;
      const series = await snapshotHlRecord(env, a, { sync: hlSync, now: hlNow });
      if (series.refused === "gap") { hlGap++; return; }
      if (series.partial) { hlPartial++; bad.push({ wallet: a, venue: "hl", why: `its fill tape is ${series.refused}` }); return; }
      if (series.length > before) { hlSnapped++; if (await emitTierEvent(env, a, series, { venue: "hl" })) events++; }
    } catch (e) { hlPartial++; bad.push({ wallet: a, venue: "hl", why: "the read or the save failed" }); console.error(`[xray] HL ${a}:`, String(e?.message || e)); }
  }, { gapMs: 6000, sleep });
  const now = hlNow();
  let prev = null;
  try { prev = await readJsonStrict(env.LAB_STORE, SWEEP_LAST_KEY); } catch { /* unread: this sweep's failures count from 1 */ }
  const listedNow = new Set([...targets.map((a) => `orderly:${a}`), ...[...hlAddrs].map((a) => `hl:${a}`)]);
  const result = {
    watched: targets.length, snapped, partial, failed, events, aborted,
    board: { source: board.source, traders: board.traders.length },
    hl: { watched: hlAddrs.size, snapped: hlSnapped, partial: hlPartial, gap: hlGap },
    failing: nextFailing(prev?.failing, bad, { reached, listed: listedNow, now }),
  };
  // One record per sweep (2026-12-06): the logs alone hid that nearly every wallet was skipped as partial. Read by the
  // owner digest (xraySweepHealth.mjs sweepItems); index.js stamps the job's heartbeat only when sweepOk(result).
  try { await env.LAB_STORE.put(SWEEP_LAST_KEY, JSON.stringify({ ...result, at: now }), { expirationTtl: 14 * 86400 }); }
  catch (e) { console.error("[xray] sweep record not saved:", String(e?.message || e)); }
  return result;
}

// Graded, low-noise "tracked signals": when a fresh snapshot moves a wallet ACROSS
// a tier boundary (earned ▲ or lost ▽ its Operator tier), record one event. Diffed
// against the last-seen tier per wallet so we never spam — only real crossings, and
// only ~once/day (the snapshot cadence). Returns true if an event was emitted.
const XRAY_TIER_RANK = { "": 0, TRACKED: 1, POSITIVE: 2, CONSISTENT: 3 };
// Stamped on each stored tier: which tier rule wrote it (w1 = watched profit required, 2026-12-22). Every swept wallet
// goes through here (the board and every watchlist), so a rule change never announces itself as a lost tier.
const TIER_RULE = "w1:";
async function emitTierEvent(env, address, series, { venue = "orderly" } = {}) {
  try {
    const tk = xrayTrack(series);
    const toKey = tk.tier ? tk.tier.tier : "";
    const tierKey = `xray:tier:${venue === "hl" ? "hl:" : ""}${address}`; // one tier per record, never shared across venues
    const stored = await env.LAB_STORE.get(tierKey);
    const oldRule = !!stored && !stored.startsWith(TIER_RULE);
    const prevKey = stored ? stored.slice(oldRule ? 0 : TIER_RULE.length) : "";
    if (!oldRule && toKey === prevKey) return false;
    await env.LAB_STORE.put(tierKey, `${TIER_RULE}${toKey}`, { expirationTtl: 400 * 86400 });
    // A tier stored under the old rule that doesn't rise is re-seeded silently: the rule changed, the wallet didn't.
    if (oldRule && (XRAY_TIER_RANK[toKey] ?? 0) <= (XRAY_TIER_RANK[prevKey] ?? 0)) return false;
    const up = (XRAY_TIER_RANK[toKey] ?? 0) > (XRAY_TIER_RANK[prevKey] ?? 0);
    const ev = {
      wallet: address, venue, kind: up ? "TIER_UP" : "TIER_DOWN",
      fromTier: prevKey || null, toTier: toKey || null,
      operatorScore: tk.operatorScore, netRealized: tk.netRealized, ts: Date.now(),
    };
    const exRaw = await env.LAB_STORE.get("xray:events");
    const merged = [ev, ...(exRaw ? JSON.parse(exRaw) : [])].slice(0, 40);
    await env.LAB_STORE.put("xray:events", JSON.stringify(merged), { expirationTtl: 14 * 86400 });
    return true;
  } catch { return false; }
}

// Build the Orderly-native smart-money board from the public realized-PnL ranking.
// One call returns the ecosystem's top traders + their live positions in Orderly
// symbols — so copies are NATIVE (no cross-venue mismatch, everything tradeable).
// THROWS when the ranking can't be read (smartBoardReads.mjs decides what a failed read means).
async function buildOrderlyBoard() {
  const d = await orderlyDashboard("/ranking/realized_pnl?limit=200"); // 200 = endpoint max
  const rows = d?.data?.rows;
  // The ranking always has rows: an empty or odd reply is a failed read, never "nobody holds anything".
  if (!Array.isArray(rows) || !rows.length) throw new Error("ord-dash: no ranking rows");
  const coin = (s) => String(s).replace("PERP_", "").replace("_USDC", "");
  const byAddr = new Map();
  for (const r of rows) {
    const a = r.address;
    if (!a) continue;
    const e = byAddr.get(a) || { address: a, accountId: r.account_id, realized: 0, posMap: new Map() };
    e.realized += parseFloat(r.total_realized_pnl || "0");
    const h = parseFloat(r.holding || "0");
    if (Math.abs(h) > 1e-9) {
      const side = h > 0 ? "LONG" : "SHORT";
      const sym = coin(r.symbol);
      const key = `${sym}|${side}`;
      const szUsd = Math.round(Math.abs(parseFloat(r.holding_value || h * parseFloat(r.mark_price || "0"))));
      const uPnl = Math.round(parseFloat(r.un_realized_pnl || "0"));
      const prev = e.posMap.get(key);
      if (prev) { prev.szUsd += szUsd; prev.uPnl += uPnl; }
      else e.posMap.set(key, { coin: sym, sym, tradeable: true, side, szUsd, entry: parseFloat(r.average_entry_price || "0"), lev: null, uPnl });
    }
    byAddr.set(a, e);
  }
  return [...byAddr.values()]
    .map((e) => ({
      source: "orderly", address: e.address, accountId: e.accountId,
      pnl: Math.round(e.realized), pnlLabel: "realized", roi: null, accountValue: 0,
      positions: [...e.posMap.values()].filter((p) => p.szUsd >= 1000).sort((a, b) => b.szUsd - a.szUsd),
    }))
    // Actionable first: traders holding live positions lead, then by realized PnL.
    .sort((a, b) => (b.positions.length ? 1 : 0) - (a.positions.length ? 1 : 0) || b.pnl - a.pnl)
    .slice(0, 30);
}

// Orderly-native signal feed via position DIFF. The dashboard's raw trade/event
// endpoints are hash-encoded and awkward; instead we snapshot each top trader's
// live positions (already fetched for the board) and diff vs the last snapshot →
// clean OPEN/CLOSE events with readable symbols + addresses. Runs on board build.
async function updateOrderlyFeed(env, orderly) {
  try {
    const cur = {};
    for (const t of orderly) for (const p of t.positions) {
      cur[`${t.address}|${p.sym}|${p.side}`] = { address: t.address, sym: p.sym, side: p.side, szUsd: p.szUsd, entry: p.entry };
    }
    const prevRaw = await env.LAB_STORE.get("sm:ord:snap");
    await env.LAB_STORE.put("sm:ord:snap", JSON.stringify(cur), { expirationTtl: 7 * 86400 });
    if (!prevRaw) return; // first run — seed the snapshot, no diff yet
    const prev = JSON.parse(prevRaw);
    const now = Date.now();
    const ev = [];
    for (const k in cur) if (!prev[k]) ev.push({ source: "orderly", addr: cur[k].address, coin: cur[k].sym, sym: cur[k].sym, side: cur[k].side, type: "OPEN", price: cur[k].entry, szUsd: cur[k].szUsd, closedPnl: null, ts: now });
    for (const k in prev) if (!cur[k]) ev.push({ source: "orderly", addr: prev[k].address, coin: prev[k].sym, sym: prev[k].sym, side: prev[k].side, type: "CLOSE", price: prev[k].entry, szUsd: prev[k].szUsd, closedPnl: null, ts: now });
    if (ev.length) {
      const exRaw = await env.LAB_STORE.get("sm:ord:events");
      const merged = [...ev, ...(exRaw ? JSON.parse(exRaw) : [])].filter((e) => e.szUsd >= 5000).slice(0, 40);
      await env.LAB_STORE.put("sm:ord:events", JSON.stringify(merged), { expirationTtl: 3 * 86400 });
    }
  } catch { /* non-fatal */ }
}

// Store smart-money consensus (coin → dominant side + trader count) to the SHARED
// NEXUS_AGENT namespace so the agent brain can gate entries that fight it
// (respectSmartMoney). Keyed by bare coin; 1h TTL (fail-safe stale = no gating).
// EVERY wallet counts here, market makers included: strategies and agents run on these two. Screens read the list without
// them (smartMakers.mjs).
// Heartbeat `smart`: only when most of the coins on this board's list (leanByCoin: held by two or more wallets now) have this
// hour. Any other coin gets no row by design, so it is never counted as missing; an empty list has nothing to miss.
async function storeConsensus(env, traders, carried = 0) {
  try {
    const out = leanByCoin(traders);
    await env.NEXUS_AGENT.put("sm:consensus", JSON.stringify(out), { expirationTtl: 3600 });

    // Persist an HOURLY history snapshot per coin (sm:hist:{coin}) so the smart-money
    // lean becomes a TIME SERIES — the input the smart-money-confluence fade backtest
    // needs (mirrors oi:hist, which is how OI history was solved). Best-effort; the
    // ≥55-min guard dedupes the ~10-min board rebuilds down to an hourly series.
    const now = Date.now();
    let fresh = 0;
    for (const coin in out) {
      try {
        const key = `sm:hist:${coin}`;
        const raw = await env.NEXUS_AGENT.get(key);
        const hist = raw ? JSON.parse(raw) : [];
        const last = hist[hist.length - 1];
        if (last && now - last.t < 55 * 60 * 1000) { fresh++; continue; } // keep it hourly
        const row = { t: now, side: out[coin].side, long: out[coin].long, short: out[coin].short };
        if (carried) row.carried = carried; // wallets counted from their last good reading (smartBoardReads.mjs)
        hist.push(row);
        if (hist.length > 2200) hist.splice(0, hist.length - 2200); // ~90d hourly
        await env.NEXUS_AGENT.put(key, JSON.stringify(hist));
        fresh++;
      } catch { /* per-coin best-effort */ }
    }
    const held = Object.keys(out).length;
    if (held ? mostFresh(fresh, held) : traders.length > 0) await stampJob(env, "smart", now);
  } catch { /* non-fatal */ }
}

// POST to Hyperliquid's public info API. Same source as the /analyze x-ray.
async function hlInfo(body) {
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HL ${res.status}`);
  return res.json();
}

// Run tasks in bounded-concurrency batches (mirrors exec's scaling pattern).
async function batched(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  }
  return out;
}

// Map a Hyperliquid coin ticker to the Orderly perp coin, or null if it can't be
// copied on Nexus. `xyz:`-style prefixes are HL builder/HIP-3 markets (different
// venue) → skip. HL's lowercase-k prefix means 1000× (kPEPE → 1000PEPE).
function hlCoinToOrderly(coin) {
  if (!coin || coin.includes(":")) return null;
  if (/^k[A-Z]/.test(coin)) return "1000" + coin.slice(1);
  return coin;
}

// Set of coins that exist as Orderly perps (PERP_<COIN>_USDC). Cached 1h. Used to
// gate ⚡ TRADE so a copy never produces a directive on a non-existent market.
async function orderlyPerpCoins(env) {
  const CACHE = "sm:orderly_coins";
  const cached = await env.LAB_STORE.get(CACHE);
  if (cached) return new Set(JSON.parse(cached));
  try {
    const d = await (await fetch("https://api-evm.orderly.org/v1/public/info")).json();
    const coins = (d.data?.rows || []).map((x) => String(x.symbol).split("_")[1]).filter(Boolean);
    await env.LAB_STORE.put(CACHE, JSON.stringify(coins), { expirationTtl: 3600 });
    return new Set(coins);
  } catch { return new Set(); }
}

// Normalize a clearinghouseState into compact open positions — dust filtered
// (< $1k notional), sorted by size, and tagged with the Orderly-copyable symbol.
function hlPositions(state, coinSet) {
  const rows = state?.assetPositions || [];
  return rows.map((ap) => {
    const p = ap.position || {};
    const szi = parseFloat(p.szi || "0");
    if (!szi) return null;
    const sym = hlCoinToOrderly(p.coin);
    return {
      coin: p.coin,
      sym,                                   // Orderly coin to copy, or null
      tradeable: !!sym && coinSet.has(sym),  // is it a Nexus/Orderly market?
      side: szi > 0 ? "LONG" : "SHORT",
      szUsd: Math.round(Math.abs(parseFloat(p.positionValue || "0"))),
      entry: parseFloat(p.entryPx || "0"),
      lev: parseFloat(p.leverage?.value || p.leverage || "0") || null,
      uPnl: Math.round(parseFloat(p.unrealizedPnl || "0")),
    };
  }).filter((p) => p && p.szUsd >= 1000).sort((a, b) => b.szUsd - a.szUsd);
}

// Refresh the tracked set from the live HL leaderboard (Phase 1.5). The full JSON
// is ~33MB — heavy for a Worker, so this is best-effort: on ANY failure the caller
// falls back to the static SMART_SEED. Ranks by 30d PnL, gated on real size.
// Exported: the 12h cron in index.js drives this (routes are read-only consumers).
export async function refreshSmartSeed(env) {
  const res = await fetch("https://stats-data.hyperliquid.xyz/Mainnet/leaderboard");
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  const data = await res.json();
  const rows = data?.leaderboardRows || [];
  const perf = (r, w) => (r.windowPerformances || []).find((x) => x[0] === w)?.[1] || {};
  const seed = rows.map((r) => {
    const m = perf(r, "month");
    return { a: String(r.ethAddress).toLowerCase(), av: parseFloat(r.accountValue || "0"), r: parseFloat(m.roi || "0"), p: parseFloat(m.pnl || "0"), v: parseFloat(m.vlm || "0") };
  })
    .filter((x) => x.av > 200000 && x.v > 2000000 && x.r > 0.1 && x.p > 50000)
    .sort((a, b) => b.p - a.p).slice(0, 24)
    .map((x) => ({ a: x.a, r: Math.round(x.r * 1000) / 1000, p: Math.round(x.p), v: Math.round(x.v) }));
  if (seed.length >= 8) {
    await env.LAB_STORE.put("sm:watch", JSON.stringify({ seed, updatedAt: Date.now() }), { expirationTtl: 7 * 86400 });
  }
  return seed.length;
}

// The active tracked set: the auto-refreshed list, else (never stored, or too short) the static seed. null = the stored
// list couldn't be read: the static seed is 24 OTHER wallets, so using it for one hour looks like everyone trading.
async function smartSeed(env) {
  try {
    const w = await readJsonStrict(env.LAB_STORE, "sm:watch", { empty: {} });
    return Array.isArray(w.seed) && w.seed.length >= 8 ? w.seed : SMART_SEED;
  } catch (e) { console.error("[smart] tracked list unread:", String(e?.message || e)); return null; }
}

// One wallet's open positions. THROWS on a reply without a position list: "flat" is only ever an answered, empty list.
async function readHlWallet(address, coinSet) {
  const state = await hlInfo({ type: "clearinghouseState", user: address });
  if (!Array.isArray(state?.assetPositions)) throw new Error("HL: no position list");
  const markets = state.assetPositions.filter((a) => parseFloat(a?.position?.szi || "0") !== 0).length; // small ones too
  return { accountValue: Math.round(parseFloat(state.marginSummary?.accountValue || "0")), positions: hlPositions(state, coinSet), markets };
}

// ── Hourly cron: snapshot the smart-money consensus + append sm:hist ────────────
// storeConsensus (which writes the sm:hist:{coin} TIME SERIES) previously ran ONLY
// inside the /smart/board GET handler, so the series only grew when someone loaded
// the board — leaving it too sparse to backtest the smart-money-confluence fade.
// This drives the SAME build on the hourly cron (mirroring how the brain accrues
// oi:hist every tick), so the orthogonal-signal history matures reliably even when
// nobody's viewing. Also warms the board cache. Best-effort; fail-soft on the cron side.
async function buildBoard(env, { sleep, now } = {}) {
  const [seed, coinSet, makers] = await Promise.all([smartSeed(env), orderlyPerpCoins(env), readMakers(env.LAB_STORE, now ?? Date.now())]);
  const b = await readBoard(env.LAB_STORE, {
    readOrderly: buildOrderlyBoard,
    readWallet: (a) => readHlWallet(a, coinSet),
    seed: seed && seed.slice(0, 10), // top 10 by 30d PnL
    eachWallet: (list, fn) => batched(list, 8, fn),
    sleep, now,
  });
  const all = [...b.orderly, ...b.hl]; // Orderly first (primary)
  const traders = makers ? tagMakers(all, makers) : all;
  const payload = { traders, count: traders.length, orderly: b.orderly.length, hl: b.hl.length, updatedAt: Date.now() };
  if (makers) payload.makerRule = MAKER_RULE; // absent = nobody checked (countedWallets reads it as unread)
  if (b.carried) payload.carried = b.carried;
  if (b.unread.length) payload.unread = b.unread;
  // Warm the board cache so the next viewer gets an instant, fresh board. An incomplete one is retried in a minute.
  try { await env.LAB_STORE.put(SM_BOARD_CACHE, JSON.stringify(payload), { expirationTtl: Math.max(60, b.unread.length ? 60 : 600) }); } catch { /* non-fatal */ }
  return { payload, orderly: b.orderly, orderlyFresh: b.orderlyFresh };
}

// What a board may write down. The open/close feed diffs positions, so only a freshly read ranking feeds it; the
// consensus counts wallets, so a board with an unread wallet records nothing this hour (the last row stands).
async function recordBoard(env, { payload, orderly, orderlyFresh }) {
  if (orderlyFresh) await updateOrderlyFeed(env, orderly);
  if (payload.unread) { console.error(`[smart] consensus not recorded, unread: ${payload.unread.join(", ")}`); return; }
  await storeConsensus(env, payload.traders, payload.carried || 0); // writes sm:consensus + appends sm:hist:{coin}
  const counted = countedWallets(payload);
  if (!counted) { console.error("[smart] market makers unread: the screens' list is not rewritten"); return; }
  try { await storeCounted(env.LAB_STORE, counted, payload.traders.length - counted.length, payload.updatedAt); }
  catch (e) { console.error("[smart] the screens' list didn't save:", String(e?.message || e)); }
}

export async function warmBoard(env, opts) {
  const b = await buildBoard(env, opts);
  await recordBoard(env, b);
  return b.payload;
}

export async function snapshotSmartConsensus(env) {
  return (await warmBoard(env)).traders.length;
}

// ── Live Orderly account state (Public Info API) ─────────────────────────────
// POST https://api.orderly.org/v1/public/query {type:"accountState"} — zero auth,
// 5 weight per call against the 1200 weight/min anonymous pool. Live value,
// margin, 24h PnL and open positions per account (main + sub).
//
// ⚠️ `portfolio` is NEVER called here: its account_value understates live equity
// by 20%–99.5% across three top traders (checked live 2026-12-09 — see the
// x-ray goal's orderly-api-check-2026-12-09.md), so it can't be a capital base
// or a drawdown source. accountState is the only equity read.
export const ORDERLY_PUBLIC_QUERY = "https://api.orderly.org/v1/public/query";
const EVM_RE = /^0x[a-fA-F0-9]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
// EVM lowercases; Solana base58 is case-sensitive, so it passes through as given.
export function normalizeOrderlyAddress(address) {
  const a = String(address || "").trim();
  if (EVM_RE.test(a)) return a.toLowerCase();
  if (SOL_RE.test(a)) return a;
  return null;
}
const ordNum = (v) => { const n = parseFloat(v ?? "0"); return Number.isFinite(n) ? n : 0; };

// Raw accountState body → the numbers-only payload the X-Ray renders. A wallet
// with no Orderly accounts is {found:false}, never an error. Exported for the test.
export function orderlyAccountPayload(address, body) {
  const accounts = (body?.data?.accounts ?? []).map((a) => ({
    account_id: a.account_id, account_type: a.account_type, broker_id: a.broker_id,
    account_value: ordNum(a.account_value), total_collateral_value: ordNum(a.total_collateral_value),
    free_collateral: ordNum(a.free_collateral), margin_ratio: ordNum(a.margin_ratio),
    total_unrealized_pnl: ordNum(a.total_unrealized_pnl), total_pnl_24_h: ordNum(a.total_pnl_24_h),
  }));
  if (!accounts.length) {
    return { found: false, address, accounts: [], positions: [], totalAccountValue: 0, totalPnl24h: 0, totalUnrealizedPnl: 0, updatedAt: Date.now() };
  }
  const coin = (s) => String(s).replace("PERP_", "").replace("_USDC", "");
  const positions = [];
  for (const a of body.data.accounts) {
    for (const p of a.positions ?? []) {
      positions.push({
        account_id: a.account_id, account_type: a.account_type,
        symbol: p.symbol, coin: coin(p.symbol),
        side: String(p.side || "").toUpperCase() === "SHORT" ? "SHORT" : "LONG",
        position_qty: ordNum(p.position_qty), notional: ordNum(p.notional),
        average_open_price: ordNum(p.average_open_price), mark_price: ordNum(p.mark_price),
        unrealized_pnl: ordNum(p.unrealized_pnl), est_liq_price: ordNum(p.est_liq_price),
        leverage: ordNum(p.leverage), margin_mode: p.margin_mode ?? null,
      });
    }
  }
  positions.sort((a, b) => Math.abs(b.notional) - Math.abs(a.notional));
  const sum = (k) => accounts.reduce((s, a) => s + (a[k] || 0), 0);
  return {
    found: true, address, accounts, positions,
    totalAccountValue: sum("account_value"),
    totalPnl24h: sum("total_pnl_24_h"),
    totalUnrealizedPnl: sum("total_unrealized_pnl"),
    updatedAt: Date.now(),
  };
}

// One Public Info API call. 404 / ADDRESS_NOT_FOUND → null (no Orderly account);
// anything else non-OK throws so the route can answer 502, never a silent [].
export async function fetchOrderlyAccountState(address, { fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(ORDERLY_PUBLIC_QUERY, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "accountState", address }),
  });
  if (res.status === 404) return null;
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON → the throw below */ }
  if (body && body.success === false && body.code === "ADDRESS_NOT_FOUND") return null;
  if (!res.ok || !body || body.success === false) {
    throw new Error(`orderly accountState ${res.status}${body?.code ? ` ${body.code}` : ""}`);
  }
  return body;
}

// ── Route dispatcher ──────────────────────────────────────────────────────────
// ⚠️ `ctx` is required, not optional: /smart/board schedules background work via
// ctx.waitUntil (feed diff + consensus store). Dropping it here would ReferenceError
// at runtime while still bundling cleanly.
export async function handleSmart(parts, request, env, ctx) {
  if (parts[0] !== "smart") return null;
  // Derived here rather than passed in: it's a property of the request, and relying on
  // the caller's scope is exactly what broke /smart/trader and /smart/xray on the first
  // extraction (free variable → clean bundle → ReferenceError in production).
  const url = new URL(request.url);

  // ── GET /smart/consensus[/history?coin=] — the smart-money lean (now + series) ──
  // No coin → the current per-coin map, market makers left out (smartMakers.mjs). ?coin= → that coin's hourly history, every wallet
  // (sm:hist, accumulating for the confluence backtest). Public, fail-soft.
  if (parts[0] === "smart" && parts[1] === "consensus" && request.method === "GET") {
    const coin = (url.searchParams.get("coin") || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
    if (coin && parts[2] === "history") {
      let hist = [];
      try { const raw = await env.NEXUS_AGENT.get(`sm:hist:${coin}`); hist = raw ? JSON.parse(raw) : []; } catch { /* empty */ }
      return json({ coin, points: hist }, request);
    }
    const c = await readCounted(env.LAB_STORE);
    if (!c) return json({ error: "unread" }, request, 503); // never an empty list: that reads as "no top wallet holds it"
    return json({ consensus: c.consensus, rule: c.rule, leftOut: c.left, minMarkets: MAKER_MIN_MARKETS, updatedAt: c.at }, request);
  }

  if (parts[0] === "smart" && parts[1] === "board" && request.method === "GET") {
    const CACHE_KEY = SM_BOARD_CACHE;
    const cached = await env.LAB_STORE.get(CACHE_KEY);
    if (cached) return json(JSON.parse(cached), request);
    const b = await buildBoard(env);
    ctx.waitUntil(recordBoard(env, b)); // the Orderly signal feed + the agent's respectSmartMoney gate
    return json(b.payload, request);
  }

  // ── GET /smart/trader?account_id= — one unified Orderly trader detail ────────
  // Per-account realized+unrealized PnL by market + live positions (public
  // dashboard indexer, by account_id → no broker_id needed). KV-cached 5min.
  if (parts[0] === "smart" && parts[1] === "trader" && request.method === "GET") {
    const accountId = url.searchParams.get("account_id");
    if (!accountId) return json({ error: "account_id required" }, request, 400);
    const CACHE = `sm:trader:${accountId}`;
    const cached = await env.LAB_STORE.get(CACHE);
    if (cached) return json(JSON.parse(cached), request);
    try {
      const d = await orderlyDashboard(`/ranking/realized_pnl?account_id=${encodeURIComponent(accountId)}&limit=50`);
      const rows = d?.data?.rows || [];
      const coin = (s) => String(s).replace("PERP_", "").replace("_USDC", "");
      let totalRealized = 0, totalUnrealized = 0, wins = 0, losses = 0;
      const bySymbol = rows.map((r) => {
        const realized = Math.round(parseFloat(r.total_realized_pnl || "0"));
        const unrealized = Math.round(parseFloat(r.un_realized_pnl || "0"));
        const holding = parseFloat(r.holding || "0");
        totalRealized += realized; totalUnrealized += unrealized;
        if (realized > 0) wins++; else if (realized < 0) losses++;
        return {
          sym: coin(r.symbol), realized, unrealized,
          open: Math.abs(holding) > 1e-9,
          side: holding > 0 ? "LONG" : holding < 0 ? "SHORT" : null,
          szUsd: Math.round(Math.abs(parseFloat(r.holding_value || "0"))),
          entry: parseFloat(r.average_entry_price || "0"),
        };
      }).sort((a, b) => Math.abs(b.realized) - Math.abs(a.realized));
      const graded = wins + losses;
      const payload = {
        accountId, address: rows[0]?.address || null, totalRealized, totalUnrealized,
        profitableMarketsPct: graded ? Math.round((wins / graded) * 1000) / 10 : 0,
        markets: rows.length, wins, losses, bySymbol,
      };
      await env.LAB_STORE.put(CACHE, JSON.stringify(payload), { expirationTtl: 300 });
      return json(payload, request);
    } catch (e) {
      return json({ error: String(e) }, request, 502);
    }
  }

  // ── GET /smart/xray?address= — PUBLIC multi-venue Orderly wallet x-ray ───────
  // The dashboard indexer is keyed by account_id, NOT address — orderlyAccountId()
  // derives that deterministically per broker, so ANY wallet can be x-rayed across
  // the Orderly network instead of only the top-200 ranking. Nexus is probed first.
  // ⚠️ The indexer exposes per-SYMBOL aggregates, not a per-trade tape (/trades is
  // hash-encoded, /events_v2 empty). So this is a venue + market breakdown — it
  // CANNOT produce the hold-time/timing analytics the HL fill history supports.
  // Don't promise per-trade stats off this endpoint. KV-cached 5min.
  if (parts[0] === "smart" && parts[1] === "xray" && parts[2] === "history" && request.method === "GET") {
    // ── GET /smart/xray/history?address= — the accruing Tracked Record ─────────
    // Grades the wallet's realized-PnL over time (xrayTrack). Self-seeding: if the
    // stored series is empty or stale it snapshots a fresh aggregate first, so
    // simply opening a wallet's detail begins its record. Cheap on repeat views —
    // it only pays the multi-broker fetch when a new daily snapshot is due.
    const address = (url.searchParams.get("address") || "").trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return json({ error: "valid 0x address required" }, request, 400);
    let hist = await readXrayHist(env, address);
    const last = hist[hist.length - 1];
    const stale = !last || !Number.isFinite(last.t) || Date.now() - last.t >= XRAY_SNAP_MIN_MS;
    if (stale) { try { hist = await snapshotXray(env, address); } catch { /* keep stored */ } }
    // `series` = the daily realized points behind the track, so the X-Ray can read
    // time windows (24H/7D/30D) off the watched record. Additive; old clients ignore it.
    let venue = hist.length ? "orderly" : null;
    if (hist.length < 2) {
      // No Orderly record: a Hyperliquid wallet's own watched record (stored by the sweep; read-only here).
      const hl = await readHlHist(env, address);
      if (hl.length > hist.length) { hist = hl; venue = "hl"; }
    }
    const series = dedupeDaily(hist).map((s) => ({ t: s.t, realized: s.realized || 0 }));
    return json({ address, venue, snapshots: hist.length, track: xrayTrack(hist), series, updatedAt: Date.now() }, request);
  }

  if (parts[0] === "smart" && parts[1] === "xray" && parts[2] === "events" && request.method === "GET") {
    // ── GET /smart/xray/events — graded "tracked signals" (tier crossings) ─────
    // A wallet earning ▲ or losing ▽ its Operator tier. Emitted by the daily cron
    // sweep, so it's a real crossing, not noise. Public read.
    const raw = await env.LAB_STORE.get("xray:events");
    return json({ events: raw ? JSON.parse(raw) : [], updatedAt: Date.now() }, request);
  }

  if (parts[0] === "smart" && parts[1] === "xray" && parts[2] === "tracked" && request.method === "GET") {
    // ── GET /smart/xray/tracked?addresses=a,b,c — batch graded records ─────────
    // KV-only (no external fetch): reads each wallet's stored snapshot series and
    // grades it. Powers the compact Operator Score / tier chip on the Smart Money
    // board + watchlist rows without an aggregate fetch per row. Only wallets that
    // have accrued ≥2 snapshots appear — the rest simply aren't tracked yet.
    const addrs = [...new Set((url.searchParams.get("addresses") || "").split(",")
      .map((s) => s.trim().toLowerCase()).filter((a) => /^0x[a-f0-9]{40}$/.test(a)))].slice(0, 60);
    const out = {};
    await Promise.all(addrs.map(async (a) => {
      const { hist, venue } = await readWatchedRecord(env, a);
      if (hist.length < 2) return;
      const tk = xrayTrack(hist);
      // The parts the score is made of ride along (visual pass 2026-11-21): Smart Money shows the facts
      // (green days of graded days, max drawdown), never the blended score on its own.
      out[a] = {
        operatorScore: tk.operatorScore, tier: tk.tier, scored: tk.scored,
        netRealized: tk.netRealized, daysTracked: tk.daysTracked, trend: tk.trend, points: tk.points,
        gradedWindows: tk.gradedWindows, winWindows: tk.winWindows, lossWindows: tk.lossWindows, netWatched: tk.netWatched, gapNet: tk.gapNet, maxDrawdown: tk.maxDrawdown, venue,
      };
    }));
    return json({ tracked: out }, request);
  }

  if (parts[0] === "smart" && parts[1] === "xray" && request.method === "GET") {
    const address = (url.searchParams.get("address") || "").trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) return json({ error: "valid 0x address required" }, request, 400);
    const CACHE = `sm:xray:${address.toLowerCase()}`;
    const cached = await env.LAB_STORE.get(CACHE);
    if (cached) {
      // Even a cache hit should keep the Tracked Record accruing (throttled inside).
      ctx.waitUntil(snapshotXray(env, address));
      return json(JSON.parse(cached), request);
    }
    const payload = await xrayAggregate(address);
    await env.LAB_STORE.put(CACHE, JSON.stringify(payload), { expirationTtl: 300 });
    // Seed/extend the accruing record off the aggregate we already fetched.
    ctx.waitUntil(snapshotXray(env, address, payload));
    return json(payload, request);
  }

  // ── GET /smart/orderly-account?address= — live Orderly account state ───────
  // The live half of Wallet X-Ray: account value (main + sub), margin, 24h PnL,
  // open positions — straight off Orderly's Public Info API, no auth. KV-cached
  // 60s — the KV minimum (a 30s TTL 500s live: expiration_ttl must be >= 60).
  // 5 weight a call; the anonymous pool is 1200/min. A wallet with no
  // Orderly account answers {found:false} with HTTP 200, so the page renders
  // cleanly instead of erroring. Never calls `portfolio` (see above).
  if (parts[0] === "smart" && parts[1] === "orderly-account" && request.method === "GET") {
    const address = normalizeOrderlyAddress(url.searchParams.get("address") || "");
    if (!address) return json({ error: "valid EVM (0x…) or Solana address required" }, request, 400);
    const CACHE = `sm:ordacct:${address}`;
    const cached = await env.LAB_STORE.get(CACHE);
    if (cached) return json(JSON.parse(cached), request);
    let body;
    try {
      body = await fetchOrderlyAccountState(address);
    } catch (e) {
      return json({ error: String(e?.message || e) }, request, 502);
    }
    const payload = orderlyAccountPayload(address, body);
    await env.LAB_STORE.put(CACHE, JSON.stringify(payload), { expirationTtl: 60 });
    return json(payload, request);
  }

  // ── POST /smart/refresh — best-effort auto-refresh of the tracked set ────────
  // From the live HL leaderboard (33MB → best-effort, falls back to static seed).
  // Also fired on cron. No auth: read-only public-data digest.
  if (parts[0] === "smart" && parts[1] === "refresh") {
    try {
      const n = await refreshSmartSeed(env);
      return json({ ok: true, tracked: n }, request);
    } catch (e) {
      return json({ ok: false, error: String(e), fallback: "static seed" }, request);
    }
  }

  // ── GET /smart/events — recent opens/closes across the tracked set ──────────
  // Merged, time-sorted signal feed from userFills. Only Orderly-copyable coins,
  // deduped (partial fills of one move collapse into a single row). KV-cached 3min.
  if (parts[0] === "smart" && parts[1] === "events" && request.method === "GET") {
    const CACHE_KEY = "sm:events:v3";
    const cached = await env.LAB_STORE.get(CACHE_KEY);
    if (cached) return json(JSON.parse(cached), request);
    const [seed, coinSet] = await Promise.all([smartSeed(env), orderlyPerpCoins(env)]);
    // key → aggregated event; collapses partial fills of the same action.
    const byKey = new Map();
    await batched(seed.slice(0, 14), 6, async (s) => {
      try {
        const fills = await hlInfo({ type: "userFills", user: s.a });
        for (const f of (Array.isArray(fills) ? fills.slice(0, 12) : [])) {
          const dir = f.dir || "";
          const isOpen = /^Open/.test(dir), isClose = /^Close/.test(dir);
          if (!isOpen && !isClose) continue;
          const sym = hlCoinToOrderly(f.coin);
          if (!sym || !coinSet.has(sym)) continue;          // Orderly-copyable only
          const side = /Long/.test(dir) ? "LONG" : "SHORT";
          const type = isOpen ? "OPEN" : "CLOSE";
          const key = `${s.a}|${sym}|${side}|${type}`;
          const szUsd = Math.round(parseFloat(f.px || "0") * parseFloat(f.sz || "0"));
          const prev = byKey.get(key);
          if (prev) {
            prev.szUsd += szUsd;
            prev.closedPnl = prev.closedPnl == null ? (isClose ? Math.round(parseFloat(f.closedPnl || "0")) : null) : prev.closedPnl + (isClose ? Math.round(parseFloat(f.closedPnl || "0")) : 0);
            if (f.time > prev.ts) { prev.ts = f.time; prev.price = parseFloat(f.px || "0"); }
          } else {
            byKey.set(key, {
              source: "hl", addr: s.a, coin: f.coin, sym, side, type,
              price: parseFloat(f.px || "0"), szUsd,
              closedPnl: isClose ? Math.round(parseFloat(f.closedPnl || "0")) : null,
              ts: f.time,
            });
          }
        }
      } catch { /* skip this trader */ }
      return null;
    });
    // Merge the Orderly-native diff feed (primary) with the HL fills feed.
    const ordRaw = await env.LAB_STORE.get("sm:ord:events");
    const ordEvents = ordRaw ? JSON.parse(ordRaw) : [];
    const events = [...ordEvents, ...byKey.values()].sort((a, b) => b.ts - a.ts).slice(0, 30);
    const payload = { events, updatedAt: Date.now() };
    await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 180 });
    return json(payload, request);
  }

  // ── Smart Money watchlist (v2) — cross-device sync of starred wallets ────────
  // GET is public (returns a wallet's saved list); POST is owner-authed via a 24h trading
  // session or the static walletSig (either proves the caller → they can only write their own).
  if (parts[0] === "smart" && parts[1] === "watchlist" && parts[2] && request.method === "GET") {
    const raw = await env.LAB_STORE.get(`sm:wl:${normalizeAddress(parts[2])}`);
    return json({ watch: raw ? JSON.parse(raw) : [] }, request);
  }
  if (parts[0] === "smart" && parts[1] === "watchlist" && request.method === "POST") {
    let body = {}; try { body = await request.json(); } catch { /* ignore */ }
    // A 24h trading session (`session` + walletAddress, auth v2 PR 4b-1) or the old walletSig.
    const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress, v1Error: { error: "walletSig_required" } });
    if (!who.ok) return json(who.body, request, who.status);
    const caller = who.wallet;
    // No list in the request is not an empty list: it used to clear everything the wallet had starred.
    if (!Array.isArray(body.watch)) return json({ error: "watch_required", hint: "Send watch: an array of wallet addresses ([] to clear the list)." }, request, 400);
    const clean = [...new Set(body.watch.filter((x) => typeof x === "string" && /^0x[a-f0-9]{40}$/i.test(x)).map((x) => x.toLowerCase()))].slice(0, 100);
    await env.LAB_STORE.put(`sm:wl:${caller}`, JSON.stringify(clean), { expirationTtl: 365 * 86400 });
    return json({ ok: true, watch: clean }, request);
  }

  return null; // a /smart/* path we don't serve → fall through
}
