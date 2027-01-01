// ── What the lenses showed when a call was published (2026-11-14, borst: "calls vs the lenses") ──────────────
// Like publishMark: at a call's FIRST publish the server reads two lenses for its market from its own cached
// boards and the registry keeps the snapshot (callLock.mjs `publishLens`, a server field no save can set, move or
// drop). The Lab's Stats then splits the trader's graded calls by what the lenses said at the post: with or
// against the tracked traders' 2× agreement, with or against the funding fade (app/lib/lensRecord.mjs).
//   smart     what the screens showed: the hourly snapshot without market makers (smartMakers.mjs, since 2027-01-01; every
//             tracked wallet before that, and those pins stay as they are) → the 2× rule (marketSnapshot)
//   funding   intel:mispriced:v1 (LAB_STORE, the Mispriced Board's cache; its last-good copy when cold) → stretched
//   regime    intel:regime:v1 (LAB_STORE, the */5 regime job's snapshot, borst 2026-12-11 PR B): BTC 4h trend, vol rank,
//             macro window at the post. A snapshot older than REGIME_STALE_MS is not pinned (null, never a guess). Kept for
//             a later split of the trader's OWN graded calls by the regime they were posted in; nothing reads it yet.
// KV reads only, no network: a publish is never slowed or blocked by them. An unreadable board leaves that lens null.
import { marketSnapshot } from "../../app/lib/marketAlerts.mjs";
import { normalizeSymbol } from "./logic.mjs";
import { REGIME_KEY, REGIME_STALE_MS } from "./regime.mjs";
import { readCounted } from "./smartMakers.mjs";

const parse = (raw) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };

/** The two boards, as marketSnapshot reads them; either may be null. Never throws. */
export async function readLensBoards(env) {
  const [counted, mp, mpLast, rg] = await Promise.all([
    readCounted(env.LAB_STORE),
    env.LAB_STORE.get("intel:mispriced:v1").catch(() => null),
    env.LAB_STORE.get("intel:mispriced:lastgood").catch(() => null),
    env.LAB_STORE.get(REGIME_KEY).catch(() => null),
  ]);
  const board = parse(mp) ?? parse(mpLast);
  const regime = parse(rg);
  return {
    smart: counted ? { consensus: counted.consensus } : null,
    mispriced: board && Array.isArray(board.markets) ? board : null,
    regime: regime && typeof regime === "object" ? regime : null,
  };
}

const TRENDS = ["UP", "DOWN"], VOLS = ["LOW", "NORMAL", "EXTREME"], MACROS = ["ACTIVE", "CLEAR"];

/**
 * The market regime to pin at a publish, or null: only a snapshot built within REGIME_STALE_MS of `now`, and only the
 * three labels it read (an unread one stays null). Same snapshot for every call in one save.
 */
export function regimeAtPublish(snap, now) {
  if (!snap || typeof snap !== "object") return null;
  const built = Number(snap.builtAt);
  if (!Number.isFinite(built) || now - built > REGIME_STALE_MS || built - now > 60_000) return null;
  const trend = TRENDS.includes(snap.trend?.state) ? snap.trend.state : null;
  const vol = VOLS.includes(snap.vol?.state) ? snap.vol.state : null;
  const macro = MACROS.includes(snap.macro?.state) ? snap.macro.state : null;
  if (!trend && !vol && !macro) return null;
  return { trend, vol, macro, rv: Number.isFinite(Number(snap.rv)) ? Number(snap.rv) : null, builtAt: built };
}

/** A pinned regime the registry may keep (shape only). */
export function isRegimePin(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const ok = (v, list) => v === null || list.includes(v);
  return ok(x.trend, TRENDS) && ok(x.vol, VOLS) && ok(x.macro, MACROS) && (x.trend !== null || x.vol !== null || x.macro !== null)
    && Number(x.builtAt) > 0;
}

const bare = (sym) => (normalizeSymbol(sym) || "").replace(/^PERP_/, "").replace(/_USDC$/, "");

/** Snapshots for the calls a save publishes anew: { [id]: { smartSide, smartL, smartS, stretched, fundAnnual, regime, at } }. */
export function lensesForPublishes(incoming, ids, boards, now) {
  const regime = regimeAtPublish(boards?.regime, now);
  if (!ids?.length || !boards || (!boards.smart && !boards.mispriced && !regime)) return {};
  const want = new Set(ids);
  const out = {};
  for (const t of Array.isArray(incoming) ? incoming : []) {
    if (!t || !want.has(t.id)) continue;
    const coin = bare(t.symbol);
    if (!coin) continue;
    const s = boards.smart || boards.mispriced
      ? marketSnapshot(coin, { mispriced: boards.mispriced ?? undefined, smart: boards.smart ?? undefined })
      : { smartSide: null, smartL: null, smartS: null, stretched: null, fundAnnual: null };
    if (s.smartSide === null && s.stretched === null && !regime) continue;
    out[t.id] = { smartSide: s.smartSide, smartL: s.smartL, smartS: s.smartS, stretched: s.stretched, fundAnnual: s.fundAnnual, ...(regime ? { regime } : {}), at: now };
  }
  return out;
}

/** A snapshot the registry may keep (shape only; values come from the boards above). */
export function isLens(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const sideOk = x.smartSide === null || ["LONG", "SHORT", "NONE"].includes(x.smartSide);
  const strOk = x.stretched === null || typeof x.stretched === "boolean";
  const regOk = x.regime == null || isRegimePin(x.regime);
  const hasRegime = x.regime != null && isRegimePin(x.regime);
  return sideOk && strOk && regOk && Number(x.at) > 0 && (x.smartSide !== null || x.stretched !== null || hasRegime);
}
