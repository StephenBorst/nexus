// The Lab pulse: how many public calls are live right now and how many the grader scored this week,
// people and our engine callers counted SEPARATELY. One rule for the server (`GET /calls/pulse`, lab-api
// routes-pulse.mjs), the app's strip (LabPulseChip.tsx).
// The landing page mirrors `pulseLine` by hand (nexus-landing index.html). Display only: nothing here
// grades a call or changes a stamp.
//
// What counts (borst, 2026-11-05: "split, named"):
//   - a PUBLIC call: isPublic, not holders-only, not a marked copy (`duplicateOf`), same as isPublicCall;
//   - house callers (HOUSE_CALLER_ADDRESS, HOUSE_CATALYST_ADDRESS) are left out entirely (`exclude`): both are
//     off, and their old calls are neither a person nor an engine on the record;
//   - PERSON FROM = a wallet that was an engine and is now a person (worker var PERSON_FROM_ADDRESSES,
//     "0xaddr@ISO-date"): only calls the server stamped `publishedAt` on or after that date count, as a person;
//     its older calls (bot-made) are left out of both blocks, so no engine call is ever counted as human. A call
//     with no server `publishedAt` is left out too (fails to "not counted", never to "person"). borst
//     2026-11-07: 0xd9f7…b449, once Engine A, is "Apex Tape" from 2026-11-08, manual calls only;
//   - ENGINES = our bot callers (worker var ENGINE_CALLER_ADDRESSES: Engine B "Ember" and Ember M, its
//     variant). Counted in their own block, never mixed into the people's numbers. Agent trades never get
//     here (they live in agent:feed:, not lab:). Our sealed in-house signal posts from its own wallet and is one of
//     them (borst 2026-12-26): until then its calls were the whole people count;
//   - OPEN = the entry traded and the call isn't graded (callLifecycle "OPEN"). A resting order that never
//     filled isn't a position, so it isn't counted: it could sit unfilled forever and pad the number.
//   - GRADED THIS WEEK = a current grader stamp (WIN or LOSS) whose resolution (`exitedAt`, else
//     `gradedAt`) falls in the last 7 days.
// Top-level fields are PEOPLE (so a reader that only knows the old shape shows people, never bots as people);
// `engines` carries the same fields for the engine wallets. `last` = the most recent graded call of all time
// (a quiet week still reads true: "last graded 21d ago"). Lists = the newest few (PULSE_LIST_MAX), each row
// tagged `engine` and carrying its `wallet` so the server can attach the caller's display name.
// `engineRecords` = each engine's ALL-TIME graded record (graded calls, wins, net R from the grader's own
// `gradedR`), so /proof can show the engines as what they are: a public experiment, graded like everyone.

import { callLifecycle } from "./callLifecycle.mjs";
import { atMark } from "./entryAtMark.mjs";

export const PULSE_WINDOW_MS = 7 * 86400000;
export const PULSE_LIST_MAX = 3;

const bare = (s) => {
  const m = /^PERP_([^_]+)_USDC(?:_.*)?$/.exec(String(s || ""));
  return (m ? m[1] : String(s || "").replace("PERP_", "").replace("_USDC", "")).toUpperCase();
};
const isPublic = (t) => !!t && t.isPublic === true && !t.holdersOnly && !t.duplicateOf;
const isGraded = (t) => t?.gradedOutcome === "WIN" || t?.gradedOutcome === "LOSS";
const addrSet = (list) => new Set((list || []).flatMap((a) => String(a || "").split(",")).map((a) => a.trim().toLowerCase()).filter(Boolean));

/** "0xa@2026-11-08T00:00:00Z,0xb@…" → Map(lowercased wallet → ms). Unparseable entries are dropped. */
export function parsePersonFrom(list) {
  const out = new Map();
  for (const item of (list || []).flatMap((a) => String(a || "").split(","))) {
    const [addr, iso] = item.trim().split("@");
    const ms = Date.parse(String(iso || "").trim());
    if (addr && addr.trim() && Number.isFinite(ms)) out.set(addr.trim().toLowerCase(), ms);
  }
  return out;
}

/**
 * When a GRADED call filled, only where that is known from what is stored (borst 2026-12-04: "the post time only where
 * the fill really was at the post"). The grader clears `filledAt` once a call is graded, so: a call filled AT THE POST
 * by the grader's own rule (logic.mjs entryFill: the entry within ENTRY_AT_MARK_PCT of the server's publishMark) filled
 * at its post time (entryFill's fillSec = createdAt, to the second). A call whose entry rested and filled later, or one
 * posted before publishMark existed (its fill needs the candles), = null: no hold time, never a guess.
 */
