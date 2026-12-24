// Close post-mortem wraps (borst 2026-12-07, synthesis pass step 4). lab-api computes one finished string per CLOSED paper
// trade; the page only draws it. Pure and tested (paperCloseWrap.test.mjs). Nothing here grades, sums, scores or adds a signal.
//
//   "Stop −1.00R in 4h · vol EXTREME"   =   exit word · the close's own R · hold time · vol at the close
//
//   - exit word: the board's one vocabulary (heroTable.mjs EXIT_WORD, keyed by the close record's own `reason`), first letter
//     up. A reason outside it is no wrap; no new outcome word is made here.
//   - R: the close's own R (heroTable.mjs signedR: sign + 2 decimals + "R"). Never a sum.
//   - hold: closedAt − openedAt from the close record itself, short as the Hero Table says it (heroTable.mjs shortAgo: m / h / d).
//   - vol: LOW / NORMAL / EXTREME from the regime's own helper at the close's own time, `volAt(closedAtMs)` (injected;
//     workers/nexus-lab-api/closeWrapVol.mjs wraps regime.mjs regimeAt over the recorded BTC tape). Never computed here, never
//     the live regime. A vol that can't be read says "unread" and the wrap's source is named in `unread`.
//   - a close missing its exit reason, R or duration gets no wrap at all (no fallback copy).
// The regime's trend / macro are NOT in the wrap: regime stamps (regime.mjs, regime:stamps:v1) are written at a paper trade's
// ENTRY, never at its close, so there is no recorded regime at close to name.
import { EXIT_WORD, signedR, shortAgo } from "./heroTable.mjs";

export const VOL_WORDS = Object.freeze(["LOW", "NORMAL", "EXTREME"]);
export const VOL_UNREAD_SOURCE = "vol at close";

const bare = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "").replace(/^\$/, "");

/** The board's exit word for a close record's reason, first letter up; null when the reason isn't in the vocabulary. */
export function exitWordOf(trade) {
  const w = Object.hasOwn(EXIT_WORD, trade?.reason) ? EXIT_WORD[trade.reason] : null;
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : null;
}

/** "40m" / "3h" / "2d": closedAt − openedAt, no seconds; null when either time is missing or the close is before the open. */
export function holdWord(openedAt, closedAt) {
  const o = Date.parse(openedAt), c = Date.parse(closedAt);
  if (!Number.isFinite(o) || !Number.isFinite(c) || c < o) return null;
  return shortAgo(openedAt, c);
}

/** A vol state only when it is one of the regime's three words. */
export function volWord(state) {
  return VOL_WORDS.includes(state) ? state : null;
}

/**
 * @param {{ reason?: string, r?: number, openedAt?: string, closedAt?: string }} trade a closed paper trade (paperRun.mjs trades row)
 * @param {{ volAt?: ((closedAtMs: number) => string|null)|null }} [ctx]
 * @returns {{ text: string, hold: string, vol: string, unread: string[] }|null} null = the close lacks a core field: no wrap
 */
export function closeWrap(trade, { volAt = null } = {}) {
  const exit = exitWordOf(trade);
  const r = signedR(trade?.r);
  const hold = holdWord(trade?.openedAt, trade?.closedAt);
  if (!exit || !r || !hold) return null;
  let vol = null;
  if (typeof volAt === "function") { try { vol = volWord(volAt(Date.parse(trade.closedAt))); } catch { vol = null; } }
  return { text: `${exit} ${r} in ${hold} · vol ${vol ?? "unread"}`, hold, vol: vol ?? "unread", unread: vol ? [] : [VOL_UNREAD_SOURCE] };
}

/** Looks a close up by (axis, coin, closedAt) in the paper-run replies, wraps it, and remembers which sources were unread. */
export function closeWrapper(paperRuns, volAt = null) {
  const idx = new Map();
  for (const [axis, run] of Object.entries(paperRuns && typeof paperRuns === "object" ? paperRuns : {})) {
    if (!run || run.ok === false || run.unread) continue;
    for (const t of Array.isArray(run.trades) ? run.trades : []) if (t?.closedAt && t.coin) idx.set(`${axis}|${bare(t.coin)}|${t.closedAt}`, t);
  }
  const unread = new Set();
  const partsFor = (axis, coin, closedAt) => {
    const t = idx.get(`${axis}|${bare(coin)}|${closedAt}`);
    const w = t ? closeWrap(t, { volAt }) : null;
    for (const u of w?.unread || []) unread.add(u);
    return w;
  };
  return {
    partsFor,
    wrapFor: (axis, coin, closedAt) => partsFor(axis, coin, closedAt)?.text ?? null,
    unread: () => [...unread],
  };
}

/**
 * Adds `wrap` (one finished string) to each CLOSE fill in inspect[COIN].fills (heroTable.mjs); open fills, hero rows and
 * every close without a wrap are returned untouched, with no key.
 * @param {{ hero: any, inspect: Record<string, any> }} built
 * @param {{ paperRuns?: Record<string, any>|null, volAt?: Function|null }} input
 * @returns {{ hero: any, inspect: Record<string, any>, unread: string[] }}
 */
export function withCloseWraps(built, { paperRuns = null, volAt = null } = {}) {
  const w = closeWrapper(paperRuns, volAt);
  const inspect = {};
  for (const [coin, entry] of Object.entries(built?.inspect || {})) {
    inspect[coin] = Array.isArray(entry?.fills)
      ? { ...entry, fills: entry.fills.map((f) => { const wrap = f?.kind === "close" ? w.wrapFor(f.axis, coin, f.at) : null; return wrap ? { ...f, wrap } : f; }) }
      : entry;
  }
  return { hero: built?.hero, inspect, unread: w.unread() };
}

/**
 * Adds the parts of a close's wrap to each trade in the Wire's coinHistory (wirePipeline.mjs coinHistory), in the newest
 * list and under each strategy: `hold`, and `vol` only when it wasn't NORMAL (LOW / EXTREME / unread). No sentence: a row
 * already says the exit and the R. The Wire is read every minute, so nothing a row doesn't draw. null in = null out.
 * @returns {{ coinHistory: Record<string, any>|null, unread: string[] }}
 */
export function withCloseWrapsWire(coinHistory, { paperRuns = null, volAt = null } = {}) {
  if (!coinHistory || typeof coinHistory !== "object") return { coinHistory: coinHistory ?? null, unread: [] };
  const w = closeWrapper(paperRuns, volAt);
  const out = {};
  for (const [coin, h] of Object.entries(coinHistory)) {
    const parts = (t, axis) => { const p = w.partsFor(axis, coin, t?.closedAt); return p ? { hold: p.hold, ...(p.vol === "NORMAL" ? {} : { vol: p.vol }) } : {}; };
    const add = (list, axisOf) => list.map((t) => ({ ...t, ...parts(t, axisOf(t)) }));
    out[coin] = Array.isArray(h?.trades)
      ? {
        ...h,
        ...(Array.isArray(h.strategies) ? { strategies: h.strategies.map((s) => ({ ...s, trades: add(s.trades, () => s.axis) })) } : {}),
        trades: add(h.trades, (t) => t?.axis),
      }
      : h;
  }
  return { coinHistory: out, unread: w.unread() };
}
