// ── nexus-carry-engine · THE TWO PAPER BOOKS ─────────────────────────────────
// `current` always holds the target book. `low-turnover` holds a coin until another one's funding is at least 2 bps per 8h better.
// Everything else is the same object: coins, size, cost, clock, snapshot, first tick. FROZEN: docs/research/carry-low-turnover.md.
// A changed number is a new record: bump EPOCH (both start again together, the old records are kept).
import { freshState, stepPaper } from "./carryPaper.mjs";
import { stampFills } from "./carryQuotes.mjs";
import { flushDays } from "./carryLedger.mjs";
import { readJsonStrict } from "../nexus-lab-api/strictRead.mjs";

export const EPOCH = "2026-12-25";
export const FIRST_EPOCH = "2026-12-24"; // the archive of the first record (August to 2026-12-24), the one /carry/archive serves
/** 01:00 UTC: every market's last funding is settled and published by then. Picked for that, not from any result. */
export const REBALANCE_UTC_HOUR = 1;
export const BOOKS = Object.freeze([
  Object.freeze({ id: "current", key: "carry:state", minSwitchBps: 0 }),
  Object.freeze({ id: "low-turnover", key: "carry:state:low-turnover", minSwitchBps: 2 }),
]);
export const bookById = (id) => BOOKS.find((b) => b.id === (id || BOOKS[0].id)) || null;
export const START_KEY = `carry:start:${EPOCH}`;
export const archiveKey = (book, epoch) => `carry:archive:${epoch}${book.id === BOOKS[0].id ? "" : `:${book.id}`}`;

export const bookConfig = (book, shared) => ({ ...shared, rebalanceHours: 24, rebalanceUtcHour: REBALANCE_UTC_HOUR, minSwitchBps: book.minSwitchBps });
export const newState = (book, shared) => ({ ...freshState(bookConfig(book, shared)), epoch: EPOCH });
const isState = (v) => Array.isArray(v?.book?.legs);
/** The stored state, or null when there is none. An unreadable or broken one THROWS: it used to start a new record over the old one. */
export const loadBook = (kv, book) => readJsonStrict(kv, book.key, { empty: null, isShape: isState });

/**
 * The snapshot both books open on, stored once per generation before either starts. A book that couldn't start with the other
 * opens on this one, at that time, on a later tick. Returns a function: only a book that has to start asks.
 */
export function startOnce(kv, snap, now) {
  let p;
  return () => (p ||= (async () => {
    const had = await readJsonStrict(kv, START_KEY, { isShape: (v) => v?.t > 0 && !!v.snap?.funding });
    if (had) return had;
    const start = { t: now, snap: { funding: snap.funding, mark: snap.mark } };
    await kv.put(START_KEY, JSON.stringify(start));
    return start;
  })());
}

/** One book, one tick, nothing saved yet: → { state, tick }. Throws on anything unreadable, so the stored record stays as it was. */
export async function stepBook(kv, book, { shared, snap, now, start, delistedOf }) {
  let state = await loadBook(kv, book);
  if (!state || state.epoch !== EPOCH || !state.startedTs) {
    if (state && state.epoch !== EPOCH) {
      const key = archiveKey(book, EPOCH); // named after the generation that replaced it; written once, never again
      if (!(await kv.get(key))) await kv.put(key, JSON.stringify(state));
    }
    const at = await start();
    state = newState(book, shared);
    if (at.t < now) {                                              // the other book started on an earlier tick
      state = stepPaper(state, at.snap, at.t).state;
      stampFills(state.day.fills);                                 // nobody read the bid and ask back then: said, not guessed
    }
  }
  state = { ...state, closedDays: await flushDays(kv, book.id, state) };
  return stepPaper(state, { ...snap, delisted: await delistedOf(state, snap) }, now, bookConfig(book, shared));
}