export function postFillAt(t) {
  if (Number(t?.filledAt) > 0) return Number(t.filledAt);
  const mark = Number(t?.publishMark?.px), entry = Number(t?.entryPrice), created = Number(t?.createdAt);
  if (!(mark > 0) || !(entry > 0) || !(created > 0) || !atMark(entry, mark)) return null;
  return Math.floor(created / 1000) * 1000;
}

const emptyBlock = () => ({ open: 0, gradedWeek: 0, graded: [], opened: [] });
const finish = (b) => {
  b.graded.sort((x, y) => y.at - x.at);
  b.opened.sort((x, y) => y.at - x.at);
  return { open: b.open, gradedWeek: b.gradedWeek, last: b.graded[0] || null, openCalls: b.opened.slice(0, PULSE_LIST_MAX), recentGraded: b.graded.slice(0, PULSE_LIST_MAX) };
};

/**
 * @param {Array<{wallet:string, theses:object[]}>} records one entry per lab:{wallet}
 * @param {number} now ms
 * @param {{ exclude?: string[], engines?: string[], personFrom?: string[], isCurrent?: (t:object)=>boolean }} [opts]
 *   exclude   wallets left out entirely (the house callers), any case; comma-separated strings are split
 *   personFrom "0xaddr@ISO" entries: that wallet counts as a person only for calls published on/after the date
 *   engines   our engine callers' wallets, counted in `engines`, never in the people's numbers
 *   isCurrent the grader's "stamp is current" check (grading.mjs isCurrentStamp); a stale stamp counts nowhere
 * @returns {PulseBlock & { engines: PulseBlock, engineRecords: EngineRecord[] }}
 * @typedef {{ wallet:string, graded:number, wins:number, netR:number, lastAt:number|null, posted:number, lastPostedAt:number|null }} EngineRecord
 *   every engine wallet with a Lab record gets a row, graded or not: `posted` = its public calls, `lastPostedAt` = the
 *   newest one's server publish time (so a new engine shows before its first grade, and a stopped one reads as stopped)
 * @typedef {{ open:number, gradedWeek:number, last: PulseGraded|null, openCalls: PulseOpen[], recentGraded: PulseGraded[] }} PulseBlock
 * @typedef {{ symbol:string, direction:string, at:number, path:string, wallet:string, engine:boolean }} PulseOpen
 * @typedef {PulseOpen & { outcome:"WIN"|"LOSS", r:number|null }} PulseGraded
 */
export function callPulse(records, now, opts = {}) {
  const exclude = addrSet(opts.exclude);
  const engineSet = addrSet(opts.engines);
  const personFrom = parsePersonFrom(opts.personFrom);
  const isCurrent = typeof opts.isCurrent === "function" ? opts.isCurrent : isGraded;
  const people = emptyBlock(), engines = emptyBlock();
  const engineMap = new Map(); // engine wallet -> EngineRecord
  for (const rec of records || []) {
    const wallet = String(rec?.wallet || "");
    const w = wallet.toLowerCase();
    if (!wallet || exclude.has(w)) continue;
    const from = personFrom.get(w);
    const engine = from === undefined && engineSet.has(w);
    const b = engine ? engines : people;
    const erow = () => {
      const k = w;
      if (!engineMap.has(k)) engineMap.set(k, { wallet, graded: 0, wins: 0, netR: 0, lastAt: null, posted: 0, lastPostedAt: null });
      return engineMap.get(k);
    };
    if (engine) erow();
    for (const t of rec.theses || []) {
      if (!isPublic(t)) continue;
      if (from !== undefined && !(Number(t.publishedAt) >= from)) continue;
      if (engine) {
        const row = erow(), pub = Number(t.publishedAt) || Number(t.createdAt) || 0;
        row.posted += 1;
        if (pub > 0 && pub <= now + 10 * 60000 && (!row.lastPostedAt || pub > row.lastPostedAt)) row.lastPostedAt = pub;
      }
      const head = { symbol: bare(t.symbol), direction: String(t.direction || "").toUpperCase(), path: `/feed/thesis/${wallet}/${encodeURIComponent(String(t.id))}`, wallet, engine };
      if (isGraded(t)) {
        if (!isCurrent(t)) continue;
        const at = Number(t.exitedAt) || Number(t.gradedAt) || 0;
        if (!(at > 0) || at > now + 10 * 60000) continue;
        if (now - at <= PULSE_WINDOW_MS) b.gradedWeek += 1;
        const r = Number(t.gradedR);
        // The call's own levels + how it closed (the Wire's call row detail, borst 2026-12-04): stored fields, copied as is.
        const lvl = (x) => (Number(x) > 0 ? Number(x) : null);
        const exitReason = ["TIME", "TRAIL", "BE"].includes(t.exitReason) ? t.exitReason : null;
        b.graded.push({ ...head, outcome: t.gradedOutcome, r: Number.isFinite(r) ? Math.round(r * 100) / 100 : null, at,
          entry: lvl(t.entryPrice), stop: lvl(t.stopLoss), tp1: lvl(t.takeProfit1), exitReason, filledAt: postFillAt(t) });
        if (engine) {
          const rec = erow();
          rec.graded += 1;
          if (t.gradedOutcome === "WIN") rec.wins += 1;
          if (Number.isFinite(r)) rec.netR += r;
          if (!rec.lastAt || at > rec.lastAt) rec.lastAt = at;
        }
        continue;
      }
      if (callLifecycle(t) === "OPEN") {
        b.open += 1;
        b.opened.push({ ...head, at: Number(t.filledAt) || Number(t.createdAt) || 0 });
      }
    }
  }
  const engineRecords = [...engineMap.values()]
    .map((x) => ({ ...x, netR: Math.round(x.netR * 100) / 100 }))
    .sort((a, b) => b.graded - a.graded || (b.lastAt || 0) - (a.lastAt || 0) || (b.lastPostedAt || 0) - (a.lastPostedAt || 0));
  return { ...finish(people), engines: finish(engines), engineRecords };
}

/** "45m" · "6h" · "3d" — how long ago, coarse on purpose. */
export function agoShort(at, now) {
  const ms = Math.max(0, Number(now) - Number(at));
  if (ms < 3600000) return `${Math.max(1, Math.floor(ms / 60000))}m`;
  if (ms < 48 * 3600000) return `${Math.floor(ms / 3600000)}h`;
  return `${Math.floor(ms / 86400000)}d`;
}

const validBlock = (b) => !!b && Number.isFinite(b.open) && Number.isFinite(b.gradedWeek);
const hasAny = (b) => validBlock(b) && (b.open > 0 || b.gradedWeek > 0 || !!b.last);
/**
 * Does the people count have anything to say? Nobody with a call open and nobody's settled in the week = the people part is
 * left out wherever our engines have something (strip, share post, share card, /proof's first paint): "0 open" beside our own
 * busy engines reads as broken, and the engines keep their own name either way, so nothing of ours passes as people.
 */
export const showPeople = (p) => validBlock(p) && (p.open > 0 || p.gradedWeek > 0 || !hasAny(p.engines));
/** "11 graded this week" — or, in a quiet week, "last graded 21d ago" (never a bare 0 when there is a past). */
export function gradedText(b, now = Date.now()) {
  if (b.gradedWeek === 0 && b.last && Number(b.last.at) > 0) return `last settled ${agoShort(b.last.at, now)} ago`;
  return `${b.gradedWeek} settled this week`;
}
const gradedShort = (b, now) =>
  b.gradedWeek === 0 && b.last && Number(b.last.at) > 0 ? `settled ${agoShort(b.last.at, now)} ago` : `${b.gradedWeek} settled/wk`;

/**
 * The strip's words, people and engines as separate labelled segments. Real numbers always; a quiet week
 * names the last grade's age. The engine segment appears only when the engines have any record, the people segment only
 * when people have a call open or settled this week (`showPeople`). Unread, or nobody has any record
 * = no numbers, no claim. `short` = the phone's one 360 px line: "4 graded/wk" said once, the engines just "7/wk".
 * @returns {{ segments: { label:string, text:string, short:string }[] | null, title: string }}
 */
export function pulseLine(p, now = Date.now()) {
  if (!validBlock(p) || !(hasAny(p) || hasAny(p.engines))) return { segments: null, title: "How calls are settled" };
  const open = (n) => `${n} open`;
  const people = showPeople(p);
  const segments = people ? [{ label: "People", text: `${open(p.open)} · ${gradedText(p, now)}`, short: `${open(p.open)} · ${gradedShort(p, now)}` }] : [];
  if (hasAny(p.engines)) segments.push({ label: "Our engines", text: `${open(p.engines.open)} · ${gradedText(p.engines, now)}`, short: !people ? `${open(p.engines.open)} · ${gradedShort(p.engines, now)}` : p.gradedWeek > 0 && p.engines.gradedWeek > 0 ? `${p.engines.gradedWeek}/wk` : gradedShort(p.engines, now) });
  return { segments, title: "Every call is scored from public price. People and our engine callers are counted apart. See the record." };
}
